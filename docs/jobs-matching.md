# CareerPilot F2｜職缺媒合基礎模型與截止日工具說明

> 本文件說明 `ask&matching` 分枝目前為 **F2 可解釋職缺媒合** 建立的職缺資料契約、資料來源分類與截止日狀態判定工具，供後續實作來源 adapter、媒合演算法與前端介面時遵循。
>
> 更新日期：2026-12-02｜對應分枝：`ask&matching`｜F1 文件見 [F1 探索問答與 AI 分析說明](explore.md)

## 1. 目前實作狀態

| 項目 | 狀態 | 說明 |
| --- | --- | --- |
| 職缺資料型別（`types/index.ts`） | 已實作 | 已定義 `JobSourceId`、`DeadlineKind`、`JobPosting`、`PostingStatus`。 |
| 日期解析與狀態工具（`utils/deadline.ts`） | 已實作並通過自動測試 | 已實作西元／民國年日期正規化、台北時區截止判定、過期職缺過濾與資料陳舊檢查，並以 `npm run test:jobs`（9 項）驗證。 |
| 讀取 F1 分析結果介面 | 已就緒 | F1 的 `exploreStorage.ts` 已匯出 `loadSavedAnalysis()`，待 F2 串接使用。 |
| 職缺來源 adapter 與抓取流程 | 尚未實作 | 規劃對接 5 種職缺來源，尚未建立 adapter 與後端抓取排程。 |
| 可解釋媒合介面（`JobsPage.tsx`） | 占位頁 | 目前仍顯示 `FeaturePlaceholder`，尚未實作條件篩選、推薦依據、待確認條件與準備缺口介面。 |

---

## 2. 程式架構與規劃資料流

### 2.1 目錄結構

```text
src/features/jobs/
├── JobsPage.tsx                           # F2 頁面入口（目前仍為占位頁）
├── types/
│   └── index.ts                           # JobSourceId、DeadlineKind、JobPosting、PostingStatus
└── utils/
    └── deadline.ts                        # normalizeDate、getPostingStatus、filterActivePostings、isStale

tests/
└── jobs-deadline.test.cjs                 # deadline.ts 單元測試（npm run test:jobs，9 項）
```

### 2.2 F1 → F2 銜接與職缺有效狀態流

```mermaid
flowchart LR
    A["F1 探索報告 (exploreStorage.loadSavedAnalysis)"] --> D["F2 媒合與篩選（待實作）"]
    B["各職缺來源 Adapter（待實作）"] --> C["轉為標準 JobPosting 並執行 normalizeDate()"]
    C --> E["查詢當下呼叫 getPostingStatus() / filterActivePostings()"]
    E --> F["isStale() 檢查 retrievedAt 是否過舊"]
    F --> D
    D --> G["JobsPage 呈現職缺、推薦依據與原公告連結（待實作）"]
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

F2 實作媒合時，可透過 [exploreStorage.ts](../src/features/explore/services/exploreStorage.ts) 的 `loadSavedAnalysis()` 取得 F1 的 `ExploreAnalysisResult`（若尚未完成探索則回傳 `null`），主要參考欄位包括：

- `recommendedRoles`：建議優先比對的實習職稱方向
- `hardSkills`、`softSkills`：比對職缺 `requirements` 與 `description` 以產生推薦依據與準備缺口
- `preferences.primaryGoal`、`preferences.workStyle`、`preferences.dealBreakers`：作為篩選、排序與排雷條件
- `analysisMode`：區分來源為 `'live_ai'` 或 `'prewritten_demo'`，避免將示範整理結果誤呈現為正式 AI 分析

---

## 6. 後續待實作項目

1. **資料來源 Adapter 與核准 Demo 資料**：依 `JobSourceId` 建立各來源轉換器或團隊核准的合成示範資料（確保無虛構網址與過期職缺）。
2. **F2 頁面與可解釋媒合**：替換 `JobsPage.tsx` 占位頁，接入 F1 結果（支援尚未探索時的引導狀態）、顯示推薦依據／待確認條件／準備缺口，並對 `unknown` 截止日與 `isStale` 資料顯示明確提示。
3. **收藏與個人歷程整合**：與 Firebase Auth / Firestore 及 H1「我的歷程」整合，支援登入後依 UID 儲存收藏職缺。
