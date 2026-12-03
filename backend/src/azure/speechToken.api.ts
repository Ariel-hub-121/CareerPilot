import { app, type HttpRequest, type HttpResponseInit, type InvocationContext } from '@azure/functions'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { issueSpeechToken, SpeechServiceError } from './speech.js'
import { checkSpeechRateLimit, SpeechRateLimitError } from './speechRateLimit.js'

function failure(status: number, code: string, message: string, retryable = false, retryAfter?: number): HttpResponseInit {
  return {
    status, jsonBody: { code, message, retryable },
    headers: { 'Cache-Control': 'no-store', ...(retryAfter ? { 'Retry-After': String(retryAfter) } : {}) },
  }
}

function guestRateLimitKey(request: HttpRequest): string {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const clientIp = forwarded || request.headers.get('x-client-ip')?.trim() || 'anonymous'
  return `guest:${clientIp}`
}

async function authenticate(request: HttpRequest): Promise<string | null> {
  const header = (request.headers.get('authorization') ?? '').trim()
  // 未帶 Authorization 時允許免登入訪客使用，改以來源 IP 做限流鍵（仍受個人與全站配額保護）。
  if (!header) return guestRateLimitKey(request)
  const match = /^Bearer ([^\s]+)$/i.exec(header)
  if (!match || match[1].length > 8192) return null
  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error('Firebase production token verification is not configured')
  const firebase = getApps().find(item => item.name === 'speech-token')
    ?? initializeApp({ projectId }, 'speech-token')
  try {
    const decoded = await getAuth(firebase).verifyIdToken(match[1])
    return decoded.uid
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error ? String(error.code) : ''
    if (['auth/argument-error', 'auth/invalid-id-token', 'auth/id-token-expired', 'auth/id-token-revoked', 'auth/user-disabled'].includes(code)) return null
    throw new Error('Firebase token verification unavailable')
  }
}

/** authLevel anonymous 是 Functions 設定；此處另外強制驗證 Firebase Bearer Token。 */
export async function speechTokenHandler(request: HttpRequest, context: InvocationContext): Promise<HttpResponseInit> {
  try {
    const uid = await authenticate(request)
    if (!uid) return failure(401, 'AUTH_REQUIRED', '請先登入，再使用語音辨識。')
    await checkSpeechRateLimit(uid)
    const token = await issueSpeechToken()
    return { status: 200, jsonBody: token, headers: { 'Cache-Control': 'no-store' } }
  } catch (error) {
    if (error instanceof SpeechRateLimitError) {
      return failure(429, 'SPEECH_RATE_LIMITED', '語音辨識授權請求過於頻繁，請稍後再試。', true, error.retryAfter)
    }
    if (error instanceof SpeechServiceError) return failure(503, error.code, error.message, error.code !== 'SPEECH_NOT_CONFIGURED')
    // 不記錄原始 SDK 錯誤，以免請求標頭或 Token 被帶入日誌。
    context.error('Speech token authentication or rate-limit storage unavailable')
    return failure(503, 'SPEECH_TOKEN_UNAVAILABLE', '語音授權暫時無法使用，請確認後端 Firebase 與限流儲存體設定。', true)
  }
}

app.http('speechToken', {
  methods: ['POST'], authLevel: 'anonymous', route: 'speech/token', handler: speechTokenHandler,
})
