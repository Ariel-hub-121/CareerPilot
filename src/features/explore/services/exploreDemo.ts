import type { Answer, ExploreAnalysisResult } from '../types'

/**
 * 示範模式（analysis_mode = 'prewritten_demo'）的分析結果。
 *
 * 這不是 AI 分析，所以有三條規則：
 * 1. 只重新排列使用者自己寫的內容，不補任何使用者沒說過的成就或特質。
 * 2. 使用者沒回答的欄位留空（空字串或空陣列），畫面會顯示「尚未填寫」。
 * 3. 回傳 analysisMode: 'prewritten_demo'，畫面據此標示「示範內容」。
 */

const ROLE_MAP: Record<string, string[]> = {
  '這個視覺排版好醜': ['UI/UX 設計實習生', '前端介面開發實習生', '數位行銷視覺企劃'],
  '這個操作流程好卡、不直覺': [
    '產品企劃 (PM) 實習生',
    '商業分析實習生',
    'UX 研究實習生',
  ],
  '它背後的系統或資料怎麼跑這麼慢': [
    '後端工程實習生',
    '數據分析實習生',
    '資訊系統開發實習生',
  ],
}

const SKILL_KEYWORDS = [
  'Python',
  'React',
  'Excel',
  'Figma',
  'SQL',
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

function compact(items: Array<string | null>): string[] {
  return items.filter((item): item is string => item !== null)
}

export async function generateDemoAnalysis(
  answers: Record<string, Answer>,
): Promise<ExploreAnalysisResult> {
  // 短暫停頓只是避免畫面一閃而過，不假裝在運算
  await new Promise((resolve) => setTimeout(resolve, 500))

  const choice = (id: string) => answers[id]?.choice ?? ''
  const text = (id: string) => answers[id]?.text ?? ''

  const skillText = ['skills-1', 'skills-2', 'skills-3']
    .map(text)
    .join(' ')
    .toLowerCase()
  const hardSkills = SKILL_KEYWORDS.filter((keyword) =>
    skillText.includes(keyword.toLowerCase()),
  )

  const dealBreaker = text('values-3').trim()

  return {
    analysisMode: 'prewritten_demo',
    headline: '示範整理：以下只重新排列你剛才填寫的內容',
    recommendedRoles: ROLE_MAP[choice('passion-4')] ?? [],
    hardSkills,
    softSkills: compact([
      labeled('開會沒方向時的做法', choice('teamwork-1')),
      labeled('別人常稱讚的優點', excerpt(text('teamwork-4'), 30)),
    ]),
    resumeBullets: compact([
      labeled('常被依賴的任務', excerpt(text('skills-1'), 60)),
      labeled('遇到突發狀況的做法', excerpt(text('resilience-1'), 60)),
      labeled('希望履歷上出現的成果', excerpt(text('values-4'), 60)),
    ]),
    preferences: {
      primaryGoal: choice('values-1'),
      workStyle: [choice('values-2'), choice('teamwork-3')]
        .filter(Boolean)
        .join('；'),
      dealBreakers: dealBreaker ? [dealBreaker] : [],
    },
  }
}