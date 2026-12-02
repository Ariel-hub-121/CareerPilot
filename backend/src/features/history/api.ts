import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions'
import { getApps, initializeApp } from 'firebase-admin/app'
import { getAuth } from 'firebase-admin/auth'
import { z } from 'zod'
import {
  azureHistoryStorage,
  type ExplorationResultPayload,
  type FavoriteJobPayload,
  type HistoryStorage,
} from './storage.js'

const MAX_JSON_BYTES = 131_072
const RECORD_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/

const AUTH_REJECT_CODES = new Set([
  'auth/argument-error',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
])

const explorationResultSchema = z
  .object({
    headline: z.string().trim().min(1).max(300),
    recommendedRoles: z.array(z.string().trim().min(1).max(120)).max(20),
    hardSkills: z.array(z.string().trim().min(1).max(120)).max(30),
    softSkills: z.array(z.string().trim().min(1).max(120)).max(30),
    resumeBullets: z.array(z.string().trim().min(1).max(500)).max(20),
    preferences: z
      .object({
        primaryGoal: z.string().trim().max(300),
        workStyle: z.string().trim().max(300),
        dealBreakers: z.array(z.string().trim().max(200)).max(20),
      })
      .strict(),
    analysisMode: z.enum(['live_ai', 'prewritten_demo']),
  })
  .strict()

const saveExplorationRequestSchema = z
  .object({
    result: explorationResultSchema,
  })
  .strict()

const saveFavoriteRequestSchema = z
  .object({
    jobId: z.string().trim().min(1).max(300),
    evaluation: z
      .object({
        jobId: z.string().trim().min(1).max(300),
        jobTitle: z.string().trim().min(1).max(300),
        companyName: z.string().trim().min(1).max(300),
        matchScore: z.number().min(0).max(100),
        matchLevel: z.enum(['high', 'medium', 'low']),
        matchReasons: z.array(z.string().max(500)).max(20),
        skillGaps: z.array(z.string().max(300)).max(20),
        dealBreakerAlerts: z.array(z.string().max(500)).max(20),
        resumeTip: z.string().max(1000),
      })
      .passthrough(),
    job: z.record(z.string(), z.unknown()).optional(),
    extractedSkills: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
    customSourceUrl: z
      .string()
      .trim()
      .max(1000)
      .refine((v) => v === '' || /^https?:\/\//i.test(v))
      .optional(),
  })
  .strict()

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

export async function authenticateHistoryRequest(
  request: HttpRequest,
): Promise<string | null> {
  const match = /^Bearer ([^\s]+)$/i.exec(
    request.headers.get('authorization') ?? '',
  )
  if (!match || match[1].length > 8192) return null

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Firebase verification unavailable')
  }

  const firebase =
    getApps().find((item) => item.name === 'user-history') ??
    initializeApp({ projectId }, 'user-history')

  try {
    const decoded = await getAuth(firebase).verifyIdToken(match[1])
    return decoded.uid
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code?: unknown }).code)
        : ''
    if (AUTH_REJECT_CODES.has(code)) return null
    throw new Error('Firebase verification unavailable')
  }
}

async function parseJsonBody(
  request: HttpRequest,
): Promise<
  { ok: true; body: unknown } | { ok: false; response: HttpResponseInit }
> {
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
        'HISTORY_UNSUPPORTED_MEDIA_TYPE',
        '請使用 JSON 格式提交歷程資料。',
      ),
    }
  }

  const contentLength = Number(request.headers.get('content-length'))
  if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) {
    return {
      ok: false,
      response: failure(
        413,
        'HISTORY_PAYLOAD_TOO_LARGE',
        '提交的歷程資料過長，無法保存。',
      ),
    }
  }

  const rawText = await request.text()
  if (Buffer.byteLength(rawText, 'utf8') > MAX_JSON_BYTES) {
    return {
      ok: false,
      response: failure(
        413,
        'HISTORY_PAYLOAD_TOO_LARGE',
        '提交的歷程資料過長，無法保存。',
      ),
    }
  }

  try {
    return { ok: true, body: JSON.parse(rawText) }
  } catch {
    return {
      ok: false,
      response: failure(400, 'HISTORY_INVALID_JSON', '請提供有效的 JSON 內容。'),
    }
  }
}

export interface HistoryHandlerDeps {
  authenticate?: (request: HttpRequest) => Promise<string | null>
  storage?: HistoryStorage
}

/** GET /api/history/explorations & POST /api/history/explorations */
export function createExplorationsHandler(deps: HistoryHandlerDeps = {}) {
  const authenticate = deps.authenticate ?? authenticateHistoryRequest
  const storage = deps.storage ?? azureHistoryStorage

  return async function explorationsHandler(
    request: HttpRequest,
    context: InvocationContext,
  ): Promise<HttpResponseInit> {
    try {
      const uid = await authenticate(request)
      if (!uid) {
        return failure(401, 'AUTH_REQUIRED', '請先登入，再存取個人探索紀錄。')
      }

      if (request.method === 'GET') {
        const items = await storage.listExplorations(uid)
        return json(200, { items })
      }

      const parsedBody = await parseJsonBody(request)
      if (!parsedBody.ok) return parsedBody.response

      const parsed = saveExplorationRequestSchema.safeParse(parsedBody.body)
      if (!parsed.success) {
        return failure(
          400,
          'HISTORY_INVALID_REQUEST',
          '探索紀錄資料格式不正確，請重新分析後再試。',
        )
      }

      const saved = await storage.saveExploration(
        uid,
        parsed.data.result as ExplorationResultPayload,
      )
      return json(200, { ok: true, item: saved })
    } catch {
      context.error('Exploration history storage or auth unavailable')
      return failure(
        503,
        'HISTORY_STORAGE_UNAVAILABLE',
        '探索紀錄服務暫時無法使用，請確認後端儲存體與 Firebase 設定後再試。',
        true,
      )
    }
  }
}

/** DELETE /api/history/explorations/{recordId} */
export function createExplorationItemHandler(deps: HistoryHandlerDeps = {}) {
  const authenticate = deps.authenticate ?? authenticateHistoryRequest
  const storage = deps.storage ?? azureHistoryStorage

  return async function explorationItemHandler(
    request: HttpRequest,
    context: InvocationContext,
  ): Promise<HttpResponseInit> {
    try {
      const uid = await authenticate(request)
      if (!uid) {
        return failure(401, 'AUTH_REQUIRED', '請先登入，再刪除個人探索紀錄。')
      }

      const recordId = request.params.recordId?.trim() ?? ''
      if (!RECORD_ID_REGEX.test(recordId)) {
        return failure(400, 'HISTORY_INVALID_ID', '探索紀錄編號格式不正確。')
      }

      await storage.deleteExploration(uid, recordId)
      return json(200, { ok: true, id: recordId })
    } catch {
      context.error('Exploration history delete or auth unavailable')
      return failure(
        503,
        'HISTORY_STORAGE_UNAVAILABLE',
        '刪除探索紀錄失敗，請稍後再試。',
        true,
      )
    }
  }
}

/** GET / POST / DELETE /api/history/favorites */
export function createFavoritesHandler(deps: HistoryHandlerDeps = {}) {
  const authenticate = deps.authenticate ?? authenticateHistoryRequest
  const storage = deps.storage ?? azureHistoryStorage

  return async function favoritesHandler(
    request: HttpRequest,
    context: InvocationContext,
  ): Promise<HttpResponseInit> {
    try {
      const uid = await authenticate(request)
      if (!uid) {
        return failure(401, 'AUTH_REQUIRED', '請先登入，再存取個人收藏職缺。')
      }

      if (request.method === 'GET') {
        const items = await storage.listFavorites(uid)
        return json(200, { items })
      }

      if (request.method === 'DELETE') {
        const jobId = request.query.get('jobId')?.trim() ?? ''
        if (!jobId || jobId.length > 300) {
          return failure(400, 'HISTORY_INVALID_ID', '缺少或無效的職缺編號。')
        }
        await storage.deleteFavorite(uid, jobId)
        return json(200, { ok: true, jobId })
      }

      const parsedBody = await parseJsonBody(request)
      if (!parsedBody.ok) return parsedBody.response

      const parsed = saveFavoriteRequestSchema.safeParse(parsedBody.body)
      if (!parsed.success) {
        return failure(
          400,
          'HISTORY_INVALID_REQUEST',
          '收藏職缺資料格式不正確，請稍後再試。',
        )
      }

      const payload: FavoriteJobPayload = {
        jobId: parsed.data.jobId,
        evaluation: parsed.data.evaluation,
        ...(parsed.data.job ? { job: parsed.data.job } : {}),
        ...(parsed.data.extractedSkills
          ? { extractedSkills: parsed.data.extractedSkills }
          : {}),
        ...(parsed.data.customSourceUrl
          ? { customSourceUrl: parsed.data.customSourceUrl }
          : {}),
      }

      const saved = await storage.saveFavorite(uid, payload)
      return json(200, { ok: true, item: saved })
    } catch {
      context.error('Favorite jobs storage or auth unavailable')
      return failure(
        503,
        'HISTORY_STORAGE_UNAVAILABLE',
        '收藏職缺服務暫時無法使用，請確認後端儲存體與 Firebase 設定後再試。',
        true,
      )
    }
  }
}

export const explorationsHandler = createExplorationsHandler()
export const explorationItemHandler = createExplorationItemHandler()
export const favoritesHandler = createFavoritesHandler()

app.http('historyExplorations', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'history/explorations',
  handler: explorationsHandler,
})

app.http('historyExplorationItem', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'history/explorations/{recordId}',
  handler: explorationItemHandler,
})

app.http('historyFavorites', {
  methods: ['GET', 'POST', 'DELETE'],
  authLevel: 'anonymous',
  route: 'history/favorites',
  handler: favoritesHandler,
})
