# 專案驗證紀錄

## 2026-12-03｜全站歷程雲端化（Azure Table + Blob）、UID 隔離與跨裝置畫像補讀

本次完成 H1「我的歷程」三個分頁全面雲端化（Azure Table Storage：`ExplorationHistory`、`FavoriteJobs`、`InterviewHistory`＋私有 Blob Storage：`interview-audio`），並修正多項前端與帳號隔離邊界：

- **探索紀錄與收藏職缺雲端化**：新增 `backend/src/features/history/storage.ts` 與 `api.ts`（`GET/POST/DELETE /api/history/explorations`、`/api/history/favorites`），強制驗證 Firebase ID token、依 `PartitionKey = uid` 隔離、收藏 `RowKey` 採 `sha256(jobId)` 避開特殊字元且去重；前端以 `src/features/history/services/historyApi.ts` 串接並共用單帳號收藏快取，未設 `VITE_API_BASE_URL` 時自動退回本機 `localStorage`。
- **F1 暫存 UID 隔離與 Firebase 延遲載入**：移除 `exploreStorage.ts` 頂層靜態 `import { auth }`，消除未設 Firebase 時啟動白畫面；暫存鍵拆分為 `ncu_intern_explore_state_v2_uid_<uid>` 與 `ncu_intern_explore_state_v2_guest` 並清理舊共用鍵。Vite 建置將 `auth` 重新拆為獨立 chunk（`dist/assets/auth-*.js`），零警告通過。
- **F2 登入授權恢復、請求中止與跨裝置補讀**：`JobsPage.tsx` 已登入卻遇 `AUTH_REQUIRED` 時改提供「先登出再重新登入」（呼叫 `requestSignOut`）；`api.ts`、`jobsApi.ts`、`JobsPage.tsx` 補上 `AbortController` 避免 `React.StrictMode` 重複送出兩次 `POST /api/jobs/match`；本機無該帳號探索報告時（如換裝置登入），批次媒合與外部 JD 健檢共用 `resolveLatestProfile()` 自動補讀雲端最新一筆探索報告。

### 已執行之全量自動驗證（2026-12-03，共 127 項全部通過）

| 指令 | 通過數 | 驗證範圍 |
| --- | --- | --- |
| `npm run build` | 通過 | 前端 TypeScript 檢查與 Vite 正式建置（零警告、`auth` 獨立 chunk）。 |
| `npm run test:jobs` | 9 / 9 | F2 西元／民國年日期解析、台北時區截止判定與陳舊檢查。 |
| `npm run test:media` | 23 / 23 | F3 錄音、60／120 秒倒數、Speech 連續辨識、語速量測與逐字稿編輯。 |
| `npm run test:feedback` | 11 / 11 | F3 回饋面板來源標示、版本隔離、原句核對與 N/A／0 分辨。 |
| `npm run test:evaluation` | 6 / 6 | F3 確認稿評估請求、重複提交防護與過期回應隔離。 |
| `npm --prefix backend run test:history` | 3 / 3 | H1 探索紀錄與收藏職缺 API 401 授權、Zod 驗證、UID 隔離、特殊字元 `jobId` 去重與刪除。 |
| `npm --prefix backend run test:explore` | 9 / 9 | F1 探索分析 API 授權、格式驗證與 Structured Output 整理。 |
| `npm --prefix backend run test:jobs` | 8 / 8 | F2 批次媒合與自訂 JD 健檢 API 授權、驗證與降冪排序。 |
| `npm --prefix backend run test:speech` | 11 / 11 | Speech Token 換發、Firebase 驗證、Table 限流與 ETag 競爭。 |
| `npm --prefix backend run test:bank` | 47 / 47 | 面試題庫 120 題、6 題型、4 規準結構與發布狀態驗證。 |

> **待人工／雲端驗收項目**：上述自動測試均使用模擬服務；正式雲端環境變數填入、Firebase Authorized domains 加入 SWA 公開網域、真實瀏覽器麥克風多句辨識、兩組真實 Google 帳號跨裝置隔離與 Azure Storage 30 天 Lifecycle Management 規則仍需於部署後實機驗收。

---

## 2026-12-02｜連續辨識只保留第一句的修正

本次實機回報：錄音可正常回放，但同步逐字稿只保留第一句。檢查已安裝的 Speech SDK，`SpeechServiceRecognizer` 以 `requestId` 填入 `resultId`，同一次連續辨識的多個 `speech.phrase` 可能共用此值。原本僅以 `resultId` 去重，會將後續句子誤認為重送。

`src/services/speech.ts` 現在以 `resultId`、音訊起點 `offset` 及片段長度 `duration` 組合識別鍵，`useSpeechRecognition` 依此鍵累積最終結果。同一音訊片段的重送不重複加入；在不同時間再說一次相同內容仍保留。修改不涉及授權、限流或錄音方式。

新增測試先重現只剩第一句的錯誤，再驗證修正後的多句累積、相同句子重說、重送去重、停止時最後一句及舊回合隔離；頁面流程也改以共用 `resultId` 驗證手動與倒數停止。`npm run test:media` 23 項全部通過，`npm run build` 成功。真實麥克風的多句辨識由使用者重新錄音驗收。

## 2026-12-02｜AI 回饋呈現介面

已完成 `FeedbackPanel`、`ScoreCard` 與 `EvidenceCard`，並接上模擬面試頁的逐字稿及回饋狀態。分為整體表現、各面向評估、優點、改善方向、原句證據、下次練習與客觀語音量測七個區塊。

- 整體表現只整理各面向的等級；優點取自有原句支持且等級至少為 2 的項目，改善方向整理等級未達 3 的項目，不另計總分。
- 原句卡保留確認稿中的原文與空白，將評估依據及該項目的 `next_action` 放在一起。下一次練習依等級由低到高排列；N/A 不列入優點、改善或練習項目。
- 題目、規準、回答回合或逐字稿版本不符，以及缺項、重複項、不合法等級或無法逐字核對的證據，都不顯示為有效結果。修改或重新錄音後，舊回饋只顯示過期提示。
- 回答時長採本次錄音的起訖時間，包含停頓；語速尚無量測，顯示「未量測」。沒有錄音的文字回答也顯示「未量測」，不以 60／120 秒設定值或文字長度推估。
- 頁面下方可展開固定的人工預寫範例，題目、確認稿、規準及回饋彼此獨立，明確標示「預寫示範 · 非即時 AI 分析」。範例不會寫入使用者回答或當作本次分析結果。

此項完成範圍為呈現介面及狀態串接。現有題型、抽題與 Speech API 已有前後端呼叫，Azure OpenAI 也已有共用模型呼叫模組；目前工作區的 `InterviewPage` 尚無呼叫面試評估服務並將結果交給 `acceptFeedback` 的流程，註冊的後端路由也未見面試評估端點。這不代表既有 API 未串接，也不判斷工作區外已部署的服務。面板在沒有結果時顯示「目前尚未取得本次 AI 回饋」，另支援載入、失敗與重試狀態。

自動驗證：`npm run build` 成功；`npm run test:feedback` 11 項通過，涵蓋來源標示、版本隔離、證據核對、N/A 與 0、未量測與實測 0、文字跳脫及範例規準快照；`npm run test:media` 22 項通過，含頁面正確傳遞本次錄音時長與範例隔離。

畫面驗收由使用者自行操作，不再使用 computer-use。啟動前端後，在 `/interview` 展開「查看 AI 回饋呈現範例（預寫示範）」檢查七個區塊、原句與確認稿一致、建議對應評估面向，以及窄螢幕單欄排列。範例沒有音訊，兩項語音量測都應為「未量測」；正式回答可另以錄音起訖時間核對實際時長。

## 2026-12-02｜錄音、Speech Token 與逐字稿

完成標準：**錄音時可以取得語音辨識結果，錄音結束後可以顯示完整逐字稿。**

目前已完成程式實作、自動測試與合成語音的 Azure 連線測試；真實麥克風、登入及瀏覽器權限的完整操作仍待人工驗收。下方的初始骨架紀錄保留為歷史資料，不代表目前功能狀態。

### 實作範圍

| 項目 | 目前行為 |
| --- | --- |
| 錄音 | 使用瀏覽器 `MediaRecorder`，成功開始錄音才倒數，支援 60／120 秒、手動停止、時間到自動停止及錄音回放。 |
| 語音授權 | 後端用 Speech Key 換取短效 Token；API 先驗證 Firebase ID token，再檢查 Azure Table 限流。 |
| 即時辨識 | 模擬面試頁預設啟用 Speech，以 `zh-TW` 連續辨識；暫時文字顯示在「正在辨識」，最終句子持續累積到逐字稿。 |
| 停止與收尾 | 停止錄音後繼續接收最後的最終結果；正常 `EndOfStream` 不視為失敗，等待 SDK 停止完成後才開放編輯。 |
| 回合隔離 | 每次成功開始錄音建立新的回合 ID；重新錄音清除前次內容，忽略舊回合的遲到結果。 |
| 錯誤處理 | 授權或準備失敗時不開始錄音；辨識中斷、停止失敗或收尾逾時時顯示錯誤，保留已收到的文字。 |
| 保存範圍 | 錄音與逐字稿暫存在目前頁面，可試聽與校正；尚未串接 AI 面試評估或個人紀錄保存。 |

主要程式位置：

| 檔案 | 責任 |
| --- | --- |
| [`backend/src/azure/speech.ts`](../backend/src/azure/speech.ts) | 讀取 Key／Region，向 Azure 換取 Token，處理設定、連線與回應錯誤。 |
| [`backend/src/azure/speechToken.api.ts`](../backend/src/azure/speechToken.api.ts) | 註冊 Token API，驗證 Firebase 身分、呼叫限流，再回傳 Token。 |
| [`backend/src/azure/speechRateLimit.ts`](../backend/src/azure/speechRateLimit.ts) | 以 Azure Table 與 ETag 條件更新共用限流計數。 |
| [`src/services/speech.ts`](../src/services/speech.ts) | 取得短效 Token，建立 Speech SDK、接收事件與釋放串流副本。 |
| [`src/features/interview/hooks/useSpeechRecognition.ts`](../src/features/interview/hooks/useSpeechRecognition.ts) | 分開管理暫時文字與最終逐字稿，去除重複結果並隔離不同回合。 |
| [`src/features/interview/hooks/useRecorder.ts`](../src/features/interview/hooks/useRecorder.ts) | 管理麥克風權限、錄音、Blob 回放與資源釋放。 |
| [`src/features/interview/hooks/useCountdown.ts`](../src/features/interview/hooks/useCountdown.ts) | 依實際經過時間倒數，校正背景頁籤延遲並觸發停止。 |
| [`src/features/interview/InterviewPage.tsx`](../src/features/interview/InterviewPage.tsx) | 串接抽題、錄音、即時結果與可編輯逐字稿。 |

### 設定與啟動前提

前端在專案根目錄的 `.env` 或 `.env.local` 設定 Firebase Web 登入資訊，以及 `VITE_API_BASE_URL=http://localhost:7071/api`。Speech Key 只放在後端，不能使用 `VITE_` 變數傳給前端。

Azure Functions 本機設定使用 `backend/local.settings.json` 的 `Values`；目前程式沒有自動載入 `backend/.env`。正式部署時將對應變數設於 Function App。參考 [`local.settings.example.json`](../backend/local.settings.example.json)，保留已有設定，修改後重啟後端。

| 後端變數 | 設定要求 |
| --- | --- |
| `AZURE_SPEECH_KEY` | Speech 資源的 Key；只讀取、不回傳也不記錄。 |
| `AZURE_SPEECH_REGION` | 與 Key 同一個資源的區域，例如 `eastasia`，程式由區域建立換 Token 位址。 |
| `FIREBASE_PROJECT_ID` | 與前端 `VITE_FIREBASE_PROJECT_ID` 指向相同 Firebase 專案。 |
| `SPEECH_RATE_LIMIT_STORAGE_CONNECTION_STRING` | 限流 Table 的連線字串；留空時使用 `AzureWebJobsStorage`。 |
| `AzureWebJobsStorage` | 作為限流連線的備用設定；本機可使用 `UseDevelopmentStorage=true`，並啟動包含 Table 服務的 Azurite。 |

此 Token API 只接受正式 Firebase ID token；若設定 `FIREBASE_AUTH_EMULATOR_HOST`，會拒絕發出 Speech Token。範本中的 `AZURE_SPEECH_ENDPOINT` 目前沒有用於這個區域式換 Token 流程。

模擬面試頁必須先成功抽題才能開始錄音。題型與抽題 API 只接受已發布題庫；若回傳 `409 / INTERVIEW_BANK_NOT_PUBLISHED`，需由團隊完成題庫審查與發布，再進行頁面驗收。

### Speech Token API 契約

`POST /api/speech/token`，標頭為 `Authorization: Bearer <Firebase ID token>`，不需請求本文。成功回傳 `200`：

```json
{
  "token": "<短效 Speech Token>",
  "region": "eastasia",
  "expires_at": "2026-12-02T00:10:00.000Z"
}
```

以上為欄位格式示例，到期時間由每次請求計算。Token 到期時間從發出 Azure 請求時起算 10 分鐘；換 Token 的逾時為 10 秒。前端使用現有麥克風串流的副本直接向 Azure 傳送語音，錄音 Blob 保留在瀏覽器，後端不接收音檔。

所有 API 回應包含 `Cache-Control: no-store`。錯誤本文統一為 `{ code, message, retryable }`：

| HTTP 狀態 | `code` | 觸發條件 |
| --- | --- | --- |
| `401` | `AUTH_REQUIRED` | 未提供有效的 Firebase Bearer Token，或 Token 無效、過期。 |
| `429` | `SPEECH_RATE_LIMITED` | 個人／全站配額用盡，或限流更新持續競爭；回傳 `Retry-After` 秒數。 |
| `503` | `SPEECH_NOT_CONFIGURED` | Speech Key 或 Region 缺少／格式不正確，`retryable` 為 `false`。 |
| `503` | `SPEECH_TOKEN_FAILED` | Azure 授權失敗或沒有回傳有效 Token。 |
| `503` | `SPEECH_UNAVAILABLE` | Azure 連線或讀取回應失敗／逾時。 |
| `503` | `SPEECH_TOKEN_UNAVAILABLE` | Firebase 設定、驗證服務或限流儲存體異常。 |

個人限制為每分鐘 3 次、每日 50 次；全站為每分鐘 100 次、每日 1000 次，皆使用 UTC 固定時間窗。全站先計數，因此已驗證但超過個人配額的請求也計入全站配額。儲存體失敗時不發 Token；使用者 ID 以 SHA-256 雜湊作為限流列鍵。這些限制控制 Token 發放次數，不等於限制已發 Token 的 Speech 使用量。

### 已執行的自動驗證

以下指令由專案根目錄執行，結果記錄於 2026-12-02：

| 指令 | 結果與範圍 |
| --- | --- |
| `npm run test:media` | 13 項通過，涵蓋錄音、倒數、SDK 串接、即時文字、最後一句、錯誤保留及頁面逐字稿顯示。 |
| `npm --prefix backend run test:speech` | 11 項通過，涵蓋 Key 換 Token、Firebase 驗證、限流與 ETag 競爭、錯誤回應及憑證不外洩。 |
| `npm run build` | 前端 TypeScript 檢查與 Vite 正式建置通過。 |
| `npm --prefix backend run build` | 後端 TypeScript 編譯通過；亦由 `test:speech` 執行。 |

測試程式為 [`interview-media.test.cjs`](../tests/interview-media.test.cjs)、[`speech-recognition.test.cjs`](../tests/speech-recognition.test.cjs) 與 [`speech-token.test.cjs`](../backend/tests/speech-token.test.cjs)。自動測試使用模擬麥克風、SDK、Firebase 與儲存體，不代表已完成真實登入、麥克風或正式儲存體的整體驗收。

### 已執行的 Azure 合成語音測試

本次直接呼叫後端 `issueSpeechToken()` 換取 Token，再用合成測試語音驗證 Azure Speech SDK 的連續辨識。此測試不經過 Token API 的 Firebase 驗證與 Table 限流，也沒有使用瀏覽器麥克風。

輸入的合成語音：

> 你好，這是一段語音辨識測試。我正在練習面試，錄音結束後會顯示完整逐字稿。

結果：換 Token 成功，收到 **14 次暫時辨識結果、2 段最終辨識結果**。實際累積逐字稿如下，保留服務回傳的文字及分段：

```text
你好，這是一段語音辨識測試。
我正在練習面試錄音結束後會顯示完整逐字稿。
```

開發機保留 `artifacts/speech-acceptance.cjs`、`.wav` 與 `.json` 供本機核對，這些產物由 Git 忽略，不是取得 Repository 後必備的檔案。報告不包含 Key 或 Token。

### 待完成的瀏覽器人工驗收

使用 localhost 或 HTTPS，啟動前後端及限流儲存體後，依序檢查。以下項目尚未以真實麥克風逐項驗收：

- [ ] 登入後載入題型並抽題；「同步產生逐字稿」預設開啟。
- [ ] 按「開始錄音」並允許麥克風，準備期間不倒數，成功錄音才開始計時。
- [ ] 說兩句以上，錄音中可看見「正在辨識」的暫時文字，最終句子累積到逐字稿。
- [ ] 說完最後一句立即手動停止；等待收尾完成後，前面各句及最後一句都仍顯示，且可校正文字。
- [ ] 分別選 60 秒及 120 秒，確認倒數結束會停止錄音並收齊最後結果。
- [ ] 完成後可試聽錄音；重錄會清除舊文字，舊回合的遲到結果不混入新稿。
- [ ] 無聲錄音明確顯示沒有辨識到文字；服務中斷或收尾逾時不顯示為成功，保留已收到的內容。
- [ ] 取消麥克風權限或取消準備時不開始錄音；離開頁面後停止收音。
- [ ] 登出時不能取得 Speech Token；超過配額時顯示限流提示。
- [ ] 修改後的逐字稿可保留在本頁；「標記本題已練習」只影響本輪抽題，不代表已保存紀錄或送出 AI 評估。

上述「完整」指已累積本回合收到的所有最終辨識句子，仍需使用者確認辨識內容。Speech 收尾最多等待 8 秒；逾時時保留已收到文字並提示逐字稿可能不完整，不將暫時文字當作確認稿。

AI 面試評估、Structured Output、逐字稿確認與版本保存、Firestore／Storage 個人資料隔離及正式部署仍需另行實作或驗收。評估設計見 [F3 AI 面試評估規則](interview-evaluation-rules.md)。

---

## 2026-12-02｜`ask&matching` 分枝（F1 探索問答、Node.js 後端 AI 分析與 ID token 驗證、F2 職缺基礎）

本紀錄對應 `ask&matching` 分枝（已合併 `origin/main` 引入 `backend/` Azure Functions v4 與 PR #1 `feat/firebase-auth`）。詳細架構與規格請見 [F1 探索問答與 AI 分析說明](explore.md) 及 [F2 職缺媒合基礎說明](jobs-matching.md)。下方的 2026-11-25 初始骨架紀錄保留作為歷史資料。

### 實作範圍

| 項目 | 目前狀態 |
| --- | --- |
| F1 探索問答與題庫 | 已完成 5 維度 20 題（8 核心題 + 12 擴充題）、`QuestionCard` 互動、單題修改（含取消還原）與擴充題分批加入。 |
| F1 示範模式整理 | 已同步修正 `exploreDemo.ts`，對齊新版題庫選項文字並整合 `choice` 與選填 `text`。 |
| F1 本機暫存與驗證 | 已完成 `localStorage` Schema v2（`ncu_intern_explore_state_v2`）、舊版鍵清理、重新整理狀態還原與 `loadSavedAnalysis()`。 |
| F1 後端 AI 分析與 ID token 驗證 | 已移除舊版 Python `api/` 目錄（含 `main.cpython-313.pyc`），統一於 `backend/src/features/explore/` 實作 `POST /api/explore/analyze`：強制驗證 `Authorization: Bearer <Firebase ID token>`、共用 `backend/src/azure/openai.ts` 並輸出 Structured JSON；前端 `exploreApi.ts` 與 `ExplorePage.tsx` 已串接登入憑證與未登入引導。 |
| F2 職缺型別與截止日工具 | 已完成 `JobPosting` 等型別與 `deadline.ts`（西元／民國年解析、台北時區狀態判斷、過期過濾、資料陳舊檢查）；`JobsPage.tsx` 仍為占位頁。 |

### 已執行的自動檢查（2026-12-02）

| 指令 | 結果與範圍 |
| --- | --- |
| `npm --prefix backend run test:explore` | 9 項全部通過（含後端 `tsc` 編譯），涵蓋缺少／非 Bearer 授權標頭（401）、未設定 `FIREBASE_PROJECT_ID`（503）、非 JSON（415）、超長請求（413）、非法 JSON 與空題目陣列（400）、驗證通過回傳 `live_ai`（200）及 Responses API 結構化輸出整理。 |
| `npm --prefix backend run test:bank` | 47 項全部通過，確認既有 F3 題庫載入與驗證功能不受影響。 |
| `npm run test:jobs` | 9 項全部通過（`tests/jobs-deadline.test.cjs`），涵蓋西元／民國年格式、閏年與非法日期、台北時區跨日邊界、`soonDays` 邊界、`filterActivePostings` 與 `isStale` 判斷。 |
| `npm run build` | 通過（`tsc -b && vite build`），確認前端 TypeScript 型別（含 F1、F2 工具與 Firebase Auth）及 Vite 正式建置輸出 `dist/` 無錯誤。 |

### 尚未驗證項目

- 本分枝尚未建立前端 F1（`exploreStorage`、`exploreSchema`、`exploreDemo`）的自動化單元測試。
- 尚未於本機同時啟動 `func start` 與前端並呼叫真實 Firebase ID token 及 Azure OpenAI 服務進行端到端實測。
- 尚未進行瀏覽器實機人工操作驗收（包含手機／桌面響應式版面、重新整理還原與 Firebase Google 登入）。
- F2 職缺資料來源抓取、`JobsPage.tsx` 畫面、帳號資料隔離／Firestore 持久化及雲端後端部署尚未實作。

### 待完成的本機／瀏覽器人工驗收清單

#### 1. F1 示範模式（不啟動後端、`VITE_API_BASE_URL` 留空）

- [ ] 進入 `/explore` 並開始問答，依序完成 8 題核心題（不填選填文字也應正常產出整理），確認未選選項時「下一題」維持停用、字數上限 500 字與 `Ctrl+Enter` 快捷鍵正常。
- [ ] 作答中途重新整理頁面，確認可接續進度；於報告頁點「修改此題」後按「取消修改」（含中途重新整理後取消），確認答案正確還原。
- [ ] 送出後確認報告頂部顯示「示範模式」徽章，推薦方向、硬實力、軟實力、原話整理與排雷條件皆正確對應選取內容。
- [ ] 點選「再多探索 3 題」可追加擴充題，完成後重新生成報告；點「全部重新開始」可清空 `ncu_intern_explore_state_v2`。
- [ ] 點選「前往職缺媒合（功能二）」可正常導向 `/jobs`。

#### 2. F1 真實 AI 分析模式（啟動 `backend/` 並設定 `VITE_API_BASE_URL=http://localhost:7071/api`）

- [ ] 確認 `backend/local.settings.json` 已填入 `FIREBASE_PROJECT_ID` 與 `AZURE_OPENAI_*`，啟動 `cd backend && npm start` 後確認 `exploreAnalyze: [POST] http://localhost:7071/api/explore/analyze` 已註冊。
- [ ] 未登入狀態送出分析，確認畫面攔截並顯示「Google 登入」按鈕，不呼叫 Azure OpenAI 也不回退示範模式。
- [ ] 直接以無效或空白 `Authorization` 標頭呼叫 `POST http://localhost:7071/api/explore/analyze`，確認回傳 HTTP `401` 與 `AUTH_REQUIRED`。
- [ ] 完成 Google 登入後送出分析，確認畫面先顯示載入中，成功後顯示「AI 個人探索報告已生成」，且內容符合個人選項與補充文字（無視覺設計傾向時不預設推薦 UI/UX）。
- [ ] 關閉後端伺服器後重試分析，確認進入錯誤畫面並保留全部已作答內容，可按「重試分析」、「回去修改答案」或「回到先前的報告」。

#### 3. 登入與響應式版面

- [ ] 填入 `.env.local` 的 `VITE_FIREBASE_*` 後，驗證右上角 Google 登入／登出、取消彈窗不報錯，以及未設定時顯示「登入尚未設定」。
- [ ] 在 390px 與 1440px 寬度檢查 `/explore` 題目卡、報告標籤與按鈕排列，確認無橫向溢出。

---

## 2026-11-25｜初始骨架驗證紀錄（歷史）

日期：2026-11-25

已執行：

- 逐一檢查 TypeScript 檔案的相對匯入目標存在。
- 檢查 package、TypeScript 與 Azure SPA 設定可解析為 JSON。
- 確認首頁、F1、F2、F3、H1 的獨立頁面檔案與共用路由存在。
- 確認 HTML 設定為 zh-Hant，並提供手機 viewport 與 SPA 回退。

尚未驗證：

- npm install：執行環境無法解析 registry.npmjs.org，回報 ENOTFOUND；沒有完成套件安裝。
- TypeScript 編譯、Vite production build 與瀏覽器互動／手機版驗證，因此不能宣稱通過。
- Firebase、Firestore、Storage、Azure Functions、OpenAI 與 Speech 尚未串接。

可連網環境下請先執行 `npm install`，再執行 `npm run build`，最後以 `npm run dev` 檢查：

1. 首頁與各導覽入口可切換，重新整理子路由仍正常。
2. 390px 與 1440px 寬度下，沒有橫向溢出，手機選單可開關。
3. 登入與關於視窗可用 Escape 關閉，焦點返回觸發按鈕。
4. 面試 60／120 秒選擇切換顯示，但沒有開始錄音。
5. 我的歷程分類可切換，沒有顯示虛構私人紀錄或成功登入。
6. 不存在的路由出現 404，回首頁按鈕正常。

這份清單不代表三大功能的正式驗收；完整業務驗收沿用團隊共識與 Demo 規格。
