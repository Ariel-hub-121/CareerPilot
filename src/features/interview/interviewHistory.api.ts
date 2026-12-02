import { appConfig } from '../../config/app-config'
import { ApiError, apiRequest } from '../../services/api'
import type { ApiErrorBody } from '../../types/domain'
import type {
  InterviewFeedback,
  InterviewQuestion,
  InterviewRubric,
} from '../../../backend/src/features/interview/interview-types'

export const AUDIO_CONSENT_VERSION = 'v1'

export interface InterviewQuestionSnapshot extends InterviewQuestion {
  type_name?: string
  rubric?: InterviewRubric
}

export interface SaveInterviewHistoryInput {
  attempt_id: string
  selection_mode: 'manual' | 'random'
  selected_seconds: 60 | 120
  input_source: 'speech' | 'typed'
  recording_duration_seconds: number | null
  question_snapshot: InterviewQuestionSnapshot
  transcript: {
    raw_text: string | null
    confirmed_text: string
    version: string
  }
  feedback: InterviewFeedback | null
  audio_consent_version?: string | null
}

export interface InterviewHistoryAudioMeta {
  audio_status: 'not_saved' | 'saved' | 'expired' | string
  mime_type: string | null
  expires_at: string | null
}

export interface InterviewHistoryRecord {
  owner_uid: string
  attempt_id: string
  selection_mode: 'manual' | 'random'
  selected_seconds: 60 | 120
  input_source: 'speech' | 'typed'
  recording_duration_seconds: number | null
  question_snapshot: InterviewQuestionSnapshot
  transcript: {
    raw_text: string | null
    confirmed_text: string
    version: string
  }
  feedback: InterviewFeedback | null
  audio: InterviewHistoryAudioMeta
  created_at: string
  updated_at: string
}

export interface AudioUploadResult {
  ok: true
  attempt_id: string
  audio_status: 'saved'
  expires_at: string
}

async function requireFirebaseToken(message: string): Promise<string> {
  const { auth, getIdToken } = await import('../auth/auth')
  if (!auth.currentUser) {
    throw new ApiError({ code: 'AUTH_REQUIRED', message, retryable: false }, 401)
  }
  return getIdToken()
}

function buildApiUrl(path: string): string {
  if (!appConfig.apiBaseUrl) {
    throw new ApiError({ code: 'NOT_CONFIGURED', message: 'API 尚未串接。', retryable: false })
  }
  return `${appConfig.apiBaseUrl.replace(/\/$/, '')}/${path.replace(/^\//, '')}`
}

async function throwHttpError(response: Response): Promise<never> {
  const body: unknown = await response.json().catch(() => null)
  const valid =
    typeof body === 'object' &&
    body !== null &&
    'code' in body &&
    typeof (body as { code?: unknown }).code === 'string' &&
    'message' in body &&
    typeof (body as { message?: unknown }).message === 'string' &&
    'retryable' in body &&
    typeof (body as { retryable?: unknown }).retryable === 'boolean'

  throw new ApiError(
    valid
      ? (body as ApiErrorBody)
      : {
          code: `HTTP_${response.status}`,
          message: '請求失敗，請稍後再試。',
          retryable: response.status >= 500 || response.status === 429,
        },
    response.status,
  )
}

export async function saveInterviewHistory(
  input: SaveInterviewHistoryInput,
  signal?: AbortSignal,
): Promise<{ ok: true; attempt_id: string }> {
  const token = await requireFirebaseToken('請先登入，再將面試紀錄儲存至我的歷程。')
  signal?.throwIfAborted()
  return apiRequest<{ ok: true; attempt_id: string }>(
    'interview/history',
    { method: 'POST', body: JSON.stringify(input), signal },
    token,
  )
}

export async function uploadInterviewAudio(
  attemptId: string,
  blob: Blob,
  consentVersion = AUDIO_CONSENT_VERSION,
  signal?: AbortSignal,
): Promise<AudioUploadResult> {
  const token = await requireFirebaseToken('請先登入，再上傳錄音檔。')
  signal?.throwIfAborted()
  const url = buildApiUrl(`interview/history/${encodeURIComponent(attemptId)}/audio`)
  const contentType = blob.type?.trim() || 'audio/webm'

  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType,
        'X-Audio-Consent': consentVersion,
      },
      body: blob,
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError({ code: 'NETWORK_ERROR', message: '錄音上傳連線失敗，請稍後重試。', retryable: true })
  }

  if (!response.ok) return throwHttpError(response)
  return response.json() as Promise<AudioUploadResult>
}

export async function fetchInterviewHistory(
  signal?: AbortSignal,
): Promise<InterviewHistoryRecord[]> {
  const token = await requireFirebaseToken('請先登入，再查看個人面試紀錄。')
  signal?.throwIfAborted()
  const data = await apiRequest<{ items?: InterviewHistoryRecord[] }>(
    'interview/history',
    { method: 'GET', signal },
    token,
  )
  return Array.isArray(data?.items) ? data.items : []
}

export async function deleteInterviewHistory(
  attemptId: string,
  signal?: AbortSignal,
): Promise<void> {
  const token = await requireFirebaseToken('請先登入，再刪除面試紀錄。')
  signal?.throwIfAborted()
  await apiRequest<{ ok: true; attempt_id: string }>(
    `interview/history/${encodeURIComponent(attemptId)}`,
    { method: 'DELETE', signal },
    token,
  )
}

export async function fetchInterviewAudioBlob(
  attemptId: string,
  signal?: AbortSignal,
): Promise<Blob> {
  const token = await requireFirebaseToken('請先登入，再播放個人錄音。')
  signal?.throwIfAborted()
  const url = buildApiUrl(`interview/history/${encodeURIComponent(attemptId)}/audio`)

  let response: Response
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      signal,
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new ApiError({ code: 'NETWORK_ERROR', message: '無法連線取得錄音檔，請稍後再試。', retryable: true })
  }

  if (!response.ok) return throwHttpError(response)
  return response.blob()
}
