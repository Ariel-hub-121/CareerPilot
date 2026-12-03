import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import {
  analyzeExploreItems,
  ExploreAnalysisError,
  parseExploreRequest,
} from './explore.js'

const MAX_BODY_BYTES = 65_536

const AUTH_REJECT_CODES = new Set([
  'auth/argument-error',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
])

function json(status: number, jsonBody: unknown): HttpResponseInit {
  return {
    status,
    jsonBody,
    headers: { 'Cache-Control': 'no-store' },
  }
}

function failure(
  status: number,
  code: string,
  message: string,
  retryable = false,
): HttpResponseInit {
  return json(status, { code, message, retryable })
}

export async function authenticateExploreRequest(
  request: HttpRequest,
): Promise<string | null> {
  const header = (request.headers.get('authorization') ?? '').trim()
  // 未帶 Authorization 時允許免登入訪客直接使用探索分析；有帶標頭時仍須通過驗證。
  if (!header) return 'guest'
  const match = /^Bearer ([^\s]+)$/i.exec(header)
  if (!match || match[1].length > 8192) return null

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Firebase verification unavailable')
  }

  const firebase =
    getApps().find(item => item.name === 'explore-analyze') ??
    initializeApp({ projectId }, 'explore-analyze')

  try {
    const decoded = await getAuth(firebase).verifyIdToken(match[1])
    return decoded.uid
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String(error.code)
        : ''
    if (AUTH_REJECT_CODES.has(code)) return null
    throw new Error('Firebase verification unavailable')
  }
}

export interface ExploreHandlerDeps {
  authenticate?: (request: HttpRequest) => Promise<string | null>
  analyze?: typeof analyzeExploreItems
}

/**
 * authLevel anonymous 是 Azure Functions 主機設定；
 * 此處強制驗證 Authorization: Bearer <Firebase ID token> 才允許呼叫 Azure OpenAI。
 */
export function createExploreAnalyzeHandler(deps: ExploreHandlerDeps = {}) {
  const authenticate = deps.authenticate ?? authenticateExploreRequest
  const analyze = deps.analyze ?? analyzeExploreItems

  return async function exploreAnalyzeHandler(
    request: HttpRequest,
    context: InvocationContext,
  ): Promise<HttpResponseInit> {
    try {
      const uid = await authenticate(request)
      if (!uid) {
        return failure(401, 'AUTH_REQUIRED', '請先登入，再進行 AI 個人亮點分析。')
      }

      const contentType = request.headers
        .get('content-type')
        ?.split(';')[0]
        .trim()
        .toLowerCase()
      if (contentType !== 'application/json') {
        return failure(
          415,
          'EXPLORE_UNSUPPORTED_MEDIA_TYPE',
          '請使用 JSON 格式提交探索問答資料。',
        )
      }

      const contentLength = Number(request.headers.get('content-length'))
      if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
        return failure(
          413,
          'EXPLORE_PAYLOAD_TOO_LARGE',
          '提交的作答內容過長，請精簡後再試。',
        )
      }

      const rawText = await request.text()
      if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
        return failure(
          413,
          'EXPLORE_PAYLOAD_TOO_LARGE',
          '提交的作答內容過長，請精簡後再試。',
        )
      }

      let body: unknown
      try {
        body = JSON.parse(rawText)
      } catch {
        return failure(
          400,
          'EXPLORE_INVALID_JSON',
          '請提供有效的 JSON 請求內容。',
        )
      }

      const input = parseExploreRequest(body)
      const result = await analyze(input)
      return json(200, result)
    } catch (error) {
      if (error instanceof ExploreAnalysisError) {
        return failure(error.status, error.code, error.message, error.retryable)
      }
      // 不記錄使用者作答、Authorization 標頭、金鑰或原始 SDK 錯誤。
      context.error('Explore analysis authentication or service unavailable')
      return failure(
        503,
        'EXPLORE_AUTH_UNAVAILABLE',
        '探索分析授權驗證暫時無法使用，請確認後端 Firebase 設定後再試。',
        true,
      )
    }
  }
}

export const exploreAnalyzeHandler = createExploreAnalyzeHandler()

app.http('exploreAnalyze', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'explore/analyze',
  handler: exploreAnalyzeHandler,
})
