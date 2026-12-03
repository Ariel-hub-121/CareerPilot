# CareerPilot｜Azure 部署方案與設定指南

> 本文件整理 CareerPilot 前端（Vite React SPA）與後端（`backend/` Node.js Azure Functions v4）的兩種 Azure 部署架構比較、環境變數配置與 `VITE_API_BASE_URL` 路徑約定，供團隊評估與上線設定使用。
>
> 更新日期：2026-12-03｜預設採用方案 A（SWA Managed Functions）

## 1. 部署方案比較總覽

| 比較項目                             | 方案 A：Azure Static Web Apps（Managed Functions）            | 方案 B：SWA 前端 + 獨立 Azure Function App              |
| ------------------------------------ | ------------------------------------------------------------- | ------------------------------------------------------- |
| **架構**                       | 前後端部署在同一個 Static Web App                             | SWA 只託管前端靜態檔，後端部署於獨立 Function App       |
| **CORS 設定**                  | 不需要（前後端同網域，`/api/*` 自動轉發）                   | 必須在 Function App CORS 加入 SWA 公開網域              |
| **前端 `VITE_API_BASE_URL`** | `/api`（同網域相對路徑）                                    | `https://<your-func-app>.azurewebsites.net/api`       |
| **單次請求逾時**               | 約 45 秒                                                      | 可依方案延長（適合較耗時的 AI 呼叫）                    |
| **支援 Trigger**               | 僅支援 HTTP Trigger                                           | 支援 Timer Trigger 等完整功能（例如 F2 定時爬蟲）       |
| **Node 版本彈性**              | 依 SWA 託管支援版本（透過 `staticwebapp.config.json` 指定） | 可自由選用較新版本（如 Node 22／24）                    |
| **適用情境**                   | Demo Day 快速上線、僅需 HTTP API、不想處理 CORS               | AI 回應可能超過 45 秒、需跑排程任務或完整 Function 功能 |

---

## 2. 方案 A：前後端一起交給 Azure Static Web Apps（Managed Functions）

由單一 GitHub Actions workflow 同時建置前端 `dist/` 與後端 `backend/`，並託管於同一個 Azure Static Web App（Free 方案即可使用）。

### 2.1 GitHub Actions Workflow 設定

於 [.github/workflows/azure-static-web-apps-calm-tree-003fafc00.yml](../.github/workflows/azure-static-web-apps-calm-tree-003fafc00.yml) 的 `Build And Deploy` 步驟設定：

```yaml
- name: Build And Deploy
  id: builddeploy
  uses: Azure/static-web-apps-deploy@v1
  env:
    VITE_API_BASE_URL: ${{ vars.VITE_API_BASE_URL }}
    VITE_FIREBASE_API_KEY: ${{ vars.VITE_FIREBASE_API_KEY }}
    VITE_FIREBASE_AUTH_DOMAIN: ${{ vars.VITE_FIREBASE_AUTH_DOMAIN }}
    VITE_FIREBASE_PROJECT_ID: ${{ vars.VITE_FIREBASE_PROJECT_ID }}
    VITE_FIREBASE_STORAGE_BUCKET: ${{ vars.VITE_FIREBASE_STORAGE_BUCKET }}
    VITE_FIREBASE_MESSAGING_SENDER_ID: ${{ vars.VITE_FIREBASE_MESSAGING_SENDER_ID }}
    VITE_FIREBASE_APP_ID: ${{ vars.VITE_FIREBASE_APP_ID }}
    VITE_FIREBASE_MEASUREMENT_ID: ${{ vars.VITE_FIREBASE_MEASUREMENT_ID }}
  with:
    azure_static_web_apps_api_token: ${{ secrets.AZURE_STATIC_WEB_APPS_API_TOKEN_CALM_TREE_003FAFC00 }}
    repo_token: ${{ secrets.GITHUB_TOKEN }}
    action: "upload"
    app_location: "/"
    api_location: "backend"
    api_build_command: "npm run build"
    output_location: "dist"
```

### 2.2 前端建置變數（公開變數 → GitHub Repository Variables）

Vite 會在 `npm run build` 建置階段將 `VITE_*` 編入靜態檔，放進 Azure Portal Runtime 變數前端無法讀取，因此必須設在 **GitHub Repo → Settings → Secrets and variables → Actions → Variables**：

- `VITE_API_BASE_URL`：設為 `/api`
- `VITE_FIREBASE_API_KEY`
- `VITE_FIREBASE_AUTH_DOMAIN`
- `VITE_FIREBASE_PROJECT_ID`
- `VITE_FIREBASE_STORAGE_BUCKET`
- `VITE_FIREBASE_MESSAGING_SENDER_ID`
- `VITE_FIREBASE_APP_ID`
- `VITE_FIREBASE_MEASUREMENT_ID`

### 2.3 後端機密變數（私密金鑰 → Azure Portal）

切勿放進 `VITE_*` 或提交至 Git；請到 **Azure Portal → 你的 Static Web App → Settings → Environment variables** 填入：

- `FIREBASE_PROJECT_ID`（後端驗證 Firebase ID token 必填）
- `AZURE_OPENAI_API_KEY`
- `AZURE_OPENAI_BASE_URL`（須為 `https://<your-resource>.openai.azure.com/openai/v1/`）
- `AZURE_OPENAI_DEPLOYMENT`
- （部署 F3 語音、限流與 H1 個人歷程保存功能需補上 `AZURE_SPEECH_KEY`、`AZURE_SPEECH_REGION`、`SPEECH_RATE_LIMIT_STORAGE_CONNECTION_STRING`、`HISTORY_STORAGE_CONNECTION_STRING` 或 `AzureWebJobsStorage`；其中 `HISTORY_STORAGE_CONNECTION_STRING`／`AzureWebJobsStorage` 同時供 `ExplorationHistory`、`FavoriteJobs`、`InterviewHistory` 三張 Azure Table 與私有 Blob 容器 `interview-audio` 使用，並於 Azure Storage Account 的 **Lifecycle management** 設定 `interview-audio/` 前綴超過 30 天自動刪除）

### 2.4 方案 A 注意事項與檢查點

- **指定 Node Runtime**：需於 [public/staticwebapp.config.json](../public/staticwebapp.config.json) 設定 `platform.apiRuntime`（本分枝已設為 `"node:22"`，以符合 `firebase-admin@14.5.1` 的 Node >= 22 需求；部署時若 SWA 環境回報版本不支援，請依建置 log 調整或改採方案 B）。
- **嚴格 JSON 格式**：[backend/host.json](../backend/host.json) 不可包含 `//` 註解（本分枝已清理為純 JSON）。
- **逾時與功能限制**：Managed Functions 單次 HTTP 請求逾時約 45 秒，且僅支援 HTTP Trigger。

---

## 3. 方案 B：SWA 只放前端，後端獨立部署至 Azure Function App

若未來需要 F2 定時排程抓取職缺、擔心 AI 分析超過 45 秒，或需要指定 Node 24 等較高彈性，可將前後端拆開部署：

1. **SWA Workflow 只部署前端**：
   - 將 workflow 的 `api_location` 保持空白（`""`），並移除 `api_build_command`。
   - 保留 `env:` 區塊注入 `VITE_API_BASE_URL` 與 `VITE_FIREBASE_*`。
2. **建立獨立的 Azure Function App 部署 `backend/`**：
   - 可透過另一支 GitHub Actions workflow 或 VS Code Azure Functions 擴充套件部署 `backend/`。
3. **於 Azure Function App 完成環境與 CORS 設定**：
   - **Environment variables**：填入 `FIREBASE_PROJECT_ID`、`AZURE_OPENAI_*`（及後續 F3 所需金鑰）。
   - **CORS**：將 SWA 的公開網域（例如 `https://<your-app>.azurestaticapps.net`）加入允許清單。
4. **設定前端 `VITE_API_BASE_URL`**：
   - 於 GitHub Repository Variables 將 `VITE_API_BASE_URL` 指向 Function App 網址（例如 `https://<your-func-app>.azurewebsites.net/api`）。

---

## 4. 共用約定：`VITE_API_BASE_URL` 路徑格式

為避免各功能呼叫路徑重疊（例如組出 `/api/api/...`），全站統一約定：

- **`VITE_API_BASE_URL` 結尾包含 `/api`**
  - 本機開發：`http://localhost:7071/api`
  - 方案 A 線上環境：`/api`
  - 方案 B 線上環境：`https://<your-func-app>.azurewebsites.net/api`
- **前端呼叫 `apiRequest(path)` 時，路徑不帶 `/api/` 前綴**：
  - 健康檢查：`apiRequest('health')` → `/api/health`
  - F1 探索分析（[exploreApi.ts](../src/features/explore/services/exploreApi.ts)）：`apiRequest('explore/analyze', ...)` → `/api/explore/analyze`
  - F2 職缺媒合與 JD 健檢（[jobsApi.ts](../src/features/jobs/services/jobsApi.ts)）：`apiRequest('jobs/match', ...)`、`apiRequest('jobs/analyze-jd', ...)`
  - F3 模擬面試（[interview.api.ts](../src/features/interview/interview.api.ts)）：`apiRequest('interview/types')`、`apiRequest('interview/questions/draw', ...)`、`apiRequest('interview/evaluate', ...)`
  - H1 個人歷程（[historyApi.ts](../src/features/history/services/historyApi.ts)、[interviewHistory.api.ts](../src/features/interview/interviewHistory.api.ts)）：`apiRequest('history/explorations', ...)`、`apiRequest('history/favorites', ...)`、`apiRequest('interview/history', ...)`

---

## 5. 目前專案就緒狀態（採用方案 A 預設）

- [X] Workflow 已設定 `api_location: "backend"`、`api_build_command: "npm run build"` 與 `VITE_*` 建置變數注入。
- [X] `public/staticwebapp.config.json` 已加入 `"platform": { "apiRuntime": "node:22" }`。
- [X] `backend/host.json` 已移除註解並驗證為合法 JSON。
- [X] F1、F2、F3 與 H1 全部前端 API 呼叫已統一 `VITE_API_BASE_URL` 路徑慣例。
- [X] 於 GitHub Repository Variables 填入正式 `VITE_API_BASE_URL`（方案 A 填 `/api`）與 `VITE_FIREBASE_*`。
- [X] 於 Azure Portal Static Web App 的 Environment variables 填入 `FIREBASE_PROJECT_ID`、`AZURE_OPENAI_*`、`AZURE_SPEECH_*` 與 `HISTORY_STORAGE_CONNECTION_STRING`／`AzureWebJobsStorage`。
- [X] 於 Firebase Console → Authentication → Settings → Authorized domains 加入 SWA 正式公開網域。
