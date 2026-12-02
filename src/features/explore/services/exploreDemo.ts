import type { Answer, ExploreAnalysisResult } from '../types'

/**
 * 示範模式（analysis_mode = 'prewritten_demo'）的分析結果。
 *
 * 這不是 AI 分析，所以有三條規則：
 * 1. 只重新排列使用者自己選取與填寫的內容，不補任何使用者沒說過的成就或特質。
 * 2. 使用者沒回答的欄位留空（空字串或空陣列），畫面會顯示「尚未填寫」。
 * 3. 回傳 analysisMode: 'prewritten_demo'，畫面據此標示「示範內容」。
 */

const PASSION_4_ROLE_MAP: Record<string, string[]> = {
  '它背後的資料庫或系統架構怎麼寫得這麼慢': [
    '後端工程實習生',
    '資訊系統開發實習生',
    '數據分析實習生',
  ],
  '這個操作流程好卡、功能邏輯完全不直覺': [
    '產品企劃 (PM) 實習生',
    '商業分析實習生',
    'UX 研究實習生',
  ],
  '這個視覺排版與字體配色好醜、很難閱讀': [
    'UI/UX 設計實習生',
    '前端介面開發實習生',
    '數位行銷視覺企劃',
  ],
  '這種網站的個資傳輸或登入驗證安不安全': [
    '資訊安全實習生',
    '系統維運 / DevOps 實習生',
    '後端工程實習生',
  ],
}

const PASSION_1_ROLE_MAP: Record<string, string[]> = {
  '寫程式把功能串通、解決系統 Bug 的瞬間': [
    '後端工程實習生',
    '軟體與系統開發實習生',
  ],
  '從雜亂的數據或問卷裡挖出規律與趨勢': [
    '數據分析實習生',
    '商業分析實習生',
  ],
  '規劃產品架構、思考怎麼讓使用者覺得好用': [
    '產品企劃 (PM) 實習生',
    '專案管理實習生',
  ],
  '打磨簡報視覺、排版或設計互動介面': [
    'UI/UX 設計實習生',
    '前端介面開發實習生',
  ],
}

const SKILL_CHOICE_MAP: Record<string, string> = {
  '撰寫核心程式碼、API 串接或資料庫建置': '程式開發與 API／資料庫',
  '整理 Excel / Python 數據並產出分析圖表': 'Excel / Python 數據分析',
  '撰寫企劃書、統整專案進度並負責上台簡報': '企劃撰寫與專案簡報',
  '負責簡報視覺美化、原型（Prototype）或文案包裝': '視覺美化與原型設計',
  '寫程式或腳本自動清洗、過濾並結構化存檔': '自動化資料清理與腳本',
  '用 Excel 樞紐分析或統計圖表找出異常與重點': '樞紐分析與統計圖表',
  '用 Notion / 心智圖整理成有條理的重點摘要給大家看': 'Notion 與結構化文件整理',
  '先釐清這份資料要給誰看，再決定呈現的版面與故事線': '受眾導向的資料敘事',
}

const SKILL_KEYWORDS = [
  'Python',
  'TypeScript',
  'JavaScript',
  'Java',
  'React',
  'SQL',
  'Excel',
  'Figma',
  'Notion',
  'Canva',
  'Git',
  'Docker',
  'API',
  '資安',
  '簡報',
  '企劃',
  '程式',
  '數據',
]

/** 取第一句話；太長就截斷並加上刪節號，避免在句子中間硬切 */
function excerpt(text: string | undefined, maxLength: number): string {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return ''
  const firstSentence = trimmed.split(/[。！？!?\n]/)[0].trim() || trimmed
  return firstSentence.length > maxLength
    ? `${firstSentence.slice(0, maxLength)}…`
    : firstSentence
}

function labeled(label: string, value: string): string | null {
  return value ? `${label}：${value}` : null
}

function combineAnswer(
  choice: string,
  text: string,
  maxTextLength: number,
): string {
  const shortText = excerpt(text, maxTextLength)
  if (choice && shortText) return `${choice}（補充：${shortText}）`
  return choice || shortText
}

function compact(items: Array<string | null>): string[] {
  return items.filter((item): item is string => item !== null)
}

function unique(items: string[]): string[] {
  return [...new Set(items.filter(Boolean))]
}

export async function generateDemoAnalysis(
  answers: Record<string, Answer>,
): Promise<ExploreAnalysisResult> {
  // 短暫停頓只是避免畫面一閃而過，不假裝在運算
  await new Promise((resolve) => setTimeout(resolve, 500))

  const choice = (id: string) => (answers[id]?.choice ?? '').trim()
  const text = (id: string) => (answers[id]?.text ?? '').trim()

  const recommendedRoles = unique([
    ...(PASSION_1_ROLE_MAP[choice('passion-1')] ?? []),
    ...(PASSION_4_ROLE_MAP[choice('passion-4')] ?? []),
  ]).slice(0, 3)

  const choiceSkills = compact([
    SKILL_CHOICE_MAP[choice('skills-1')] ?? null,
    SKILL_CHOICE_MAP[choice('skills-2')] ?? null,
  ])
  const allText = Object.values(answers)
    .map((ans) => ans.text)
    .join(' ')
    .toLowerCase()
  const textSkills = SKILL_KEYWORDS.filter((keyword) =>
    allText.includes(keyword.toLowerCase()),
  )
  const hardSkills = unique([...textSkills, ...choiceSkills]).slice(0, 6)

  const softSkills = compact([
    labeled('突發狀況處理', choice('resilience-1')),
    labeled('開會沒方向時的做法', choice('teamwork-1')),
    labeled('隊友稱讚的優點', combineAnswer(choice('teamwork-4'), text('teamwork-4'), 30)),
    labeled('偏好合作節奏', choice('teamwork-3')),
  ]).slice(0, 4)

  const resumeBullets = compact([
    labeled('團隊依賴的任務', combineAnswer(choice('skills-1'), text('skills-1'), 60)),
    labeled('遇到突發狀況的做法', combineAnswer(choice('resilience-1'), text('resilience-1'), 60)),
    labeled('希望履歷上出現的成果', combineAnswer(choice('values-4'), text('values-4'), 60)),
  ])

  const dealBreakers = unique([choice('values-3'), excerpt(text('values-3'), 60)])

  return {
    analysisMode: 'prewritten_demo',
    headline: '示範整理：以下只重新排列你剛才選取與填寫的內容',
    recommendedRoles,
    hardSkills,
    softSkills,
    resumeBullets,
    preferences: {
      primaryGoal: choice('values-1'),
      workStyle: [choice('values-2'), choice('teamwork-3')]
        .filter(Boolean)
        .join('；'),
      dealBreakers,
    },
  }
}
