# CareerPilot

實習探索與準備助手，Microsoft × NCU AI Innovation Demo Day。

前端使用 **React + TypeScript + Vite**，後端使用 **Node.js + TypeScript + Azure Functions v4**。前後端在同一個版本庫中，各自維護套件與啟動指令。快速開始

以下步驟直接在 **VS Code 的整合式終端機（Terminal）** 操作，請依序執行。每位組員都需要在自己的電腦完成首次設定；同一份本機專案切換 branch 時，通常不必重新安裝。

VS Code Terminal 是終端介面，裡面可使用 PowerShell、Command Prompt（CMD）、Git Bash 等 shell。下方的 `node`、`npm` 與 `git` 指令可在這些 shell 中執行；建立設定檔則使用 VS Code 檔案總管操作。

### 1. 開啟專案並確認環境

建議團隊統一使用 **Node.js 24**，前端最低需求為 22.12；後端使用 Node.js 24 型別。確認 VS Code 檔案總管最上層有 `package.json`，且終端機位於該專案資料夾，再逐行貼上以下指令確認版本：

```sh
node --version
npm --version
```

兩行都應顯示版本號。若找不到 `node` 或 `npm`，請先安裝 Node.js，再重新開啟 VS Code。若終端機不在專案根目錄，可在 VS Code 檔案總管對專案根目錄資料夾按右鍵，選擇「在整合式終端機中開啟」。

後端另需安裝 **Azure Functions Core Tools v4**，確認指令：

```sh
func --version
```

應顯示 `4.x.x`。Windows 可依[官方安裝說明](https://learn.microsoft.com/en-us/azure/azure-functions/functions-run-local#install-the-azure-functions-core-tools)使用 64 位元 MSI 安裝程式；目前開發環境已確認可使用 `4.17.0`。`@azure/functions` 是程式套件，Core Tools 才是提供 `func` 指令的本機執行工具，兩者都需要。

若使用 npm 安裝 Core Tools 時卡在 `postinstall` 或下載失敗，可先停止安裝，執行 `npm uninstall -g azure-functions-core-tools`，再改用官方 MSI；之後完全關閉並重新開啟 VS Code，重新載入 PATH。若 `func` 仍回報找不到 npm 的 `lib/main.js`，在 PowerShell 執行 `Get-Command func -All` 檢查是否仍指向失效的舊啟動檔。標準 MSI 安裝位置也可直接檢查：

```powershell
& "$env:ProgramFiles\Microsoft\Azure Functions Core Tools\func.exe" --version
```

### 2. 安裝專案套件

在專案根目錄安裝前端套件：

```sh
npm ci
```

再安裝後端套件，這行也在專案根目錄執行：

```sh
npm --prefix backend ci
```

兩邊各有自己的 `package.json` 與 `package-lock.json`。前端套件安裝到 `node_modules/`，後端套件安裝到 `backend/node_modules/`；不用重新執行 `npm init`，也不必逐一安裝 Firebase、Azure Functions 或 TypeScript。安裝需要網路，指令成功結束後再進行下一步。

根目錄 `package.json` 已透過 `overrides` 將 Firestore 使用的 `@grpc/grpc-js` 指定為 `1.13.7`。提交與取得套件變更時，請保留設定與 lockfile，並重新執行對應專案的 `npm audit`；不要為了清除警告直接執行 `npm audit fix --force`。

### 3. 建立本機環境設定

前端設定放在專案根目錄。首次設定時，在 VS Code 左側檔案總管操作：

1. 選取根目錄的 `.env.example`，按 Ctrl+C，再按 Ctrl+V 複製一份。
2. 將複製出的檔案重新命名為 `.env.local`，並確認仍放在專案根目錄。
3. 若已有 `.env` 或 `.env.local`，直接編輯既有檔案，保留已填好的本機設定；同名變數以 `.env.local` 優先，避免兩份設定互相覆蓋。

本機呼叫後端時，設定 API 基底網址，注意包含 `/api`：

```dotenv
VITE_API_BASE_URL=http://localhost:7071/api
```

Google 登入需要填入 Firebase Web App 的 `VITE_FIREBASE_API_KEY`、`VITE_FIREBASE_AUTH_DOMAIN`、`VITE_FIREBASE_PROJECT_ID`、`VITE_FIREBASE_APP_ID`。其餘 Storage、Messaging、Analytics 欄位依使用需求設定；目前沒有初始化這些服務。Firebase Console 須啟用 Authentication 的 Google 登入，並在 Authorized domains 加入本機與正式網站的網域。缺少必要登入設定時，仍可瀏覽公開頁面。

此檔案與 `package.json` 同一層，不放在 `src/`，也不提交 Git。新增前端環境變數時，請同步更新 `.env.example`。

**所有 `VITE_` 變數會進入公開前端；Azure API 金鑰、Firebase Admin 憑證只能放在後端環境設定中。** 修改環境變數後，需停止並重新執行 `npm run dev`。

後端設定放在 `backend/local.settings.json`。首次設定時，在根目錄執行下列 PowerShell 指令；若檔案已存在，直接編輯，不要覆蓋已填的值：

```powershell
Copy-Item .\backend\local.settings.example.json .\backend\local.settings.json
```

範本已設定 Node.js 執行環境、7071 埠，以及允許 `http://localhost:5173`、`http://127.0.0.1:5173` 呼叫的本機 CORS 規則。只測試健康檢查時，`AzureWebJobsStorage` 可留空；Speech Token API 需要 Table 儲存體以檢查頻率，設定方式見下方。後端設定範本可提交 Git，實際的 `local.settings.json` 已被忽略；未來新增金鑰時只填入實際設定，範本保持空白。

#### Speech Token 後端設定

在 `backend/local.settings.json` 的 `Values` 補上以下設定，正式部署時則放在 Function App 的應用程式設定：

| 變數                                            | 用途                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `AZURE_SPEECH_KEY`                            | Azure Speech 資源的 Key，僅由後端讀取。                                                                  |
| `AZURE_SPEECH_REGION`                         | 同一個 Speech 資源的區域，例如 `eastasia`；換 Token 位址由此建立。                                     |
| `FIREBASE_PROJECT_ID`                         | 與前端登入使用的 Firebase Project ID 相同，供後端驗證 ID token。                                         |
| `SPEECH_RATE_LIMIT_STORAGE_CONNECTION_STRING` | 儲存限流計數的 Azure Storage 連線字串；留空時使用 `AzureWebJobsStorage`。需有建立與讀寫 Table 的權限。 |

本機可將 `AzureWebJobsStorage` 設為 `UseDevelopmentStorage=true`，並啟動包含 Table 服務的 Azurite。此 API 強制驗證正式 Firebase ID token；設定了 `FIREBASE_AUTH_EMULATOR_HOST` 時會拒絕發出 Speech Token。

前端以 `POST /api/speech/token` 呼叫，帶上 `Authorization: Bearer <Firebase ID token>`，不需傳送本文。`backend/src/azure/speechToken.api.ts` 依序驗證身分、檢查限流，再呼叫 `backend/src/azure/speech.ts` 向 Azure 換取 Token。成功回傳：

```json
{
  "token": "<短效 Speech Token>",
  "region": "eastasia",
  "expires_at": "<ISO 8601 到期時間>"
}
```

Speech Token 的有效期約 10 分鐘，後端從送出換取請求時起算到期時間，保守扣除連線耗時；[Azure Speech 官方說明](https://learn.microsoft.com/en-us/azure/ai-services/speech-service/rest-speech-to-text-short)描述此換取流程。回應包含 `Cache-Control: no-store`，Key 不會回傳。每位使用者每分鐘最多 3 次、每日最多 50 次；全站每分鐘最多 100 次、每日最多 1000 次，使用 UTC 固定時間窗。已驗證但超過個人配額的請求也會計入全站配額。

未登入或 ID token 無效時回傳 `401`；超過頻率限制時回傳 `429` 與 `Retry-After` 秒數；設定、驗證服務、限流儲存體或 Azure 服務異常時回傳 `503`。錯誤本文為 `{ code, message, retryable }`。限流儲存失敗時會停止發出 Token。這些限制控制 Token 發放次數，Speech 用量與預算另由 Azure 管理。

#### 錄音與逐字稿驗收

完成標準：錄音時可以取得語音辨識結果，錄音結束後可以顯示完整逐字稿。

1. 啟動前後端與限流儲存體；本機使用 `UseDevelopmentStorage=true` 時，確認 Azurite 的 Table 服務也已啟動。
2. 登入後進入模擬面試頁並抽一題。「同步產生逐字稿」預設開啟，按「開始錄音」並允許麥克風權限。
3. 說兩句以上的話。錄音時應顯示「正在辨識」的暫時文字，確認過的句子會持續累積到「回答文字／逐字稿」。
4. 說完最後一句後按「停止錄音」，或讓倒數自動結束。畫面會顯示正在等待最後的辨識文字，此時仍會接收最後一句。
5. 辨識結束後，逐字稿應包含前面各句及最後一句，並可直接校正文字；錄音可以試聽。重新錄音會建立新的回合，清除前次內容。

沒有辨識到文字時會明確提示；辨識中斷或收尾逾時時會顯示錯誤並保留已收到的文字，應先確認內容再繼續。瀏覽器麥克風需透過 localhost 或 HTTPS 使用。取消勾選逐字稿時，只產生本機錄音。

執行 `npm run test:media` 可驗證即時結果、停止後才回來的最後一句、手動與倒數停止後的逐字稿顯示，以及重新錄音與錯誤處理。這些自動測試使用模擬麥克風與 SDK；真實麥克風、登入及瀏覽器權限依上述步驟另行驗收。

#### 面試紀錄與錄音儲存設定（Azure Table + 私有 Blob Storage）

F3 面試紀錄與 H1「我的歷程 → 面試紀錄」採用後端驗證 Firebase ID Token 取得 `uid`，並直接複用 Azure Storage（Table + 私有 Blob）保存個人資料：

- **環境變數**：`HISTORY_STORAGE_CONNECTION_STRING`（留空時自動回退使用 `AzureWebJobsStorage`；本機設為 `UseDevelopmentStorage=true` 搭配 Azurite）。
- **文字紀錄**：存於 Azure Table Storage `InterviewHistory`（`PartitionKey = uid`、`RowKey = attempt_id`），保存題目與規準快照、回合設定、原始／確認逐字稿、AI 回饋、練習日期與實際錄音時長（無錄音存 `null`）。
- **錄音保存**：預設**關閉**；僅於使用者明確勾選同意（帶 `X-Audio-Consent` 標頭）時才上傳至私有 Blob Container `interview-audio/{uid}/{attempt_id}.audio`（限制 `audio/*`、上限 10MB）。播放時透過後端驗 Token 串流回傳，不產生公開網址。
- **30 天到期清理**：上線後請在 Azure Portal → Storage Account → **Lifecycle management** 新增規則，設定 `interview-audio/` 前綴的 Base blobs 超過 30 天自動刪除；後端讀取時亦會比對到期時間並對已過期音檔回傳 `410`。
- **後端路由**：`GET / POST /api/interview/history`、`DELETE /api/interview/history/{attemptId}`、`GET / POST /api/interview/history/{attemptId}/audio`。

### 4. 啟動前後端（本機開發開三個終端機）

本機完整開發（含面試錄音 Speech Token、AI 評估限流與面試紀錄儲存）請開啟**三個終端機**並保持執行（停止各自服務按 Ctrl+C）：

1. **終端機 A：啟動 Azurite（提供本機 Table + Blob 儲存體）**

   ```powershell
   npx azurite
   ```
2. **終端機 B：啟動 Azure Functions 後端（port 7071）**

   ```sh
   cd backend && npm start
   ```

   `prestart` 會先執行 TypeScript 編譯，再由 `func start` 載入 `dist/index.js`。啟動後應看到 `health`、`interviewTypes`、`drawInterviewQuestion`、`speechToken`、`evaluateInterview`、`interviewHistory`、`interviewHistoryItem`、`interviewHistoryAudio` 等路由。

   若 PATH 尚未更新，但 MSI 版已安裝，可在 `backend` 目錄用 PowerShell 啟動：

   ```powershell
   npm run build
   & "$env:ProgramFiles\Microsoft\Azure Functions Core Tools\func.exe" start
   ```
3. **終端機 C：在專案根目錄啟動前端（port 5173）**

   ```sh
   npm run dev
   ```

   終端機顯示啟動成功後，開啟 http://127.0.0.1:5173 。目前固定使用 5173 埠號，埠號被占用時會停止啟動。修改後端 TypeScript 後，停止後端並重新執行 `npm start`，讓編譯結果生效；目前沒有設定後端熱重載。

#### 面試頁、Azure Speech 與個人紀錄驗收條件

1. **確認 Azurite 已開啟（含 Blob 與 Table 服務）**
   - `backend/local.settings.json` 設定 `"AzureWebJobsStorage": "UseDevelopmentStorage=true"` 時，限流（`speechRateLimit.ts`、`evaluation-rate-limit.ts`）與面試紀錄儲存（`history.storage.ts`）皆依賴 Azurite。
   - 若沒有開啟 Azurite，載入題型與抽題會正常，但**取得 Speech Token、AI 評估或儲存／讀取面試紀錄會回報 `503`**。
2. **確認後端路由載入完成**
   - 若後端未啟動，模擬面試頁會顯示「目前無法連線至面試服務，請稍後再試。」。
   - 啟動後確認終端機出現 `interviewTypes`、`drawInterviewQuestion`、`speechToken`、`evaluateInterview`、`interviewHistory`、`interviewHistoryItem`、`interviewHistoryAudio` 與 `health` 路由。
3. **開始錄音與保存紀錄前的頁面條件**
   - 網址使用 `http://127.0.0.1:5173` 或 `http://localhost:5173`（符合 `backend/local.settings.json` 的 CORS 與瀏覽器麥克風權限限制）。
   - 先登入 Google／Firebase 帳號，再進行錄音辨識、取得 AI 回饋或保存／檢視個人面試紀錄（相關 API 皆強制驗證 Firebase ID Token）。

### 5. 測試健康檢查與前端 API 呼叫

在另一個 PowerShell 終端機測試後端：

```powershell
Invoke-RestMethod http://localhost:7071/api/health | ConvertTo-Json
```

預期回傳 HTTP 200 與以下 JSON：

```json
{
  "status": "ok",
  "service": "careerpilot-backend"
}
```

健康檢查不需登入，只確認此 HTTP API 可回應，沒有檢查 Firebase、AI、資料庫或題庫讀取是否正常。

接著開啟前端頁面 http://127.0.0.1:5173 ，在 Chrome／Edge 按 Ctrl+Shift+J 開啟 Console，執行：

```js
await (await import('/src/services/api.ts')).apiRequest('health')
```

預期得到相同的 `status` 與 `service`。這會透過現有的前端請求工具，驗證 `VITE_API_BASE_URL` 與瀏覽器的跨來源存取；這段直接匯入 `.ts` 的指令僅適用於 Vite 開發伺服器。若已關閉後端會出現連線錯誤；若未設定基底網址會得到 `NOT_CONFIGURED`；若有 CORS 錯誤，確認前端網址與 `local.settings.json` 的 `Host.CORS` 相符，修改後重啟後端。

直接開啟健康檢查網址或用 PowerShell 呼叫成功，只代表後端能回應，仍需從前端頁面測試瀏覽器端連線。目前未加入網頁上的健康檢查按鈕。`npm run preview` 使用的 4173 埠不在預設本機 CORS 清單中。

### 日常開發與切換 branch

**安裝是以本機專案資料夾為單位，不是每個 branch 各安裝一次。** 同一個資料夾切換分支時，前後端的 `node_modules/`、前端本機環境設定與 `backend/local.settings.json` 通常會保留；它們已被 Git 忽略，不會隨分支切換成另一份。

| 情境                                                         | 需要執行的指令或操作                                                                  |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------- |
| 每位組員首次取得專案                                         | 完成上方步驟 1～5。                                                                   |
| 同一份專案，隔天繼續開發                                     | 開三個終端機分別執行：`npx azurite`、`cd backend && npm start`、`npm run dev`。 |
| 切換 branch，套件清單沒有變更                                | 重啟前後端，不必重裝套件。                                                            |
| 切換 branch、pull 或 merge 後，有套件變更                    | 前端變更在根目錄執行 `npm ci`；後端變更執行 `npm --prefix backend ci`。           |
| 不確定目前套件是否符合分支                                   | 可重新執行 `npm ci`，依目前分支的 lockfile 重裝套件。                               |
| 換電腦、重新 clone，或另開一份 clone／Git worktree           | 在新的專案資料夾重新安裝套件、建立本機設定。                                          |
| `.env.example` 或 `local.settings.example.json` 新增變數 | 補進對應本機設定，填值後重啟對應服務，不覆蓋原有設定。                                |

切換分支前先按 Ctrl+C 停止開發伺服器，並妥善提交或暫存目前修改。團隊版本庫建立後，例如切換到已存在的探索功能分支：

```sh
git switch feature/explore
```

`feature/explore` 是範例名稱，請換成團隊實際分支；若要從目前分支新建功能分支，使用 `git switch -c feature/explore`。

若該分支的套件沒有變更，直接啟動：

```sh
npm run dev
```

若套件有變更，先貼上並等待安裝成功：

```sh
npm ci
```

再啟動網站：

```sh
npm run dev
```

需要為功能新增套件時，使用 `npm install 套件名稱`；開發工具使用 `npm install -D 套件名稱`（請將「套件名稱」換成實際名稱）。前端在根目錄安裝，後端在 `backend` 安裝。將更新的對應 `package.json` 與 `package-lock.json` 一起提交，其他組員取得變更後再在同一個專案目錄執行 `npm ci`。

### 型別檢查與建置預覽

提交 PR 前，在專案根目錄分別確認前後端建置；兩者都會檢查 TypeScript 型別：

```sh
npm run build
npm --prefix backend run build
```

建置成功後，如需檢查正式輸出，再執行：

```sh
npm run preview
```

預設開啟 http://127.0.0.1:4173 ，停止預覽按 Ctrl+C。只想檢查型別時可使用 `npm run typecheck`。

| 指令                                      | 用途                                                                                        |
| ----------------------------------------- | ------------------------------------------------------------------------------------------- |
| `npm run dev`                           | 啟動本機開發伺服器。                                                                        |
| `npm run typecheck`                     | 檢查前端與 Vite 設定檔的 TypeScript 型別。                                                  |
| `npm run test:media`                    | 測試錄音、倒數、Speech SDK 串接、語速量測及面試頁逐字稿流程；不呼叫 Azure。                 |
| `npm run test:feedback`                 | 測試 F3 回饋面板來源標示、版本隔離、原句引用核對與客觀語音量測呈現。                        |
| `npm run test:evaluation`               | 測試 F3 確認稿 AI 評估前端流程、重複提交防護與請求中止。                                    |
| `npm run test:jobs`                     | 執行 F2 `deadline.ts` 日期解析、時區與截止狀態單元測試。                                  |
| `npm run build`                         | 先檢查型別，再產生正式建置檔案至 `dist/`。                                                |
| `npm run preview`                       | 預覽已建置的 `dist/`，預設網址為 http://127.0.0.1:4173 。                                 |
| `npm --prefix backend run typecheck`    | 檢查後端 TypeScript 型別，不輸出編譯檔。                                                    |
| `npm --prefix backend run build`        | 編譯後端程式至 `backend/dist/`。                                                          |
| `npm --prefix backend start`            | 先編譯後端，再啟動 Azure Functions。                                                        |
| `npm --prefix backend run test:bank`    | 先編譯，再執行題庫載入、資料格式、引用與發布驗證測試；使用合成測試資料。                    |
| `npm --prefix backend run test:speech`  | 先編譯，再測試 Speech 換 Token、Firebase 驗證、限流與錯誤回應；使用模擬服務，不呼叫 Azure。 |
| `npm --prefix backend run test:explore` | 先編譯，再執行 F1 探索分析 API 的 Firebase ID token 驗證、請求檢查與回應整理測試。          |
| `npm --prefix backend run test:jobs`    | 先編譯，再執行 F2 職缺媒合與自訂 JD 健檢 API 的驗證與結構化輸出測試。                       |
| `npm --prefix backend run test:history` | 先編譯，再執行 H1 探索紀錄與收藏職缺 API 的授權、Zod 驗證、UID 隔離與刪除測試。             |

前後端的 `node_modules/` 與 `dist/` 由工具產生，透過安裝或重新建置更新。後端題庫測試使用 `npm --prefix backend run test:bank`；`npm test` 仍是初始化時的占位指令。題庫測試通過不代表正式題庫已完成人工審查。

## 專案架構

### 整體目錄樹

以下為目前架構；前後端的 `node_modules/` 與 `dist/` 是安裝、建置產生的目錄：

```text
專案根目錄/
├── .env.example                 # 前端環境變數範本
├── .gitignore                   # 排除套件、建置輸出、本機設定與暫存檔
├── index.html                   # HTML 入口、網站標題、描述與圖示連結
├── package.json                 # 執行環境、套件需求與開發指令
├── package-lock.json            # 鎖定套件版本，供團隊一致安裝
├── README.md                    # 專案說明與協作指南
├── vite.config.ts               # React 插件與 Vite 開發、建置設定
├── tsconfig.json                # TypeScript 設定總入口
├── tsconfig.app.json            # src 前端程式的 TypeScript 設定
├── tsconfig.node.json           # Vite 設定檔的 TypeScript 設定
├── public/                      # 原樣複製至建置輸出的公開檔案
│   ├── favicon.svg              # 網站圖示
│   └── staticwebapp.config.json # Azure Static Web Apps 路由回退與回應標頭
├── src/                         # 前端原始碼，完整內容見下方 src 目錄樹
├── backend/                     # Azure Functions 後端，獨立套件與編譯設定
├── .github/workflows/           # Azure Static Web Apps 前端部署流程
├── docs/                        # 專案文件
│   ├── azure-deployment.md      # Azure Static Web Apps / Function App 部署方案與環境變數設定
│   ├── explore.md               # F1 探索問答與 Azure OpenAI 分析說明
│   ├── jobs-matching.md         # F2 可解釋職缺媒合、外部 JD 健檢與截止日工具說明
│   ├── interview-evaluation-rules.md # F3 評估設計與輸入輸出規範
│   └── verification.md          # 專案與歷史骨架的驗證紀錄與待驗收清單
├── node_modules/                # 安裝產生的套件目錄，不提交 Git
└── dist/                        # 正式建置輸出，不提交 Git
```

### src 目錄樹

`src/` 放前端原始碼；各功能的專用元件、API 呼叫與型別可先放在 `features/` 對應目錄，多個功能共用的內容再放到共用目錄。

```text
src/
├── main.tsx                    # 前端啟動入口，掛載 React 應用程式
├── app/                        # 路由、側邊導覽與全站 Layout
│   ├── App.tsx                 # 頁面與子路由設定
│   ├── Layout.tsx              # 共用版型、導覽與頁面內容區
│   └── navigation.ts           # 導覽項目的網址、名稱與圖示
├── config/                     # 前端應用設定
│   ├── app-config.ts           # API 網址與模式設定
│   └── firebase-config.ts      # Firebase Web App 初始化
├── features/                   # 各功能獨立開發區
│   ├── home/
│   │   └── HomePage.tsx        # 準備總覽首頁與功能入口
│   ├── explore/
│   │   ├── ExplorePage.tsx     # F1 探索問答、AI 分析與報告頁
│   │   ├── components/         # QuestionCard 單題作答卡片與樣式
│   │   ├── data/               # questions.ts（5 維度 20 題情境題庫）
│   │   ├── services/           # exploreApi、exploreDemo、exploreSchema、exploreStorage
│   │   └── types/              # F1 專用型別
│   ├── jobs/
│   │   ├── JobsPage.tsx        # F2 雙軌職缺媒合（精選實習＋貼上外部 JD 健檢＋雲端畫像補讀）
│   │   ├── components/         # JobMatchCard 可解釋診斷卡片與雲端收藏按鈕
│   │   ├── data/               # jobs.ts（10 筆精選示範職缺與預設測試畫像）
│   │   ├── services/           # jobsApi.ts（媒合與 JD 健檢 API 呼叫與離線示範回退）
│   │   ├── types/              # JobPosting、InternshipJob、JobMatchEvaluation 等型別
│   │   └── utils/              # deadline.ts（西元／民國年解析與台北時區狀態判定）
│   ├── interview/
│   │   ├── InterviewPage.tsx   # F3 模擬面試（抽題、錄音、逐字稿校正、AI 回饋與歷程保存）
│   │   ├── interview.api.ts    # 題型、抽題與 AI 評估 API 呼叫
│   │   ├── interviewHistory.api.ts # 面試文字紀錄與私有錄音檔 CRUD API 呼叫
│   │   ├── components/         # AudioRecorder、TranscriptEditor、FeedbackPanel 等元件
│   │   └── hooks/              # 倒數、錄音、Speech 辨識、逐字稿與 AI 評估 Hooks
│   ├── history/
│   │   ├── HistoryPage.tsx     # H1 我的歷程（探索、收藏、面試三分頁雲端列表、播放、刪除與清快取）
│   │   └── services/           # historyApi.ts（雲端 Azure Table 串接）與 historyStorage.ts（離線回退）
│   └── auth/
│       ├── AuthProvider.tsx    # 登入狀態、載入狀態、錯誤與重複操作處理
│       └── auth.ts             # Google 登入、登出、狀態監聽及取得 ID token
├── services/                   # 共用的前端服務
│   └── api.ts                  # API 請求、ID token 傳遞與錯誤處理
├── shared/                     # 跨功能共用元件
│   ├── PageHeading.tsx         # 頁面標題
│   ├── NoticeDialog.tsx        # 提示視窗
│   ├── NotFoundPage.tsx        # 404 頁面
│   └── FeaturePlaceholder.tsx  # 尚未實作功能的占位內容
├── types/                      # 跨功能共用型別
│   └── domain.ts               # 基礎資料型別，依功能規格逐項擴充
└── styles.css                  # 全站共用與響應式樣式
```

### backend 目錄樹

```text
backend/
├── package.json                # 後端套件、main 入口與啟動指令
├── package-lock.json           # 後端套件版本鎖定
├── tsconfig.json               # src → dist 的 TypeScript 編譯設定
├── host.json                   # Azure Functions 主機設定
├── local.settings.example.json # 可提交 Git 的本機設定範本
├── local.settings.json         # 個人本機設定，不提交 Git
└── src/
    ├── index.ts                # 載入並註冊 API
    ├── azure/
    │   ├── openai.ts           # 共用 Azure OpenAI 連線設定
    │   ├── speech.ts           # Azure Speech 短效 Token 換取
    │   ├── speechRateLimit.ts  # Speech Token Table Storage 限流
    │   └── speechToken.api.ts  # POST /api/speech/token
    ├── azure-functions/        # 共用 HTTP API 入口
    │   └── health.ts           # GET /api/health
    ├── features/               # 各功能 API 與業務邏輯
    │   ├── explore/
    │   │   ├── api.ts          # POST /api/explore/analyze（含 Firebase ID token 驗證）
    │   │   └── explore.ts      # F1 請求驗證、Prompt 與 Structured Output 整理
    │   ├── history/
    │   │   ├── api.ts          # GET/POST/DELETE /api/history/explorations 與 /api/history/favorites
    │   │   └── storage.ts      # Azure Table Storage（ExplorationHistory、FavoriteJobs）封裝
    │   ├── jobs/
    │   │   ├── api.ts          # POST /api/jobs/match、POST /api/jobs/analyze-jd
    │   │   └── jobs.ts         # F2 職缺媒合與自訂 JD 健檢邏輯
    │   └── interview/
    │       ├── api.ts          # GET /api/interview/types、POST /api/interview/questions/draw
    │       ├── evaluation.api.ts # POST /api/interview/evaluate（含 Firebase 驗證與限流）
    │       ├── evaluation-rate-limit.ts # 面試評估獨立 Table Storage 限流
    │       ├── evaluation.ts   # AI 面試評估與原句引文核對
    │       ├── history.api.ts  # 面試紀錄與錄音檔 CRUD HTTP API（強制 Firebase 驗證）
    │       ├── history.storage.ts # Azure Table + 私有 Blob Storage 存取封裝
    │       └── interview-prompt.ts # 驗證評估輸入並組合 Prompt
    └── data/
        ├── interview-bank.json # 合併題庫：120 題、6 題型、4 規準（status: published）
        └── interview-questions.json # 轉換前的 120 題草稿，保留作為遷移依據
```

共用健康檢查入口放在 `backend/src/azure-functions/`，各功能 API 與業務邏輯放在 `backend/src/features/`，並統一由 `backend/src/index.ts` 匯入註冊（TypeScript 解析對應 `.ts`，編譯後由 Node.js 載入 `.js`）。

`backend/src/features/interview/interview-bank.ts` 提供合併題庫的載入與驗證。唯一的題庫資料入口為 `backend/src/data/interview-bank.json`，包含 `release`、`sources`、`types`、`rubrics`、`questions`（目前 `status` 為 `published`，納入 120 題、6 種題型與 4 套規準）；後端編譯會將 JSON 複製到 `dist/data/interview-bank.json`。原題的 ID、版本、文字與觀察重點保持不變，舊 `criteria` 改放 `evaluation_focus`，並依題型建立固定規準參照。

`interview-questions.json` 保留作為轉換前的參考資料；新增題目或修訂內容請編輯合併題庫，不要維護兩份正式來源。合併資料中的各面向 0～3 級描述由 AI 依評估規範補寫，尚待人工審查。來源區分既有 AI 草稿、規準設計草稿及外部方法參考；保留先前的查核註記，但沒有重新查核網站，也沒有將方法參考網站標為個別題目的出處。

合併格式的發布資料由 `InterviewBankRelease` 定義：`schema_version` 為數字 `1`，`bank_version` 為版本字串，`status` 為 `draft` 或 `published`；`question_versions` 與 `rubric_versions` 是「ID → 版本」物件，必須與資料完整一致。草稿的 `reviewed_by`、`reviewed_at` 可同時為 `null`，發布時需填入人工審查者與含時區的 ISO 8601 審查時間，並提供來源或原創說明。來源可保留 `verification`、`scope`、`checked_on`、`reuse_permission` 註記；這些註記不表示載入器已自行查證來源。

`loadInterviewBank()` 讀檔後驗證，`validateInterviewBank()` 驗證傳入的未知資料。兩者允許檢查草稿；正式查題或抽題應使用 `getPublishedInterviewCatalog()`，它會重新驗證並拒絕草稿。驗證結果會凍結，避免後續程式改寫版本快照。人工審查與發布仍由團隊執行，驗證程式不會代為批准。

### 前端啟動與 API 串接流程

```text
index.html
  → src/main.tsx：掛載 React、BrowserRouter 與 AuthProvider
  → src/app/App.tsx：依網址選擇功能頁面
  → src/app/Layout.tsx：提供共用版型與導覽
  → src/features/：顯示首頁、探索、職缺、面試或歷程頁面
```

功能頁需要呼叫後端時，可透過 `src/services/api.ts` 的 `apiRequest<T>(path, options, token)` 發送請求。API 基底網址由 `src/config/app-config.ts` 讀取 `VITE_API_BASE_URL`。例如 `apiRequest('health')` 會呼叫本機的 `http://localhost:7071/api/health`；不要在 path 再加一次 `/api`。

`token` 參數可傳入 `src/features/auth/auth.ts` 取得的 Firebase ID token，請求工具會加入 Bearer header。目前 Speech Token API、F1 `POST /api/explore/analyze`、F2 職缺分析 API（`jobs/match`、`jobs/analyze-jd`）、F3 `POST /api/interview/evaluate`、面試歷程 API（`/api/interview/history*`）以及探索／收藏歷程 API（`/api/history/explorations*`、`/api/history/favorites`）皆已強制於後端驗證 Firebase ID token（需設定 `FIREBASE_PROJECT_ID`）；未來新增私人 API 時亦須各自加入驗證。

API 未設定時會拋出 `NOT_CONFIGURED`，不回傳假成功。`T` 是呼叫端型別，正式串接時仍需驗證回應內容。

根目錄 `src/` 內的 `services/` 都是前端程式。Azure AI 呼叫、Firebase ID token 的後端驗證、限流與個人歷程資料（Azure Table Storage：`ExplorationHistory`、`FavoriteJobs`、`InterviewHistory`＋私有 Blob Storage：`interview-audio`）存取由 `backend/` 負責。

## 開發與協作指南

### 功能分工與路由

| 頁面                        | 路由             | 檔案目錄                                              | 負責人   |
| --------------------------- | ---------------- | ----------------------------------------------------- | -------- |
| 初始骨架／首頁              | `/`            | `src/app/`、`src/shared/`、`src/features/home/` | Ariel    |
| F1 探索問答、報告及履歷素材 | `/explore/*`   | `src/features/explore/`                             | 張宜靜   |
| F2 可解釋職缺媒合           | `/jobs/*`      | `src/features/jobs/`                                | 張宜靜   |
| F3 限時錄音模擬面試         | `/interview/*` | `src/features/interview/`                           | Ariel    |
| H1 我的歷程                 | `/history`     | `src/features/history/`                             | 共同整合 |
| Firebase Google 登入        | 共用導覽入口     | `src/features/auth/`                                | Ariel    |

### 開發需求對照表

| 開發需求                 | 修改位置                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------- |
| 實作各功能頁與專用互動   | `src/features/` 對應功能目錄，依上表分工。                                       |
| 新增頁面網址或子路由     | `src/app/App.tsx`。                                                              |
| 調整全站版型、導覽項目   | `src/app/Layout.tsx`、`src/app/navigation.ts`。                                |
| 新增跨功能共用元件       | `src/shared/`。                                                                  |
| 調整全站與響應式樣式     | `src/styles.css`。                                                               |
| 新增跨功能共用資料型別   | `src/types/domain.ts`，先確認欄位契約。                                          |
| 調整 API 設定與請求處理  | `src/config/app-config.ts`、`src/services/api.ts`。                            |
| 新增後端 HTTP API        | `backend/src/azure-functions/`，並在 `backend/src/index.ts` 匯入。             |
| 實作後端面試業務邏輯     | `backend/src/features/interview/`。                                              |
| 更新面試題庫與評估規範   | `backend/src/data/interview-bank.json`、`docs/interview-evaluation-rules.md`。 |
| 新增後端環境變數         | 範本加空白欄位，本機值放 `backend/local.settings.json`。                         |
| 調整網站標題、描述或圖示 | `index.html`、`public/favicon.svg`。                                           |
| 新增前端環境變數         | 更新 `.env.example` 與本機 `.env`，再於使用處讀取。                            |
| 新增套件或調整開發工具   | `package.json`、`vite.config.ts`、`tsconfig*.json`；套件版本由 npm 維護。    |

### 新增功能範例

以模擬面試為例，可依需要擴充現有資料夾，不必一次建立所有子目錄：

```text
src/features/interview/
├── InterviewPage.tsx           # 既有：頁面入口
├── components/                 # 可新增：錄音控制、題目卡片等面試專用元件
├── services/                   # 可新增：面試專用 API 呼叫，可使用 src/services/api.ts
└── types/                      # 可新增：僅面試功能使用的型別
```

F1、F2 各自預留子路由。組員可在自己的功能目錄新增 `components/`、`services/`、`types/`，替換現有 Page 的占位內容並保留同名 export；新增路由時再接入 `src/app/App.tsx`。

### 共用檔案與分支協作規則

- 共同維護一個 GitHub repository，先合入骨架，再各自建立功能分支。
- 各功能優先在自己的目錄開發；共用版型、樣式、路由與型別變更透過 PR 協調。
- 新增共用型別或修改欄位前，先共同確認資料契約。
- 提交前後端原始碼與各自的 lockfile；前後端 `node_modules/`、`dist/`、前端本機環境設定與 `backend/local.settings.json` 已由 `.gitignore` 排除。
- 視覺使用 CSS 與 lucide 圖示；Google Fonts 無網路時會回退系統字型。

## 後續上線與待驗收項目

1. 於 GitHub Repository Variables 填入正式 `VITE_API_BASE_URL` 與 `VITE_FIREBASE_*`，並於 Azure Portal 填入後端機密變數（`FIREBASE_PROJECT_ID`、`AZURE_OPENAI_*`、`AZURE_SPEECH_*`、`HISTORY_STORAGE_CONNECTION_STRING` / `AzureWebJobsStorage`）。
2. 於 Firebase Console Authorized domains 加入 Azure Static Web Apps 公開網域，實測兩組 Google 帳號跨裝置資料隔離、刪除與登出清除快取。
3. 於真實瀏覽器環境完成麥克風權限、連續語音辨識（60／120 秒）與私有錄音 30 天 Lifecycle Management 規則驗證。
4. 視後續需求為 F1／F2 補上獨立限流（比照 F3）及外部職缺合法來源 Adapter。

## Azure Static Web Apps 部署

已準備 `public/staticwebapp.config.json` 的 SPA 回退設定、`platform.apiRuntime`（`node:22`）與基本回應標頭；Vite build 會將此檔案複製至 `dist/`，供部署後重新整理 `/explore` 等子路由時回退至 `index.html`。

| 部署項目        | 設定值            |
| --------------- | ----------------- |
| App location    | `/`             |
| Output location | `dist`          |
| Build command   | `npm run build` |

目前已有 `.github/workflows/azure-static-web-apps-calm-tree-003fafc00.yml`，設定前端 `app_location: "/"`（輸出 `dist`）與後端 `api_location: "backend"`（`api_build_command: "npm run build"`）。正式環境變數（含 `FIREBASE_PROJECT_ID`、`AZURE_OPENAI_*`）、正式 CORS 與 Firebase 資料存取規則仍需於雲端設定及驗證；`local.settings.json` 的設定只用於本機。

正式前端建置前，須在部署環境提供 Firebase Web 設定與正式的 `VITE_API_BASE_URL`，不可把 `http://localhost:7071/api` 當成正式 API 網址。前端 `VITE_` 變數在建置時寫入產物，後端秘密則設定於 Azure Function App 的應用程式設定。
