import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import {
  analyzeCustomJdWithAi,
  JobsAnalysisError,
  matchJobsWithAi,
  parseCustomJdRequest,
  parseJobMatchRequest,
} from './jobs.js'

const MAX_BODY_BYTES = 131_072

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

export async function authenticateJobsRequest(
  request: HttpRequest,
): Promise<string | null> {
  const header = (request.headers.get('authorization') ?? '').trim()
  // 未帶 Authorization 時允許免登入訪客使用職缺媒合與 JD 健檢；有帶標頭時仍須通過驗證。
  if (!header) return 'guest'
  const match = /^Bearer ([^\s]+)$/i.exec(header)
  if (!match || match[1].length > 8192) return null

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Firebase verification unavailable')
  }

  const firebase =
    getApps().find(item => item.name === 'jobs-analyze') ??
    initializeApp({ projectId }, 'jobs-analyze')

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

async function parseJsonBody(
  request: HttpRequest,
): Promise<{ ok: true; body: unknown } | { ok: false; response: HttpResponseInit }> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';')[0]
    .trim()
    .toLowerCase()
  if (contentType !== 'application/json') {
    return {
      ok: false,
      response: failure(
        415,
        'JOBS_UNSUPPORTED_MEDIA_TYPE',
        '請使用 JSON 格式提交職缺分析資料。',
      ),
    }
  }

  const contentLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: failure(
        413,
        'JOBS_PAYLOAD_TOO_LARGE',
        '提交的職缺資料過長，請精簡後再試。',
      ),
    }
  }

  const rawText = await request.text()
  if (Buffer.byteLength(rawText, 'utf8') > MAX_BODY_BYTES) {
    return {
      ok: false,
      response: failure(
        413,
        'JOBS_PAYLOAD_TOO_LARGE',
        '提交的職缺資料過長，請精簡後再試。',
      ),
    }
  }

  try {
    return { ok: true, body: JSON.parse(rawText) }
  } catch {
    return {
      ok: false,
      response: failure(
        400,
        'JOBS_INVALID_JSON',
        '請提供有效的 JSON 請求內容。',
      ),
    }
  }
}

export interface JobsMatchHandlerDeps {
  authenticate?: (request: HttpRequest) => Promise<string | null>
  matchJobs?: typeof matchJobsWithAi
}

/**
 * authLevel anonymous 是 Azure Functions 主機設定；
 * 此處強制驗證 Authorization: Bearer <Firebase ID token> 才允許呼叫 Azure OpenAI。
 */
export function createJobsMatchHandler(deps: JobsMatchHandlerDeps = {}) {
  const authenticate = deps.authenticate ?? authenticateJobsRequest
  const matchJobs = deps.matchJobs ?? matchJobsWithAi

  return async function jobsMatchHandler(
    request: HttpRequest,
    context: InvocationContext,
  ): Promise<HttpResponseInit> {
    try {
      const uid = await authenticate(request)
      if (!uid) {
        return failure(401, 'AUTH_REQUIRED', '請先登入，再進行 AI 職缺媒合分析。')
      }

      const parsedBody = await parseJsonBody(request)
      if (!parsedBody.ok) return parsedBody.response

      const input = parseJobMatchRequest(parsedBody.body)
      const result = await matchJobs(input)
      return json(200, result)
    } catch (error) {
      if (error instanceof JobsAnalysisError) {
        return failure(error.status, error.code, error.message, error.retryable)
      }
      // 不記錄使用者資料、Authorization 標頭、金鑰或原始 SDK 錯誤。
      context.error('Jobs match authentication or service unavailable')
      return failure(
        503,
        'JOBS_AUTH_UNAVAILABLE',
        '職缺媒合授權驗證暫時無法使用，請確認後端 Firebase 設定後再試。',
        true,
      )
    }
  }
}

export interface CustomJdHandlerDeps {
  authenticate?: (request: HttpRequest) => Promise<string | null>
  analyzeCustomJd?: typeof analyzeCustomJdWithAi
}

export function createJobsAnalyzeJdHandler(deps: CustomJdHandlerDeps = {}) {
  const authenticate = deps.authenticate ?? authenticateJobsRequest
  const analyzeCustomJd = deps.analyzeCustomJd ?? analyzeCustomJdWithAi

  return async function jobsAnalyzeJdHandler(
    request: HttpRequest,
    context: InvocationContext,
  ): Promise<HttpResponseInit> {
    try {
      const uid = await authenticate(request)
      if (!uid) {
        return failure(401, 'AUTH_REQUIRED', '請先登入，再進行 AI 職缺健檢。')
      }

      const parsedBody = await parseJsonBody(request)
      if (!parsedBody.ok) return parsedBody.response

      const input = parseCustomJdRequest(parsedBody.body)
      const result = await analyzeCustomJd(input)
      return json(200, result)
    } catch (error) {
      if (error instanceof JobsAnalysisError) {
        return failure(error.status, error.code, error.message, error.retryable)
      }
      // 不記錄使用者資料、Authorization 標頭、金鑰或原始 SDK 錯誤。
      context.error('Jobs custom JD authentication or service unavailable')
      return failure(
        503,
        'JOBS_AUTH_UNAVAILABLE',
        '職缺健檢授權驗證暫時無法使用，請確認後端 Firebase 設定後再試。',
        true,
      )
    }
  }
}

export const jobsMatchHandler = createJobsMatchHandler()
export const jobsAnalyzeJdHandler = createJobsAnalyzeJdHandler()

app.http('jobsMatch', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'jobs/match',
  handler: jobsMatchHandler,
})

app.http('jobsAnalyzeJd', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'jobs/analyze-jd',
  handler: jobsAnalyzeJdHandler,
})
