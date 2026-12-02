# CareerPilot F2｜可解釋職缺媒合與外部 JD 健檢說明

> 本文件說明目前實作的 **F2 可解釋職缺媒合（精選實習批次媒合＋貼上外部 104／Cake JD 健檢）、職缺資料契約、截止日判定工具、雲端收藏與跨裝置畫像補讀**，供團隊開發、測試與後續擴充參考。
>
> 更新日期：2026-12-03｜F1 文件見 [F1 探索問答與 AI 分析說明](explore.md)

## 1. 目前實作狀態

| 項目 | 狀態 | 說明 |
| --- | --- | --- |
| 職缺資料型別（`types/index.ts`） | 已實作 | 已定義 `DeadlineKind`、`PostingStatus`、`JobPosting`、`InternshipJob`、`JobMatchEvaluation`、`JobMatchBatchResult`、`CustomJdAnalysisResult` 等完整型別。 |
| 日期解析與狀態工具（`utils/deadline.ts`） | 已實作並通過自動測試 | 已實作西元／民國年日期正規化、台北時區截止判定、過期職缺過濾與資料陳舊檢查，並以 `npm run test:jobs`（9 項）驗證。 |
| 雙軌職缺媒合與健檢介面（`JobsPage.tsx`） | 已實作 | 支援軌道 A（10 筆精選示範職缺含 2 筆排雷範例＋6 類職類篩選）與軌道 B（貼上外部 104／Cake JD 即時健檢），具備登入狀態連動、已登入授權恢復按鈕、`AbortController` 請求中止、登出清除私人分析快取與離線示範回退。 |
| 後端 AI 媒合與 JD 健檢 API | 已實作並通過自動測試 | `backend/src/features/jobs/` 提供 `POST /api/jobs/match` 與 `POST /api/jobs/analyze-jd`，強制驗證 Firebase ID token，以 Azure OpenAI Responses API Structured Outputs 回傳紅黃綠燈診斷，並以 `npm --prefix backend run test:jobs`（8 項）驗證。 |
| F1 探索畫像銜接與跨裝置雲端補讀 | 已實作 | 優先讀取該帳號本機 `loadUserExploreProfile(user?.uid)`；若換裝置或清快取導致本機無報告且已連上後端，自動透過 `GET /api/history/explorations` 補讀雲端最新一筆探索報告（批次媒合與外部 JD 健檢共用 `resolveLatestProfile`）。 |
| 職缺雲端收藏（`JobMatchCard.tsx`） | 已實作 | 點擊卡片收藏按鈕呼叫 `POST / DELETE /api/history/favorites` 寫入 Azure Table `FavoriteJobs`（含單帳號共用快取與防重複點擊），並即時同步至 H1「我的歷程」。 |
| 外部職缺自動來源 Adapter 與排程 | 尚未實作 | 目前以團隊撰寫之 10 筆精選示範職缺與使用者手動貼上外部 JD 為主，尚未建立外部平台自動抓取排程。 |

---

## 2. 程式架構與資料流

### 2.1 目錄結構

```text
backend/src/features/jobs/
├── api.ts                                 # POST /api/jobs/match、POST /api/jobs/analyze-jd（強制 Firebase 驗證）
└── jobs.ts                                # Zod 驗證、System Prompt、Responses API Structured Output 整理

src/features/jobs/
├── JobsPage.tsx                           # F2 主頁面（雙軌切換、登入狀態控管、雲端畫像補讀、AbortController）
├── JobsPage.css                           # F2 頁面樣式
├── components/
│   ├── JobMatchCard.tsx                   # 可解釋媒合卡片（適配度、綠燈理由、黃燈缺口、紅燈排雷、雲端收藏）
│   └── JobMatchCard.css                   # 卡片樣式
├── data/
│   └── jobs.ts                            # 10 筆精選實習示範職缺（含 2 筆排雷測試）與預設測試畫像
├── services/
│   └── jobsApi.ts                         # loadUserExploreProfile(uid)、matchCuratedJobs、analyzeCustomJd 與離線回退
├── types/
│   └── index.ts                           # JobPosting、InternshipJob、JobMatchEvaluation 等型別
└── utils/
    └── deadline.ts                        # normalizeDate、getPostingStatus、filterActivePostings、isStale

tests/
└── jobs-deadline.test.cjs                 # deadline.ts 單元測試（npm run test:jobs，9 項）
backend/tests/
└── jobs.test.cjs                          # 後端媒合與 JD 健檢 API 測試（npm --prefix backend run test:jobs，8 項）
```

### 2.2 F1 → F2 → H1 端到端資料流

```mermaid
flowchart LR
    A["F1 探索報告（本機 UID 暫存／雲端 ExplorationHistory）"] --> B["JobsPage.resolveLatestProfile()"]
    C["10 筆精選實習（filterActivePostings 過濾過期）"] --> D["POST /api/jobs/match"]
    E["貼上外部 104 / Cake JD"] --> F["POST /api/jobs/analyze-jd"]
    B --> D
    B --> F
    D --> G["JobMatchCard（適配分數、綠燈理由、黃燈缺口、紅燈排雷）"]
    F --> G
    G --> H["點擊收藏 → POST / DELETE /api/history/favorites（Azure Table FavoriteJobs）"]
```

---

## 3. 職缺資料契約（`src/features/jobs/types/index.ts`）

F2 專用型別目前置於 `src/features/jobs/types/index.ts`；未來若需跨功能共用，再透過 PR 移至 `src/types/domain.ts`。

### 3.1 資料來源（`JobSourceId`）

新增資料來源時，於 `JobSourceId` 增列 ID 並撰寫對應 adapter：

| `JobSourceId` | 對應來源 |
| --- | --- |
| `ncu-internship` | NCU 專案校外實習網 |
| `ncu-career-announcement` | 職涯發展中心徵才與實習公告 |
| `ncu-mis` | 資管系網公告 |
| `microsoft-student-program` | 台灣微軟未來生涯體驗計畫 |
| `company-official` | 企業官網的實習生計畫 |

### 3.2 職缺物件（`JobPosting`）

| 欄位 | 型別 | 說明與規則 |
| --- | --- | --- |
| `id` | `string` | 格式為 `${source}:${來源網站穩定編號或網址雜湊}`，確保同一筆職缺重複抓取時 ID 一致。 |
| `source` | `JobSourceId` | 資料來源識別碼。 |
| `sourceUrl` | `string` | 原始公告網址（必填），供使用者回原站確認，亦為「可解釋媒合」依據。 |
| `company` | `string` | 公司或機構名稱。 |
| `title` | `string` | 實習職稱。 |
| `location` | `string \| undefined` | 工作地點（選填）。 |
| `description` | `string` | 職缺工作內容說明。 |
| `requirements` | `string[]` | 條件與技能需求清單。 |
| `deadlineKind` | `DeadlineKind` | `fixed`（明確截止日）、`rolling`（額滿為止／隨時收件）、`unknown`（未標示或無法解析）。 |
| `applyDeadline` | `string \| null` | 台北時間 `YYYY-MM-DD`，當天 `23:59:59` 前有效；非 `fixed` 時必為 `null`。 |
| `retrievedAt` | `string` | 最後一次自來源確認此筆資料的 ISO 8601 時間戳，用於判斷資料是否過舊。 |

### 3.3 職缺狀態（`PostingStatus`）

`PostingStatus` 共有五種值：`open`、`closing_soon`、`rolling`、`unknown`、`expired`。

> **設計原則**：狀態一律在**查詢當下**由 `getPostingStatus()` 即時計算，**不存進資料庫**，避免儲存的狀態隨時間過期而誤顯示已截止職缺。

---

## 4. 日期正規化與截止狀態工具（`src/features/jobs/utils/deadline.ts`）

| 函式 | 簽章 | 行為與邊界規則 |
| --- | --- | --- |
| `normalizeDate` | `(raw: string) => string \| null` | 將公告日期轉為 `YYYY-MM-DD`。支援 `2026-12-01`、`2026/12/1`、`2026.12.01` 以及民國年（年份 `< 1911` 一律 `+ 1911`，如 `115/12/01`、`115.12.1`、`115年12月1日`）。以 UTC 反向校驗擋掉不存在的日期（如 `2/30`、`13 月`）；無法辨識時回傳 `null`，不猜測日期。 |
| `getPostingStatus` | `(posting, now = new Date(), soonDays = 7) => PostingStatus` | `rolling` 直接回傳 `'rolling'`；`unknown`、缺 `applyDeadline` 或無法解析則回傳 `'unknown'`。`fixed` 轉為台北時間當天尾端 `${normalized}T23:59:59+08:00` 與 `now` 比對，不受瀏覽器或 UTC 伺服器時區影響：已過期回傳 `'expired'`，剩餘 `<= soonDays` 天回傳 `'closing_soon'`，其餘為 `'open'`。 |
| `filterActivePostings` | `<T>(postings: T[], now = new Date()) => T[]` | 過濾掉狀態為 `'expired'` 的職缺；保留 `'open'`、`'closing_soon'`、`'rolling'` 及 `'unknown'`（畫面上需針對 `'unknown'` 提示使用者「請回原網站確認」）。 |
| `isStale` | `(retrievedAt: string, now = new Date(), maxAgeDays = 3) => boolean` | 判斷資料是否超過 `maxAgeDays`（預設 3 天）未重新確認；若 `retrievedAt` 無法解析為有效時間亦回傳 `true`。 |

---

## 5. 與 F1 的資料銜接契約

F2 實作媒合時，優先透過 [exploreStorage.ts](../src/features/explore/services/exploreStorage.ts) 的 `loadSavedAnalysis(user?.uid)` 取得本機該帳號的 `ExploreAnalysisResult`；若本機無暫存（例如換裝置或清除瀏覽器資料後登入）且已設定 `VITE_API_BASE_URL`，則自動呼叫 [historyApi.ts](../src/features/history/services/historyApi.ts) 的 `fetchExplorationHistory(user.uid)` 取雲端最新一筆探索報告；若該帳號尚未完成探索，才退回 `DEFAULT_EXPLORE_PROFILE` 並於畫面明確標示。主要參考欄位包括：

- `recommendedRoles`：建議優先比對的實習職稱方向
- `hardSkills`、`softSkills`：比對職缺 `requirements` 與 `description` 以產生推薦依據與準備缺口
- `preferences.primaryGoal`、`preferences.workStyle`、`preferences.dealBreakers`：作為篩選、排序與排雷條件
- `analysisMode`：區分來源為 `'live_ai'` 或 `'prewritten_demo'`，避免將示範整理結果誤呈現為正式 AI 分析

---

## 6. 後續待實作項目

1. **合法外部職缺來源 Adapter 與定時排程**：確認各平台授權條款後，建立外部來源轉換器與 Timer Trigger 更新排程（需搭配部署方案 B 獨立 Azure Function App）。
2. **後端媒合請求限流與結果快取**：比照 F3 為 `POST /api/jobs/match` 與 `POST /api/jobs/analyze-jd` 補上每 UID 限流，或依畫像指紋快取批次媒合結果以降低模型 Token 消耗。
3. **前端互動自動化測試**：補上 `JobsPage` 登入狀態切換、雲端畫像補讀與收藏同步的前端整合測試。
