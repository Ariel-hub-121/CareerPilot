# CareerPilot F1｜探索問答與 AI 個人亮點分析說明

> 本文件說明目前實作的 **F1 探索問答介面、情境題庫、UID 隔離暫存、示範模式整理、Azure Functions (`backend/`) AI 分析串接與雲端探索歷程保存**，供團隊開發、測試與後續維護參考。
>
> 更新日期：2026-12-03｜F2 文件見 [F2 職缺媒合說明](jobs-matching.md)

## 1. 目前實作狀態

| 項目 | 狀態 | 說明 |
| --- | --- | --- |
| 探索問答介面與狀態流 | 已實作 | 支援導覽頁、逐題作答、靈感標籤、單題修改（含取消還原）、擴充題分批加入、分析載入／未登入引導／錯誤重試與報告總覽。 |
| 情境題庫（5 維度 20 題） | 已實作 | 含 8 題核心必答題（`CORE_QUESTIONS`）與 12 題選填擴充題（`EXTRA_QUESTIONS`），均為情境選擇題搭配選填補充說明。 |
| 示範模式回退（`exploreDemo.ts`） | 已實作並與題庫同步 | 僅在 `VITE_API_BASE_URL` 未設定且 `appConfig.modes.analysis_mode === 'prewritten_demo'` 時啟用，直接整理使用者選取的 `choice` 與選填 `text`，畫面明確標示「示範模式」。 |
| 依 UID 隔離之本機暫存與資料驗證 | 已實作 | 以 `localStorage`（已登入 `ncu_intern_explore_state_v2_uid_<uid>`、訪客 `ncu_intern_explore_state_v2_guest`，Schema v2）保存進度與報告，讀取時清除舊版共用鍵，匯出 `loadSavedAnalysis(uid)` 供 F2 讀取；登出或切換帳號自動重置狀態，未登入作答中登入則保留草稿。 |
| 後端 AI 分析與 ID token 驗證 | 已實作並通過自動測試 | 統一於 `backend/`（Node.js + TypeScript Azure Functions v4）提供 `POST /api/explore/analyze`，強制驗證 `Authorization: Bearer <Firebase ID token>`，共用 `backend/src/azure/openai.ts` 呼叫 Azure OpenAI Structured Output。 |
| 雲端探索歷程保存（Azure Table） | 已實作並通過自動測試 | 分析成功後透過 `POST /api/history/explorations` 寫入 Azure Table `ExplorationHistory`（`PartitionKey = uid`、指紋去重、上限 30 筆），供 H1「我的歷程」跨裝置回顧刪除及 F2 換裝置時自動補讀。 |

---

## 2. 程式架構與資料流

### 2.1 目錄結構

```text
backend/
├── src/
│   ├── index.ts                           # 載入並註冊 health、explore、interview API
│   ├── azure/
│   │   └── openai.ts                      # 共用 Azure OpenAI 連線設定（getAzureOpenAI）
│   └── features/explore/
│       ├── api.ts                         # POST /api/explore/analyze：Firebase Bearer Token 驗證、大小／格式檢查
│       └── explore.ts                     # Zod 驗證、EXPLORE_SYSTEM_PROMPT、JSON Schema 輸出與整理
└── tests/
    └── explore.test.cjs                   # F1 後端授權、格式驗證與模型回應整理單元測試（9 項）

src/features/explore/
├── ExplorePage.tsx                        # F1 主頁面與階段狀態機（intro / questions / analyzing / error / summary）
├── ExplorePage.css                        # F1 頁面、報告與錯誤／載入狀態樣式
├── components/
│   ├── QuestionCard.tsx                   # 單題作答卡片（進度條、單選、靈感標籤、補充文字、單題修改）
│   └── QuestionCard.css                   # 題目卡片樣式
├── data/
│   └── questions.ts                       # 5 大維度與 20 題情境題庫（8 核心 + 12 擴充）
├── services/
│   ├── exploreApi.ts                      # 取得 Firebase ID token、呼叫 explore/analyze 與示範回退控制
│   ├── exploreDemo.ts                     # prewritten_demo 本機整理邏輯（非 AI，對應新版題庫選項）
│   ├── exploreSchema.ts                   # Answer 與分析結果的 runtime 型別驗證
│   └── exploreStorage.ts                  # localStorage v2 讀寫、舊版清理、異常還原與 loadSavedAnalysis()
└── types/
    └── index.ts                           # F1 專用型別（Question、Answer、ExploreAnalysisResult、ExploreState 等）
```

### 2.2 端到端資料流

```mermaid
flowchart TD
    A["ExplorePage (intro)"] --> B["QuestionCard 逐題作答 (預設 8 核心題)"]
    B --> C["exploreStorage.ts 同步寫入 localStorage v2"]
    B --> D["送出分析：exploreApi.analyzeExploreAnswers()"]
    D --> E{"VITE_API_BASE_URL 已設定？"}
    E -->|是| F["取得 Firebase ID token（未登入則回傳 AUTH_REQUIRED）"]
    F --> G["POST {VITE_API_BASE_URL}/explore/analyze (Authorization: Bearer)"]
    G --> H["backend/src/features/explore/api.ts 驗證 Firebase ID token 與請求格式"]
    H --> I["backend/src/features/explore/explore.ts 呼叫 getAzureOpenAI() Responses API (json_schema)"]
    I --> J["normalizeExploreResult() 整理並標記 live_ai"]
    J --> K["前端 exploreSchema.parseAnalysisPayload() 驗證"]
    K -->|通過| L["ExplorePage (summary) 顯示 AI 報告"]
    K -->|失敗或未登入／連線錯誤| M["ExplorePage (error) 保留作答，提供登入或重試"]
    E -->|否| N{"analysis_mode === 'prewritten_demo'？"}
    N -->|是| O["exploreDemo.generateDemoAnalysis() 標記 prewritten_demo"]
    O --> L
    N -->|否| M
    L --> P["單題修改（含 backup 還原）或擴充 +3 題"]
    P --> B
    L --> Q["前往 /jobs（F2 可經 loadSavedAnalysis() 讀取報告）"]
```

---

## 3. 探索問答設計

### 3.1 頁面階段（`ExploreStage`）

`ExplorePage.tsx` 以 5 個階段管理流程：

- `intro`：介紹頁。若 `localStorage` 已有作答紀錄，按鈕文案自動切換為「繼續未完成的問答」。
- `questions`：逐題作答。使用 `QuestionCard`，顯示進度條、維度名稱與題號；支援 `Ctrl+Enter` / `Cmd+Enter` 前進下一題。
- `analyzing`：送出分析中的載入狀態，透過 `analyzingRef` 避免重複觸發。
- `error`：分析失敗時顯示錯誤訊息並保留全部作答；若錯誤碼為 `AUTH_REQUIRED` 且尚未登入，直接提供「Google 登入」按鈕，登入後即可點「重試分析」，另提供「回去修改答案」及「回到先前的報告（若已有舊報告）」。
- `summary`：顯示個人探索報告、作答紀錄清單、單題修改入口、「再多探索 N 題（每次最多加 3 題）」與前往 `/jobs` 按鈕。

### 3.2 五大探索維度與題庫結構

題庫定義於 [questions.ts](../src/features/explore/data/questions.ts)，共 5 個維度、20 題（每維度 4 題），目前全部為 `type: 'choice'`（必選一項，補充文字選填，上限 500 字）：

| 維度 ID | 維度名稱 | 說明 | 核心必答題（8 題） | 擴充題（12 題） |
| --- | --- | --- | --- | --- |
| `passion` | 心流與熱情 | 內在動機與領域偏好 | `passion-1`、`passion-4` | `passion-2`、`passion-3` |
| `skills` | 硬實力與工具 | 可遷移技能與學習潛力 | `skills-1`、`skills-2` | `skills-3`、`skills-4` |
| `resilience` | 逆境與問題解決 | 行為亮點與抗壓性 | `resilience-1` | `resilience-2`、`resilience-3`、`resilience-4` |
| `teamwork` | 團隊角色與溝通 | 合作風格與團隊適配度 | `teamwork-3` | `teamwork-1`、`teamwork-2`、`teamwork-4` |
| `values` | 價值觀與理想實習 | 想要的實習樣貌與排雷條件 | `values-1`、`values-3` | `values-2`、`values-4` |

每題除顯示給使用者的 `prompt`、`options`、`placeholder` 外，皆包含內部欄位 `purpose`（不顯示在 UI），送出分析時會一併帶給 Azure OpenAI 作為判讀依據。

### 3.3 單題修改與取消還原

使用者在報告頁點擊任一題的「修改此題」時：

1. 系統記錄 `editing: { questionId, backup }`（`backup` 為修改前該題答案或 `null`），並切換至該題。
2. 若按下「取消修改」，以 `backup` 還原原本答案並返回報告頁；由於 `editing` 一併寫入 `localStorage`，即使在修改中途重新整理頁面，取消時仍可正確還原。
3. 若按下「修改完成並重新分析」，即以更新後的作答重新呼叫 `runAnalysis`。

### 3.4 本機暫存、帳號隔離與對 F2／H1 的交接介面（`exploreStorage.ts`）

- 儲存鍵名：已登入為 `ncu_intern_explore_state_v2_uid_<uid>`、未登入訪客為 `ncu_intern_explore_state_v2_guest`，內含 `schemaVersion: 2`。
- 載入時自動清除舊版未隔離鍵名（`ncu_intern_explore_state_v1`、`ncu_intern_explore_state_v2`），並透過 `normalizeState()` 驗證題目 ID、步驟邊界、作答格式、`analysisResult` 與 `editing` 一致性。
- 登出或切換帳號時自動切換至對應帳號的暫存狀態；若使用者未登入先作答並觸發登入提示，登入後會保留未分析草稿以便重試分析。
- 若重新整理時停留在暫態階段（`analyzing` 或 `error`），自動還原至 `summary`（有報告時）或 `questions`（無報告時）；無痕模式或資料損毀時安全退回初始狀態。
- 提供 `loadSavedAnalysis(uid?: string | null): ExploreAnalysisResult | null` 供 F2 讀取本機報告；分析成功時亦同步透過 `saveExplorationHistory()` 寫入 Azure Table `ExplorationHistory`，供 H1 呈現與 F2 跨裝置補讀（詳見 [F2 職缺媒合說明](jobs-matching.md)）。

---

## 4. API 契約與 AI 分析實作（`backend/`）

### 4.1 端點與授權要求

由 `backend/src/features/explore/api.ts` 註冊 Azure Functions HTTP trigger：

| 方法與路徑 | 授權要求 | 限制與回應標頭 |
| --- | --- | --- |
| `POST /api/explore/analyze` | **必填** `Authorization: Bearer <Firebase ID token>` | `Content-Type: application/json`、請求本體上限 `65,536` bytes、回應標頭固定含 `Cache-Control: no-store`。 |

後端以 `firebase-admin` 搭配環境變數 `FIREBASE_PROJECT_ID` 驗證 ID token（禁止使用 `FIREBASE_AUTH_EMULATOR_HOST` 繞過正式驗證）：
- 缺少／格式錯誤／無效／過期／撤銷的 Token → `401 AUTH_REQUIRED`
- 後端未設定 `FIREBASE_PROJECT_ID` 或驗證服務異常 → `503 EXPLORE_AUTH_UNAVAILABLE`（不記錄 Token、使用者作答或金鑰）
- 非 JSON `Content-Type` → `415 EXPLORE_UNSUPPORTED_MEDIA_TYPE`
- 內容過長 → `413 EXPLORE_PAYLOAD_TOO_LARGE`
- JSON 或欄位格式錯誤 → `400 EXPLORE_INVALID_JSON` / `400 EXPLORE_INVALID_REQUEST`

### 4.2 請求格式

前端 `exploreApi.ts` 呼叫 `apiRequest('explore/analyze', ..., idToken)`（配合團隊約定，`VITE_API_BASE_URL` 已包含 `/api`，例如 `http://localhost:7071/api`）：

```json
{
  "items": [
    {
      "questionId": "passion-1",
      "dimensionId": "passion",
      "dimensionTitle": "心流與熱情",
      "prompt": "回想過去做專題或課堂報告時，哪一個環節最容易讓你投入到「忘記時間」？",
      "purpose": "從心流體驗判斷核心職能偏好（工程、數據、PM 或設計）",
      "choice": "寫程式把功能串通、解決系統 Bug 的瞬間",
      "text": "用 TypeScript 寫過 Azure Functions 後端"
    }
  ]
}
```

### 4.3 回應格式與驗證

後端透過共用模組 [openai.ts](../backend/src/azure/openai.ts) 的 `getAzureOpenAI()` 呼叫 Responses API（`text.format.type = 'json_schema'`、`strict: true`、`store: false`），經 `normalizeExploreResult()` 整理後回傳；前端再以 `parseAnalysisPayload()` 驗證：

```json
{
  "headline": "一句話精準概括的核心特質與職場定位（25字內）",
  "recommendedRoles": ["後端工程實習生", "數據分析實習生", "產品專案 (PM) 實習生"],
  "hardSkills": ["TypeScript", "Azure Functions", "系統除錯"],
  "softSkills": ["問題拆解能力", "跨團隊溝通"],
  "resumeBullets": ["2~3 句對應學生作答的履歷亮點句型"],
  "preferences": {
    "primaryGoal": "累積紮實的技術或專案作品集，為未來求職加分",
    "workStyle": "目標明確，照著清楚的技術規範或 SOP 一步步做到極致",
    "dealBreakers": ["完全沒有技術或專業成長的純行政影印、整理雜物打雜"]
  },
  "analysisMode": "live_ai"
}
```

`EXPLORE_SYSTEM_PROMPT` 明確規範三項原則：
1. 若沒有視覺／介面設計選項支撐，禁止預設推薦 UI/UX 或設計類職缺。
2. 若學生在補充文字（`text`）提到具體工具或專題，優先納入 `hardSkills` 與 `resumeBullets`。
3. 語氣專業、具體且具鼓勵性，避免空泛套話。

### 4.4 `live_ai` 與 `prewritten_demo` 切換規則

- 當 `VITE_API_BASE_URL` 已設定時，前端要求使用者先完成 Firebase Google 登入並取得 ID token，再呼叫 `POST explore/analyze`；任何未登入、授權失敗、連線錯誤或格式不符皆會進入 `error` 畫面，**不會**靜默回退至示範結果。
- 僅當 `VITE_API_BASE_URL` 為空**且** `src/config/app-config.ts` 中 `modes.analysis_mode === 'prewritten_demo'` 時，才呼叫 `generateDemoAnalysis()` 並標記 `analysisMode: 'prewritten_demo'`（不要求登入）。
- 報告頁會依 `analysisMode` 切換徽章與說明文字，避免將示範內容誤認為 AI 即時生成。

---

## 5. 本機啟動與設定（`backend/`）

前後端完整安裝與啟動步驟見根目錄 [README.md](../README.md)。實測 F1 真實 AI 分析前請確認：

1. **前端 `.env.local`**：
   - 填入 `VITE_API_BASE_URL=http://localhost:7071/api`
   - 填入 Firebase Web App 的 `VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_AUTH_DOMAIN`、`VITE_FIREBASE_PROJECT_ID`、`VITE_FIREBASE_APP_ID`
2. **後端 `backend/local.settings.json`**（從 `backend/local.settings.example.json` 複製）：
   - `FIREBASE_PROJECT_ID`：與前端相同的 Firebase 專案 ID（後端驗證 ID token 必填）
   - `AZURE_OPENAI_API_KEY`、`AZURE_OPENAI_BASE_URL`（須為 `https://.../openai/v1/`）、`AZURE_OPENAI_DEPLOYMENT`
3. **啟動服務**：
   - 後端：`cd backend && npm start`（啟動後確認清單包含 `exploreAnalyze: [POST] http://localhost:7071/api/explore/analyze`）
   - 前端：`npm run dev`

---

## 6. 後續待辦事項

1. **後端限流機制**：`POST /api/explore/analyze` 已強制驗證 Firebase ID token，後續可視需求比照 F3 加上每個 UID 的請求限流（Rate Limit）。
2. **雲端部署驗證與全站組態旗標**：`.github/workflows/azure-static-web-apps-calm-tree-003fafc00.yml` 已設定 `api_location: "backend"` 與 `api_build_command: "npm run build"`，待雲端環境變數（`FIREBASE_PROJECT_ID`、`AZURE_OPENAI_*`、`HISTORY_STORAGE_CONNECTION_STRING`）配置並完成線上兩帳號實測後，再統一更新 `src/config/app-config.ts`。
