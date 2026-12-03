import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { InterviewBankError } from './interview-bank.js'
import { evaluateConfirmedInterview, InterviewEvaluationError, parseEvaluationRequest } from './evaluation.js'
import { checkEvaluationRateLimit, EvaluationRateLimitError } from './evaluation-rate-limit.js'

function json(status: number, jsonBody: unknown, retryAfter?: number): HttpResponseInit {
  return { status, jsonBody, headers: { 'Cache-Control': 'no-store', ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}) } }
}
function failure(status: number, code: string, message: string, retryable = false, retryAfter?: number) {
  return json(status, { code, message, retryable }, retryAfter)
}

function guestRateLimitKey(request: HttpRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const clientIp = forwarded || request.headers.get('x-client-ip')?.trim() || 'anonymous'
  return `guest:${clientIp}`
}

async function authenticate(request: HttpRequest): Promise<string | null> {
  const header = (request.headers.get('authorization') ?? '').trim()
  // 未帶 Authorization 時允許免登入訪客取得 AI 回饋，改以來源 IP 納入限流。
  if (!header) return guestRateLimitKey(request)
  const match = /^Bearer ([^\s]+)$/i.exec(header)
  if (!match || match[1].length > 8192) return null
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Firebase verification unavailable')
  const firebase = getApps().find(item => item.name === 'interview-evaluation') ?? initializeApp({ projectId }, 'interview-evaluation')
  try { return (await getAuth(firebase).verifyIdToken(match[1])).uid }
  catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (['auth/argument-error', 'auth/invalid-id-token', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled'].includes(code)) return null
    throw new Error('Firebase verification unavailable')
  }
}

export async function evaluateInterviewHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const uid = await authenticate(request)
    if (!uid) return failure(401, 'AUTH_REQUIRED', '請先登入，再取得 AI 面試回饋。')
    if (request.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
      return failure(415, 'INTERVIEW_UNSUPPORTED_MEDIA_TYPE', '請使用 JSON 提交確認稿。')
    }
    if (Number(request.headers.get('content-length')) > 65_536) return failure(413, 'INTERVIEW_ANSWER_TOO_LONG', '確認稿過長，請縮短後重試。')
    const text = await request.text()
    if (Buffer.byteLength(text, 'utf8') > 65_536) return failure(413, 'INTERVIEW_ANSWER_TOO_LONG', '確認稿過長，請縮短後重試。')
    let value: unknown
    try { value = JSON.parse(text) }
    catch { return failure(400, 'INTERVIEW_INVALID_JSON', '請提供有效的 JSON 確認稿。') }
    const input = parseEvaluationRequest(value)
    await checkEvaluationRateLimit(uid)
    return json(200, { feedback: await evaluateConfirmedInterview(input) })
  } catch (error) {
    if (error instanceof InterviewEvaluationError) return failure(error.status, error.code, error.message, error.retryable)
    if (error instanceof EvaluationRateLimitError) return failure(429, 'INTERVIEW_RATE_LIMITED', 'AI 分析次數已達目前上限，請稍後再試。', true, error.retryAfter)
    if (error instanceof InterviewBankError) return failure(503, error.code, '面試題庫暫時無法提供評估，請稍後再試。', true)
    // 不記錄確認稿、憑證、連線字串或原始 SDK 錯誤。
    context.error('Interview evaluation authentication or rate-limit storage unavailable')
    return failure(503, 'INTERVIEW_EVALUATION_UNAVAILABLE', '面試評估授權或限流儲存體暫時無法使用，請稍後再試。', true)
  }
}

app.http('evaluateInterview', { methods: ['POST'], authLevel: 'anonymous', route: 'interview/evaluate', handler: evaluateInterviewHandler })
