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
    type: 'text',
    core: true,
    prompt:
      '回想過去一年，有沒有哪一次做報告、寫程式或辦活動時，讓你投入到「完全忘記時間、甚至覺得很好玩」？當時你在負責哪一個環節？',
    suggestions: [
      '寫程式除錯與串接功能',
      '設計簡報與視覺排版',
      '統整團隊企劃與流程',
      '分析數據找出規律',
    ],
    purpose: '找出內在動機與心流來源',
  },
  {
    id: 'passion-2',
    dimensionId: 'passion',
    type: 'text',
    core: false,
    prompt:
      '如果今天有一筆無上限的經費，讓你全權主導一個校園或生活改善專案，你最想解決什麼問題？為什麼？',
    suggestions: [
      '改善校園選課或行政效率',
      '解決學生租屋或通勤痛點',
      '打造永續環保或資源共享平台',
    ],
    purpose: '找出關心的問題與價值取向',
  },
  {
    id: 'passion-3',
    dimensionId: 'passion',
    type: 'text',
    core: false,
    prompt:
      '在修過的課或平時滑手機看的內容中，哪一個領域最常讓你主動想點進去多看兩眼？',
    suggestions: ['數據趨勢', '視覺設計', '商業個案', 'AI 新技術', '資安攻防'],
    purpose: '找出主動關注的領域偏好',
  },
  {
    id: 'passion-4',
    dimensionId: 'passion',
    type: 'choice',
    core: true,
    prompt: '當你逛一個不好用的網站或 App 時，你腦中第一個浮現的念頭通常是？',
    options: [
      '這個視覺排版好醜',
      '這個操作流程好卡、不直覺',
      '它背後的系統或資料怎麼跑這麼慢',
    ],
    purpose: '快速區分 UI/UX 設計、產品企劃（PM）與前後端工程傾向',
  },

  // ── 維度二：硬實力與工具 ───────────────────────────
  {
    id: 'skills-1',
    dimensionId: 'skills',
    type: 'text',
    core: true,
    prompt: '在小組合作或個人作業中，大家通常最依賴你處理哪一類型的任務？',
    suggestions: [
      '寫程式串接',
      '整理 Excel 數據',
      '做簡報視覺美化',
      '寫企劃文案',
      '上台報告',
    ],
    purpose: '找出團隊公認的核心強項',
  },
  {
    id: 'skills-2',
    dimensionId: 'skills',
    type: 'text',
    core: true,
    prompt:
      '有沒有哪一項技能、軟體或程式語言，是你「不是因為老師逼、而是自己為了完成某件事」去自學摸索出來的？當時你是怎麼學會的？',
    suggestions: [
      '為了專題自學 Python / 前端框架',
      '為了辦活動自學 Figma / Canva',
      '為了省時間自學自動化小工具',
    ],
    purpose: '找出自學能力與學習潛力',
  },
  {
    id: 'skills-3',
    dimensionId: 'skills',
    type: 'text',
    core: false,
    prompt: '面對一疊雜亂無章的資料，你通常會用什麼工具或方法把它們整理出頭緒？',
    suggestions: [
      '用 Excel / Sheets 做分類與樞紐分析',
      '用 Notion 建立結構化筆記',
      '寫程式自動清洗與過濾資料',
    ],
    purpose: '找出資料處理的工具與思考方式',
  },
  {
    id: 'skills-4',
    dimensionId: 'skills',
    type: 'text',
    core: false,
    prompt:
      '如果要你現在馬上教一個完全不懂的新手學會某件事，你最有自信能教好哪一項技能或知識？',
    suggestions: [
      '簡報架構與排版技巧',
      '某個程式工具的基礎操作',
      '活動籌備與分工控管',
    ],
    purpose: '找出最有自信、可說明給別人的專長',
  },

  // ── 維度三：逆境與問題解決 ─────────────────────────
  {
    id: 'resilience-1',
    dimensionId: 'resilience',
    type: 'text',
    core: true,
    prompt:
      '在過去的報告、社團或打工經驗中，有沒有遇過「計畫突然出包」的狀況？你當下做了什麼決定？',
    suggestions: [
      '活動前一天器材或場地出狀況',
      '組員臨時失聯由我接手收尾',
      '發表前程式突然報錯緊急排查',
    ],
    purpose: '擷取 STAR 行為亮點與臨場判斷、抗壓性',
  },
  {
    id: 'resilience-2',
    dimensionId: 'resilience',
    type: 'text',
    core: false,
    prompt:
      '講一個你曾經「把一件原本很麻煩、很重複的事情變簡單」的經驗，那帶來了什麼改變？',
    suggestions: [
      '用腳本或公式取代手動複製貼上',
      '建立共用模板加速團隊溝通',
      '優化表單或登記流程減少錯誤',
    ],
    purpose: '找出主動改善流程與自動化的傾向',
  },
  {
    id: 'resilience-3',
    dimensionId: 'resilience',
    type: 'text',
    core: false,
    prompt:
      '當你遇到一個完全沒碰過的新任務，甚至連關鍵字都不知道怎麼查時，你的第一步通常會怎麼做？',
    suggestions: [
      '先拆解需求並搜尋官方文件',
      '請 AI 協助釐清概念並測試小範例',
      '主動請教有經驗的學長姐或助教',
    ],
    purpose: '找出面對未知問題時的拆解與求助方式',
  },
  {
    id: 'resilience-4',
    dimensionId: 'resilience',
    type: 'text',
    core: false,
    prompt:
      '回想一次你被老師、主管或隊友退件、指出錯誤的經驗，你後來怎麼調整自己，並把那件事救回來的？',
    suggestions: [
      '先釐清對方真正想解決的核心痛點',
      '補充具體數據或案例說服對方',
      '調整架構後提前分階段確認方向',
    ],
    purpose: '找出面對回饋時的調整力與成長心態',
  },

  // ── 維度四：團隊角色與溝通 ─────────────────────────
  {
    id: 'teamwork-1',
    dimensionId: 'teamwork',
    type: 'choice',
    core: false,
    prompt:
      '在一個 5 人的分組專案裡，如果大家開會沉默不語、沒人決定方向，你通常會怎麼做？',
    options: ['跳出來統整意見', '私下找人討論', '先默默把手邊能做的部分做出來'],
    purpose: '找出團隊中的預設角色（領導、協調或執行）',
  },
  {
    id: 'teamwork-2',
    dimensionId: 'teamwork',
    type: 'text',
    core: false,
    prompt:
      '當你的想法跟組員或主管發生衝突時（例如你覺得 A 方案比較好，但對方堅持 B 方案），你習慣用什麼方式溝通或說服對方？',
    suggestions: [
      '做出小原型或找實際數據佐證',
      '先傾聽對方顧慮再提出折衷方案',
      '客觀列出兩方案的利弊與風險',
    ],
    purpose: '找出衝突處理與說服的溝通風格',
  },
  {
    id: 'teamwork-3',
    dimensionId: 'teamwork',
    type: 'choice',
    core: true,
    prompt: '你比較喜歡哪一種工作？',
    options: [
      '目標明確，照著清楚規範一步步執行並做到極致',
      '只有大方向，需要自己不斷試錯與發想創意',
    ],
    purpose: '對應大企業（制度型）與新創（探索型）職缺的適配度',
  },
  {
    id: 'teamwork-4',
    dimensionId: 'teamwork',
    type: 'text',
    core: false,
    prompt: '在跟別人合作時，別人最常稱讚你的優點是什麼？',
    suggestions: [
      '細心不漏接',
      '點子很多',
      '執行力超快',
      '很會安撫大家情緒',
      '很會抓重點統整',
    ],
    purpose: '取得他人視角的優點，可轉成履歷中的軟實力描述',
  },

  // ── 維度五：價值觀與理想實習 ───────────────────────
  {
    id: 'values-1',
    dimensionId: 'values',
    type: 'choice',
    core: true,
    prompt: '這份實習對你而言，現階段最想獲得的「首要收穫」是什麼？',
    options: [
      '累積作品集',
      '探索不同產業',
      '賺取穩定生活費',
      '爭取轉正機會',
      '認識業界人脈',
    ],
    purpose: '作為 F2 職缺篩選與排序的首要條件',
  },
  {
    id: 'values-2',
    dimensionId: 'values',
    type: 'choice',
    core: false,
    prompt: '你理想中的工作節奏與環境比較接近哪一種？',
    options: [
      '步調快且扁平的新創團隊',
      '制度完善、有 Mentor 手把手帶的大企業',
      '可以遠端彈性工作的模式',
    ],
    purpose: '作為 F2 篩選公司類型與工作型態的條件',
  },
  {
    id: 'values-3',
    dimensionId: 'values',
    type: 'text',
    core: true,
    prompt:
      '有沒有哪一類的工作內容是你「絕對不想碰」或一想到就覺得很消耗能量的？',
    suggestions: [
      '整天寫重複性報表',
      '需要一直打電話對外推銷',
      '完全不能跟人講話的純技術開發',
      '沒有學習成長的純行政打雜',
    ],
    purpose: '作為 F2 排除條件，避免推薦不適合的職缺',
  },
  {
    id: 'values-4',
    dimensionId: 'values',
    type: 'text',
    core: false,
    prompt:
      '如果半年後實習結束，你希望自己的履歷上能多出哪一句讓你自己覺得最驕傲的戰績描述？',
    suggestions: [
      '獨立完成一個從 0 到 1 上線的功能',
      '用數據分析幫團隊提升實際成效',
      '跨部門協作推出受使用者歡迎的專案',
    ],
    purpose: '找出理想成果，可轉成目標導向的履歷亮點',
  },
]

/** 核心必答題（8 題，每個維度至少一題） */
export const CORE_QUESTIONS: Question[] = QUESTIONS.filter((q) => q.core)

/** 非核心題，可作為「想多探索一些」的擴充題 */
export const EXTRA_QUESTIONS: Question[] = QUESTIONS.filter((q) => !q.core)