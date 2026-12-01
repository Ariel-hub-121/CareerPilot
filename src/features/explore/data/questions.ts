import type { Dimension, DimensionId, Question } from '../types'

export const DIMENSIONS: Record<DimensionId, Dimension> = {
  passion: {
    id: 'passion',
    title: '心流與熱情',
    description: '你的內在動機與領域偏好',
  },
  skills: {
    id: 'skills',
    title: '硬實力與工具',
    description: '你的可遷移技能與學習潛力',
  },
  resilience: {
    id: 'resilience',
    title: '逆境與問題解決',
    description: '你的行為亮點與抗壓性',
  },
  teamwork: {
    id: 'teamwork',
    title: '團隊角色與溝通',
    description: '你的合作風格與團隊適配度',
  },
  values: {
    id: 'values',
    title: '價值觀與理想實習',
    description: '你想要的實習樣貌',
  },
}

export const QUESTIONS: Question[] = [
  // ── 維度一：心流與熱情 ─────────────────────────────
  {
    id: 'passion-1',
    dimensionId: 'passion',
    type: 'choice',
    core: true,
    prompt: '回想過去做專題或課堂報告時，哪一個環節最容易讓你投入到「忘記時間」？',
    options: [
      '寫程式把功能串通、解決系統 Bug 的瞬間',
      '從雜亂的數據或問卷裡挖出規律與趨勢',
      '規劃產品架構、思考怎麼讓使用者覺得好用',
      '打磨簡報視覺、排版或設計互動介面',
    ],
    placeholder: '可補充具體做過的專題或課程名稱（選填）',
    purpose: '從心流體驗判斷核心職能偏好（工程、數據、PM 或設計）',
  },
  {
    id: 'passion-2',
    dimensionId: 'passion',
    type: 'choice',
    core: false,
    prompt: '如果今天有一筆無上限的經費讓你主導一個校園改善專案，你最想做哪一類？',
    options: [
      '打造全校通用的自動化系統或排課查詢引擎',
      '建立校園人流、用電或選課機率的數據預測儀表板',
      '重新設計難用的校務系統介面與操作體驗',
      '強化校園網路安全防護與個資防詐騙機制',
    ],
    purpose: '探索感興趣的技術與應用領域',
  },
  {
    id: 'passion-3',
    dimensionId: 'passion',
    type: 'choice',
    core: false,
    prompt: '平時滑手機或逛技術社群時，哪一種標題最容易吸引你點進去多看兩眼？',
    options: [
      '最新 AI 模型應用、前後端開發架構或自動化腳本',
      '商業個案拆解、產品成長策略或市場趨勢分析',
      '資安攻防實錄、系統漏洞分析或雲端架構',
      '好用的數位工具評比、設計靈感或效率工作流',
    ],
    purpose: '找出主動關注的產業與知識領域',
  },
  {
    id: 'passion-4',
    dimensionId: 'passion',
    type: 'choice',
    core: true,
    prompt: '當你逛一個不好用的網站或 App 時，你腦中第一個浮現的念頭通常是？',
    options: [
      '它背後的資料庫或系統架構怎麼寫得這麼慢',
      '這個操作流程好卡、功能邏輯完全不直覺',
      '這個視覺排版與字體配色好醜、很難閱讀',
      '這種網站的個資傳輸或登入驗證安不安全',
    ],
    purpose: '快速區分後端系統、產品企劃（PM）、UI/UX 與資安敏感度',
  },

  // ── 維度二：硬實力與工具 ───────────────────────────
  {
    id: 'skills-1',
    dimensionId: 'skills',
    type: 'choice',
    core: true,
    prompt: '在小組合作或個人作業中，大家通常最依賴你處理哪一類型的任務？',
    options: [
      '撰寫核心程式碼、API 串接或資料庫建置',
      '整理 Excel / Python 數據並產出分析圖表',
      '撰寫企劃書、統整專案進度並負責上台簡報',
      '負責簡報視覺美化、原型（Prototype）或文案包裝',
    ],
    placeholder: '可補充你最常使用的語言或工具，例如 Python, SQL, Figma（選填）',
    purpose: '找出團隊公認的核心硬實力定位',
  },
  {
    id: 'skills-2',
    dimensionId: 'skills',
    type: 'choice',
    core: true,
    prompt: '面對一疊雜亂無章的資料（如問卷結果、活動預算或系統 Log），你習慣怎麼處理？',
    options: [
      '寫程式或腳本自動清洗、過濾並結構化存檔',
      '用 Excel 樞紐分析或統計圖表找出異常與重點',
      '用 Notion / 心智圖整理成有條理的重點摘要給大家看',
      '先釐清這份資料要給誰看，再決定呈現的版面與故事線',
    ],
    purpose: '評估資料處理思維與工具應用傾向',
  },
  {
    id: 'skills-3',
    dimensionId: 'skills',
    type: 'choice',
    core: false,
    prompt: '過去你為了完成某件事而「主動自學」新工具時，通常屬於哪一種？',
    options: [
      '為了做出功能，自學新的程式框架、資料庫或雲端服務',
      '為了分析問題，自學數據視覺化工具或自動化爬蟲',
      '為了做好呈現，自學 Figma、Canva 或影音剪輯軟體',
      '為了管好專案，自學團隊協作看板或文件管理系統',
    ],
    placeholder: '可寫下你自學過的工具名稱（選填）',
    purpose: '驗證自學動機與可遷移技能',
  },
  {
    id: 'skills-4',
    dimensionId: 'skills',
    type: 'choice',
    core: false,
    prompt: '如果要你現在馬上教一個新手學會某件事，你最有自信能教好哪一項？',
    options: [
      '如何從零寫出一個能運作的小程式或除錯技巧',
      '如何用表格或數據工具快速整理複雜資訊',
      '如何把雜亂的想法拆解成有邏輯的簡報與企劃',
      '如何規劃活動流程、掌控時間與跨組協調',
    ],
    purpose: '確認最具把握的核心能力',
  },

  // ── 維度三：逆境與問題解決 ─────────────────────────
  {
    id: 'resilience-1',
    dimensionId: 'resilience',
    type: 'choice',
    core: true,
    prompt: '報告或活動前一天「計畫突然出包」（例如程式報錯、器材壞掉或組員消失），你的第一反應是？',
    options: [
      '立刻隔離問題根源，動手寫替代方案或緊急修復',
      '快速盤點現有資源與風險，重新調整分工與優先順序',
      '先安撫團隊情緒並對外溝通，爭取緩衝時間',
      '調出備用方案或歷史紀錄，按標準流程逐一排查',
    ],
    placeholder: '若有實際救火經驗，歡迎簡短補充（選填）',
    purpose: '擷取危機處理風格與抗壓行為亮點',
  },
  {
    id: 'resilience-2',
    dimensionId: 'resilience',
    type: 'choice',
    core: false,
    prompt: '當你發現團隊裡有一件「非常重複又浪費時間」的雜事時，你通常會怎麼做？',
    options: [
      '寫一段小程式、巨集或自動化腳本讓電腦代勞',
      '設計一套標準化表格或檢核清單（Checklist）減少出錯',
      '重新檢視整個流程，砍掉不必要的步驟並與大家溝通',
      '先按部就班把眼前的事做完，等有空再思考優化',
    ],
    purpose: '評估流程改善與自動化思維',
  },
  {
    id: 'resilience-3',
    dimensionId: 'resilience',
    type: 'choice',
    core: false,
    prompt: '遇到一個完全沒碰過的新任務，甚至連關鍵字都不知道怎麼查時，你的第一步是？',
    options: [
      '翻閱官方技術文件，自己搭一個最小測試環境（MVP）試跑',
      '先用 AI 工具釐清領域地圖與專有名詞，再逐一驗證',
      '找類似的成功案例或競品來拆解它們的做法',
      '主動向有經驗的學長姐、助教或老師請教切入方向',
    ],
    purpose: '評估面對未知領域的學習與拆解策略',
  },
  {
    id: 'resilience-4',
    dimensionId: 'resilience',
    type: 'choice',
    core: false,
    prompt: '當你的提案或作品被老師、主管退件並指出缺點時，你通常會怎麼調整？',
    options: [
      '追問具體的驗收標準與數據指標，針對弱點精準修改',
      '重新站在使用者或評審的角度思考，調整整體架構',
      '收集更多客觀證據與測試結果，證明修正後的有效性',
      '先整理情緒並列出修改清單，分階段與對方確認進度',
    ],
    purpose: '評估接受回饋後的迭代能力',
  },

  // ── 維度四：團隊角色與溝通 ─────────────────────────
  {
    id: 'teamwork-1',
    dimensionId: 'teamwork',
    type: 'choice',
    core: false,
    prompt: '在一個 5 人的分組專案裡，如果大家開會沉默不語、沒人決定方向，你通常會怎麼做？',
    options: [
      '跳出來提出 2～3 個具體選項，引導大家投票決策',
      '把大目標拆解成小任務，主動認領最難的技術或分析部分',
      '私下先跟幾位組員交換想法，凝聚共識後再帶回會議',
      '先把現有資料整理成文件，讓大家有具體內容可以討論',
    ],
    purpose: '識別團隊中的自然定位（決策引導、核心執行、協調或資訊整合）',
  },
  {
    id: 'teamwork-2',
    dimensionId: 'teamwork',
    type: 'choice',
    core: false,
    prompt: '當你的想法跟組員或主管發生衝突時（你覺得 A 方案較好，對方堅持 B 方案），你習慣怎麼溝通？',
    options: [
      '做出一個小原型（Demo）或跑出實際數據來說服對方',
      '客觀列出 A 與 B 方案的成本、風險與效益對照表',
      '先傾聽對方堅持 B 的顧慮，再提出結合兩者優點的折衷方案',
      '尊重對方決定並全力執行，但會提前準備好風險備案',
    ],
    purpose: '判斷職場溝通與說服風格',
  },
  {
    id: 'teamwork-3',
    dimensionId: 'teamwork',
    type: 'choice',
    core: true,
    prompt: '你比較喜歡哪一種工作方式？',
    options: [
      '目標明確，照著清楚的技術規範或 SOP 一步步做到極致',
      '只有大方向，需要自己不斷試錯、探索並發想新點子',
      '需要頻繁與不同背景的人溝通協調、推動專案往前走',
      '能獨立專注深入研究某個專業問題，減少無效會議',
    ],
    purpose: '對應企業制度型、新創探索型、跨部門溝通型或研究開發型職缺',
  },
  {
    id: 'teamwork-4',
    dimensionId: 'teamwork',
    type: 'choice',
    core: false,
    prompt: '在跟別人合作時，隊友最常稱讚你的優點是什麼？',
    options: [
      '技術或執行力很強，交給你的部分完全不用擔心',
      '邏輯清晰、很會抓重點並把複雜事情講明白',
      '細心謹慎，總能發現別人漏掉的細節與潛在錯誤',
      '點子很多且配合度高，能帶動團隊氣氛與創意',
    ],
    purpose: '萃取他人視角的軟實力關鍵字',
  },

  // ── 維度五：價值觀與理想實習 ───────────────────────
  {
    id: 'values-1',
    dimensionId: 'values',
    type: 'choice',
    core: true,
    prompt: '這份實習對你而言，現階段最想獲得的「首要收穫」是什麼？',
    options: [
      '累積紮實的技術或專案作品集，為未來求職加分',
      '探索不同產業與職務角色，確認自己真正的職涯方向',
      '爭取畢業後直接轉正的機會，進入具規模的企業',
      '賺取穩定生活費，同時累積實務職場經驗',
    ],
    purpose: '作為 F2 職缺篩選與排序的首要條件',
  },
  {
    id: 'values-2',
    dimensionId: 'values',
    type: 'choice',
    core: false,
    prompt: '你理想中的實習團隊與工作環境比較接近哪一種？',
    options: [
      '制度完善、有資深 Mentor 手把手帶的大型企業或金融機構',
      '步調快、扁平化、能直接參與核心產品開發的新創團隊',
      '重視數據與技術研發、工程文化濃厚的軟體科技公司',
      '支援遠端或混合辦公、時間安排較具彈性的團隊',
    ],
    purpose: '作為 F2 篩選公司規模與工作型態的條件',
  },
  {
    id: 'values-3',
    dimensionId: 'values',
    type: 'choice',
    core: true,
    prompt: '以下哪一類的工作內容，是你「最不想碰」或一想到就覺得很消耗能量的？',
    options: [
      '完全沒有技術或專業成長的純行政影印、整理雜物打雜',
      '整天埋頭寫程式或看數據、完全不能與人溝通的工作',
      '需要大量陌生電話推銷或頻繁應酬的業務開發',
      '每天重複一成不變的制式報表填寫與資料複製貼上',
    ],
    placeholder: '若有其他地雷條件也可補充（選填）',
    purpose: '作為 F2 排除條件，過濾不適合的職缺',
  },
  {
    id: 'values-4',
    dimensionId: 'values',
    type: 'choice',
    core: false,
    prompt: '如果半年後實習結束，你希望履歷上能多出哪一種讓你最驕傲的戰績？',
    options: [
      '獨立開發並上線一個真實用戶在使用的系統或功能模組',
      '透過數據分析或自動化工具，幫團隊大幅提升作業效率',
      '主導跨部門專案協調，成功推出受市場歡迎的產品或活動',
      '建立一套完整的測試、資安或設計規範並被團隊正式採用',
    ],
    purpose: '校準職涯目標導向與履歷亮點方向',
  },
]

/** 核心必答題（8 題，每個維度至少一題） */
export const CORE_QUESTIONS: Question[] = QUESTIONS.filter((q) => q.core)

/** 非核心題，可作為「想多探索一些」的擴充題 */
export const EXTRA_QUESTIONS: Question[] = QUESTIONS.filter((q) => !q.core)