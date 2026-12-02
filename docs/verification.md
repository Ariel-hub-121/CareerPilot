# 專案驗證紀錄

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
