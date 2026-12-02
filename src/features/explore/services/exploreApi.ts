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
 * 只有團隊在 src/config/app-config.ts 明確設為 'prewritten_demo' 時，才允許在 API 未設定時
 * 使用示範內容。改成 'live_ai' 之後，API 未設定會直接顯示錯誤，不會回傳假成功。
 */
function isDemoFallbackAllowed(): boolean {
  return appConfig.modes.analysis_mode === 'prewritten_demo'
}

function hasFirebaseWebConfig(): boolean {
  return [
    import.meta.env.VITE_FIREBASE_API_KEY,
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    import.meta.env.VITE_FIREBASE_PROJECT_ID,
    import.meta.env.VITE_FIREBASE_APP_ID,
  ].every((value) => typeof value === 'string' && value.trim().length > 0)
}

async function resolveIdToken(explicitToken?: string): Promise<string> {
  if (explicitToken?.trim()) return explicitToken.trim()

  if (!hasFirebaseWebConfig()) {
    throw new ApiError(
      {
        code: 'AUTH_REQUIRED',
        message: '登入服務尚未設定，請先完成 Firebase 設定並登入後再進行 AI 分析。',
        retryable: false,
      },
      401,
    )
  }

  const { auth, getIdToken } = await import('../../auth/auth')
  if (!auth.currentUser) {
    throw new ApiError(
      {
        code: 'AUTH_REQUIRED',
        message: '請先完成 Google 登入，再進行 AI 個人亮點分析。',
        retryable: false,
      },
      401,
    )
  }

  try {
    return await getIdToken()
  } catch {
    throw new ApiError(
      {
        code: 'AUTH_REQUIRED',
        message: '無法取得登入憑證，請重新登入後再試。',
        retryable: false,
      },
      401,
    )
  }
}

/**
 * 呼叫後端 Azure Functions（backend/）分析作答。
 * - API 未設定且為示範模式：回傳 analysisMode 為 'prewritten_demo' 的示範結果
 * - API 已設定：先取得 Firebase ID token，再以 Bearer Token 呼叫 POST explore/analyze
 * - 其他情況（未登入、連線失敗、後端錯誤、回傳格式不正確）：丟出 ApiError，由畫面顯示錯誤與重試
 */
export async function analyzeExploreAnswers(
  questions: Question[],
  answers: Record<string, Answer>,
  token?: string,
): Promise<ExploreAnalysisResult> {
  if (!appConfig.apiBaseUrl) {
    if (isDemoFallbackAllowed()) {
      return generateDemoAnalysis(answers)
    }
    throw new ApiError({
      code: 'NOT_CONFIGURED',
      message: 'API 尚未串接。',
      retryable: false,
    })
  }

  const idToken = await resolveIdToken(token)
  const payload = buildExplorePayload(questions, answers)

  // 配合團隊約定：VITE_API_BASE_URL 已包含 /api（例如 http://localhost:7071/api）
  const data = await apiRequest<unknown>(
    'explore/analyze',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: payload }),
    },
    idToken,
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
}
