import { appConfig } from '../../../config/app-config'
import { ApiError, apiRequest } from '../../../services/api'
import { DIMENSIONS } from '../data/questions'
import type {
  Answer,
  ExploreAnalysisResult,
  Question,
  QuestionAnswerPayload,
} from '../types'
import { generateDemoAnalysis } from './exploreDemo'
import { parseAnalysisPayload } from './exploreSchema'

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
 * 只有團隊在 src/config/app.ts 明確設為 'prewritten_demo' 時，才允許在 API 未設定時
 * 使用示範內容。改成 'live_ai' 之後，API 未設定會直接顯示錯誤，不會回傳假成功。
 */
function isDemoFallbackAllowed(): boolean {
  return appConfig.modes.analysis_mode === 'prewritten_demo'
}

/**
 * 呼叫後端 Azure Functions / Azure OpenAI 分析作答。
 * - 成功：回傳 analysisMode 為 'live_ai' 的結果
 * - API 未設定且為示範模式：回傳 analysisMode 為 'prewritten_demo' 的示範結果
 * - 其他情況（連線失敗、後端錯誤、回傳格式不正確）：丟出 ApiError，由畫面顯示錯誤與重試
 */
export async function analyzeExploreAnswers(
  questions: Question[],
  answers: Record<string, Answer>,
  token?: string,
): Promise<ExploreAnalysisResult> {
  const payload = buildExplorePayload(questions, answers)

  try {
    // 注意：路徑會接在 VITE_API_BASE_URL 後面。基底網址不要再包含 /api，否則會變成 /api/api/...
    const data = await apiRequest<unknown>(
      '/api/explore/analyze',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ items: payload }),
      },
      token,
    )

    const parsed = parseAnalysisPayload(data)
    if (!parsed) {
      throw new ApiError({
        code: 'INVALID_EXPLORE_RESPONSE',
        message: 'AI 回傳的內容格式不正確，請重試一次。',
        retryable: true,
      })
    }
    return { ...parsed, analysisMode: 'live_ai' }
  } catch (error) {
    if (
      error instanceof ApiError &&
      error.code === 'NOT_CONFIGURED' &&
      isDemoFallbackAllowed()
    ) {
      return generateDemoAnalysis(answers)
    }
    throw error
  }
}