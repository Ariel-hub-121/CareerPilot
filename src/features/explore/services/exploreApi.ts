import { apiRequest } from '../../../services/api'
import { DIMENSIONS } from '../data/questions'
import type {
  Answer,
  ExploreAnalysisResult,
  Question,
  QuestionAnswerPayload,
} from '../types'

/**
 * 將題庫定義（含 purpose）與使用者作答合併，讓後端 Azure OpenAI 獲得完整上下文
 */
export function buildExplorePayload(
  questions: Question[],
  answers: Record<string, Answer>,
): QuestionAnswerPayload[] {
  return questions
    .filter((q) => Boolean(answers[q.id]))
    .map((q) => {
      const ans = answers[q.id]
      return {
        questionId: q.id,
        dimensionId: q.dimensionId,
        dimensionTitle: DIMENSIONS[q.dimensionId].title,
        prompt: q.prompt,
        purpose: q.purpose,
        choice: ans.choice,
        text: ans.text.trim(),
      }
    })
}

/**
 * 判斷是否為 apiRequest 在未設定 VITE_API_BASE_URL 時拋出的 NOT_CONFIGURED 錯誤
 */
function isNotConfiguredError(error: unknown): boolean {
  if (error === 'NOT_CONFIGURED') return true
  if (error instanceof Error && error.message === 'NOT_CONFIGURED') return true
  if (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'NOT_CONFIGURED'
  ) {
    return true
  }
  return false
}

/**
 * 依 README 規範驗證後端回傳的資料結構是否符合 ExploreAnalysisResult
 */
function isExploreAnalysisResult(data: unknown): data is ExploreAnalysisResult {
  if (typeof data !== 'object' || data === null) return false
  const record = data as Record<string, unknown>
  return (
    typeof record.headline === 'string' &&
    Array.isArray(record.recommendedRoles) &&
    Array.isArray(record.hardSkills) &&
    Array.isArray(record.softSkills) &&
    Array.isArray(record.resumeBullets) &&
    typeof record.preferences === 'object' &&
    record.preferences !== null
  )
}

/**
 * 呼叫共用 apiRequest 對接後端 Azure Functions / Azure OpenAI；
 * 若尚未設定 VITE_API_BASE_URL（拋出 NOT_CONFIGURED），則自動退回本地模擬報告。
 */
export async function analyzeExploreAnswers(
  questions: Question[],
  answers: Record<string, Answer>,
  token?: string,
): Promise<ExploreAnalysisResult> {
  const payload = buildExplorePayload(questions, answers)

  try {
    const data = await apiRequest<ExploreAnalysisResult>(
      '/api/explore/analyze',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payload }),
      },
      token,
    )

    if (!isExploreAnalysisResult(data)) {
      throw new Error('INVALID_EXPLORE_RESPONSE')
    }

    return data
  } catch (error) {
    if (isNotConfiguredError(error)) {
      return generateFallbackAnalysis(answers)
    }
    throw error
  }
}

/**
 * 本地端模擬推導（僅在 VITE_API_BASE_URL 尚未設定時作為開發與 Demo 保底）
 */
async function generateFallbackAnalysis(
  answers: Record<string, Answer>,
): Promise<ExploreAnalysisResult> {
  await new Promise((resolve) => setTimeout(resolve, 1400))

  const passionChoice = answers['passion-4']?.choice ?? ''
  const roleMap: Record<string, string[]> = {
    '這個視覺排版好醜': [
      'UI/UX 設計實習生',
      '前端介面開發實習生',
      '數位行銷視覺企劃',
    ],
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

  const recommendedRoles = roleMap[passionChoice] ?? [
    '軟體開發實習生',
    '產品專案 (PM) 實習生',
    '數據與系統分析實習生',
  ]

  const skillText = `${answers['skills-1']?.text ?? ''} ${answers['skills-2']?.text ?? ''}`
  const extractedSkills: string[] = []
  const skillKeywords = [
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
  skillKeywords.forEach((kw) => {
    if (skillText.toLowerCase().includes(kw.toLowerCase())) {
      extractedSkills.push(kw)
    }
  })

  const dealBreakerText = answers['values-3']?.text?.trim()

  return {
    headline: '具備問題拆解力與主動學習特質的跨領域實戰型人才',
    recommendedRoles,
    hardSkills:
      extractedSkills.length > 0
        ? extractedSkills
        : ['問題拆解與結構化整理', '跨工具自學應用', '專案協作執行'],
    softSkills: ['突發狀況應變力', '跨角色溝通協調', '目標導向執行力'],
    resumeBullets: [
      `【核心專長】擅長${answers['skills-1']?.text?.slice(0, 36) || '團隊核心任務執行與跨工具整合'}，能獨立完成指派模組。`,
      `【問題解決】面對突發狀況時，能冷靜評估並採取行動（${answers['resilience-1']?.text?.slice(0, 36) || '迅速調整方案確保專案如期推進'}）。`,
    ],
    preferences: {
      primaryGoal: answers['values-1']?.choice ?? '累積實務作品集',
      workStyle:
        answers['teamwork-3']?.choice ?? '目標明確並持續優化執行細節',
      dealBreakers: dealBreakerText ? [dealBreakerText] : ['純重複性無成長打雜'],
    },
  }
}