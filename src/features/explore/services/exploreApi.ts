import { DIMENSIONS } from '../data/questions'
import type {
  Answer,
  ExploreAnalysisResult,
  Question,
  QuestionAnswerPayload,
} from '../types'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''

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
 * 呼叫後端 API，由後端串接 Microsoft Azure OpenAI 進行分析並寫入資料庫
 */
export async function analyzeExploreAnswers(
  questions: Question[],
  answers: Record<string, Answer>,
): Promise<ExploreAnalysisResult> {
  const payload = buildExplorePayload(questions, answers)

  try {
    const response = await fetch(`${API_BASE_URL}/api/explore/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: payload }),
    })

    if (!response.ok) {
      throw new Error(`API error: ${response.status}`)
    }

    const data: ExploreAnalysisResult = await response.json()
    return data
  } catch {
    // 若後端尚未啟動，自動退回本地模擬推導（方便前端開發與比賽 Demo 保底）
    return generateFallbackAnalysis(answers)
  }
}

/**
 * 根據使用者實際填寫的選項與關鍵字，產生即時模擬分析結果
 */
async function generateFallbackAnalysis(
  answers: Record<string, Answer>,
): Promise<ExploreAnalysisResult> {
  await new Promise((resolve) => setTimeout(resolve, 1400))

  const passionChoice = answers['passion-4']?.choice ?? ''
  const roleMap: Record<string, string[]> = {
    '這個視覺排版好醜': ['UI/UX 設計實習生', '前端介面開發實習生', '數位行銷視覺企劃'],
    '這個操作流程好卡、不直覺': ['產品企劃 (PM) 實習生', '商業分析實習生', 'UX 研究實習生'],
    '它背後的系統或資料怎麼跑這麼慢': ['後端工程實習生', '數據分析實習生', '資訊系統開發實習生'],
  }

  const recommendedRoles = roleMap[passionChoice] ?? [
    '軟體開發實習生',
    '產品專案 (PM) 實習生',
    '數據與系統分析實習生',
  ]

  const skillText = `${answers['skills-1']?.text ?? ''} ${answers['skills-2']?.text ?? ''}`
  const extractedSkills: string[] = []
  const skillKeywords = ['Python', 'React', 'Excel', 'Figma', 'SQL', '簡報', '企劃', '程式', '數據']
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