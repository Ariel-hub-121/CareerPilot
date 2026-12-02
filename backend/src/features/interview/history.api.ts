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
  deleteInterviewRecord,
  listInterviewRecords,
  readInterviewAudio,
  saveInterviewAudio,
  saveInterviewRecord,
} from './history.storage.js'

const MAX_JSON_BYTES = 131_072
const MAX_AUDIO_BYTES = 10 * 1024 * 1024

const AUTH_REJECT_CODES = new Set([
  'auth/argument-error',
  'auth/invalid-id-token',
  'auth/id-token-expired',
  'auth/id-token-revoked',
  'auth/user-disabled',
])

const ATTEMPT_ID_REGEX = /^[A-Za-z0-9_-]{1,128}$/

const saveHistorySchema = z.object({
  attempt_id: z.string().regex(ATTEMPT_ID_REGEX),
  selection_mode: z.enum(['manual', 'random']),
  selected_seconds: z.union([z.literal(60), z.literal(120)]),
  input_source: z.enum(['speech', 'typed']),
  recording_duration_seconds: z.number().min(0).max(3600).nullable(),
  question_snapshot: z.object({
    question_id: z.string().trim().min(1).max(128),
    question_version: z.string().trim().min(1).max(64),
    type_id: z.string().trim().min(1).max(64),
    text: z.string().trim().min(1).max(2000),
    rubric_id: z.string().trim().min(1).max(128),
    rubric_version: z.string().trim().min(1).max(64),
  }).passthrough(),
  transcript: z.object({
    raw_text: z.string().max(20_000).nullable(),
    confirmed_text: z.string().min(1).max(10_000).refine(v => v.trim().length > 0),
    version: z.string().trim().min(1).max(32),
  }).strict(),
  feedback: z.record(z.string(), z.unknown()).nullable(),
  audio_consent_version: z.string().trim().min(1).max(32).nullable().optional(),
}).strict()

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

function storageStatusCode(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'statusCode' in error
    ? Number((error as { statusCode?: unknown }).statusCode)
    : undefined
}

async function authenticate(request: HttpRequest): Promise<string | null> {
  const match = /^Bearer ([^\s]+)$/i.exec(request.headers.get('authorization') ?? '')
  if (!match || match[1].length > 8192) return null

  const projectId = process.env.FIREBASE_PROJECT_ID?.trim()
  if (!projectId || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error('Firebase verification unavailable')
  }

  const firebase =
    getApps().find(item => item.name === 'interview-history') ??
    initializeApp({ projectId }, 'interview-history')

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

function parseAttemptId(request: HttpRequest): string | null {
  const attemptId = request.params.attemptId?.trim() ?? ''
  return ATTEMPT_ID_REGEX.test(attemptId) ? attemptId : null
}

/** GET /api/interview/history & POST /api/interview/history */
export async function interviewHistoryHandler(
  request: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  try {
    const uid = await authenticate(request)
    if (!uid) {
      return failure(401, 'AUTH_REQUIRED', '請先登入，再存取個人面試紀錄。')
    }

    if (request.method === 'GET') {
      const items = await listInterviewRecords(uid)
      return json(200, { items })
    }

    const contentType = request.headers
      .get('content-type')
      ?.split(';')[0]
      .trim()
      .toLowerCase()
    if (contentType !== 'application/json') {
      return failure(
        415,
        'HISTORY_UNSUPPORTED_MEDIA_TYPE',
        '請使用 JSON 格式提交面試紀錄。',
      )
    }

    const contentLength = Number(request.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > MAX_JSON_BYTES) {
      return failure(413, 'HISTORY_PAYLOAD_TOO_LARGE', '提交的面試紀錄過長，請精簡後再試。')
    }

    const rawText = await request.text()
    if (Buffer.byteLength(rawText, 'utf8') > MAX_JSON_BYTES) {
      return failure(413, 'HISTORY_PAYLOAD_TOO_LARGE', '提交的面試紀錄過長，請精簡後再試。')
    }

    let body: unknown
    try {
      body = JSON.parse(rawText)
    } catch {
      return failure(400, 'HISTORY_INVALID_JSON', '請提供有效的 JSON 面試紀錄。')
    }

    const parsed = saveHistorySchema.safeParse(body)
    if (!parsed.success) {
      return failure(
        422,
        'HISTORY_INVALID_RECORD',
        '面試紀錄欄位不完整或格式不正確，請先確認逐字稿與題目快照。',
      )
    }

    await saveInterviewRecord(uid, parsed.data)
    return json(201, { ok: true, attempt_id: parsed.data.attempt_id })
  } catch {
    context.error('Interview history storage or authentication unavailable')
    return failure(
      503,
      'HISTORY_STORAGE_UNAVAILABLE',
      '面試紀錄儲存服務暫時無法使用，請確認後端 Firebase 與儲存體設定後再試。',
      true,
    )
  }
}

/** DELETE /api/interview/history/{attemptId} */
export async function interviewHistoryItemHandler(
  request: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  try {
    const uid = await authenticate(request)
    if (!uid) {
      return failure(401, 'AUTH_REQUIRED', '請先登入，再刪除個人面試紀錄。')
    }

    const attemptId = parseAttemptId(request)
    if (!attemptId) {
      return failure(400, 'HISTORY_INVALID_ATTEMPT_ID', '面試回合編號格式不正確。')
    }

    await deleteInterviewRecord(uid, attemptId)
    return json(200, { ok: true, attempt_id: attemptId })
  } catch {
    context.error('Interview history deletion failed')
    return failure(
      503,
      'HISTORY_DELETE_UNAVAILABLE',
      '目前無法刪除這筆面試紀錄，請稍後再試。',
      true,
    )
  }
}

/** GET & POST /api/interview/history/{attemptId}/audio */
export async function interviewHistoryAudioHandler(
  request: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  try {
    const uid = await authenticate(request)
    if (!uid) {
      return failure(401, 'AUTH_REQUIRED', '請先登入，再存取個人面試錄音。')
    }

    const attemptId = parseAttemptId(request)
    if (!attemptId) {
      return failure(400, 'HISTORY_INVALID_ATTEMPT_ID', '面試回合編號格式不正確。')
    }

    if (request.method === 'GET') {
      let audio: Awaited<ReturnType<typeof readInterviewAudio>>
      try {
        audio = await readInterviewAudio(uid, attemptId)
      } catch (error) {
        if (storageStatusCode(error) === 404) {
          return failure(404, 'HISTORY_NOT_FOUND', '找不到對應的面試紀錄。')
        }
        throw error
      }

      if (audio === null) {
        return failure(404, 'HISTORY_AUDIO_NOT_FOUND', '這筆面試紀錄未保存錄音檔。')
      }
      if (audio === 'expired') {
        return failure(410, 'HISTORY_AUDIO_EXPIRED', '這筆錄音已超過 30 天保存期限並已清理。')
      }

      return {
        status: 200,
        body: audio.buffer,
        headers: {
          'Content-Type': audio.mimeType,
          'Cache-Control': 'private, no-store',
        },
      }
    }

    const consentVersion = request.headers.get('x-audio-consent')?.trim() ?? ''
    if (!consentVersion || consentVersion.length > 32) {
      return failure(
        400,
        'HISTORY_AUDIO_CONSENT_REQUIRED',
        '必須先勾選同意保存錄音，才可上傳音檔。',
      )
    }

    const rawMime = request.headers.get('content-type')?.trim() ?? ''
    const baseMime = rawMime.split(';')[0].trim().toLowerCase()
    if (!baseMime.startsWith('audio/') || rawMime.length > 100) {
      return failure(
        415,
        'HISTORY_UNSUPPORTED_AUDIO_TYPE',
        '只支援上傳音訊檔案（audio/*）。',
      )
    }

    const contentLength = Number(request.headers.get('content-length'))
    if (Number.isFinite(contentLength) && contentLength > MAX_AUDIO_BYTES) {
      return failure(413, 'HISTORY_AUDIO_TOO_LARGE', '錄音檔案超過 10MB 上限，無法保存。')
    }

    const buffer = Buffer.from(await request.arrayBuffer())
    if (buffer.byteLength === 0) {
      return failure(400, 'HISTORY_AUDIO_EMPTY', '錄音檔案為空，請重新錄音後再試。')
    }
    if (buffer.byteLength > MAX_AUDIO_BYTES) {
      return failure(413, 'HISTORY_AUDIO_TOO_LARGE', '錄音檔案超過 10MB 上限，無法保存。')
    }

    try {
      const saved = await saveInterviewAudio(uid, attemptId, buffer, rawMime, consentVersion)
      return json(200, { ok: true, attempt_id: attemptId, ...saved })
    } catch (error) {
      if (storageStatusCode(error) === 404) {
        return failure(
          404,
          'HISTORY_NOT_FOUND',
          '請先保存面試文字紀錄，再上傳錄音檔。',
        )
      }
      throw error
    }
  } catch {
    context.error('Interview audio storage or authentication unavailable')
    return failure(
      503,
      'HISTORY_AUDIO_UNAVAILABLE',
      '錄音檔案儲存服務暫時無法使用，請稍後再試。',
      true,
    )
  }
}

app.http('interviewHistory', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'interview/history',
  handler: interviewHistoryHandler,
})

app.http('interviewHistoryItem', {
  methods: ['DELETE'],
  authLevel: 'anonymous',
  route: 'interview/history/{attemptId}',
  handler: interviewHistoryItemHandler,
})

app.http('interviewHistoryAudio', {
  methods: ['GET', 'POST'],
  authLevel: 'anonymous',
  route: 'interview/history/{attemptId}/audio',
  handler: interviewHistoryAudioHandler,
})
