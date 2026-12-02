import { ApiError, apiRequest } from '../../services/api'
import type {
  DrawQuestionRequest,
  DrawQuestionResponse,
  InterviewQuestion,
  InterviewRubric,
  InterviewType,
  InterviewTypeId,
  RubricCriterion,
  EvaluateConfirmedInterviewRequest,
  InterviewFeedback,
} from '../../../backend/src/features/interview/interview-types'
import { prepareFeedback } from './feedback'
import type { ConfirmedInterviewAnswer } from './hooks/useTranscriptEditor'

export type {
  DrawQuestionRequest,
  DrawQuestionResponse,
  InterviewType,
  InterviewTypeId,
} from '../../../backend/src/features/interview/interview-types'

export interface InterviewUiError {
  code: string
  message: string
}

const TYPE_IDS: Record<InterviewTypeId, true> = {
  personal: true,
  motivation: true,
  behavior: true,
  situational: true,
  technical: true,
  career_planning: true,
}

function record(
  value: unknown,
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value)
  )
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function typeId(value: unknown): value is InterviewTypeId {
  return typeof value === 'string' && Object.hasOwn(TYPE_IDS, value)
}

function interviewType(value: unknown): value is InterviewType {
  return (
    record(value) &&
    typeId(value.type_id) &&
    text(value.name) &&
    text(value.description) &&
    text(value.rubric_id) &&
    text(value.rubric_version)
  )
}

function question(value: unknown): value is InterviewQuestion {
  return (
    record(value) &&
    text(value.question_id) &&
    text(value.question_version) &&
    typeId(value.type_id) &&
    text(value.text) &&
    text(value.rubric_id) &&
    text(value.rubric_version) &&
    (
      !Object.hasOwn(value, 'evaluation_focus') ||
      (
        Array.isArray(value.evaluation_focus) &&
        value.evaluation_focus.every(
          focus =>
            record(focus) &&
            text(focus.id) &&
            text(focus.description),
        )
      )
    )
  )
}

function criterion(value: unknown): value is RubricCriterion {
  if (!record(value) || !record(value.levels)) return false

  const levels = value.levels

  return (
    text(value.criterion_id) &&
    text(value.name) &&
    text(value.description) &&
    ['0', '1', '2', '3'].every(level => text(levels[level]))
  )
}

function rubric(value: unknown): value is InterviewRubric {
  if (!record(value)) return false

  return (
    text(value.rubric_id) &&
    text(value.rubric_version) &&
    typeof value.star_applicable === 'boolean' &&
    Array.isArray(value.type_ids) &&
    value.type_ids.length > 0 &&
    value.type_ids.every(typeId) &&
    Array.isArray(value.criteria) &&
    value.criteria.length > 0 &&
    value.criteria.every(criterion) &&
    new Set(
      value.criteria.map(item => item.criterion_id),
    ).size === value.criteria.length
  )
}

function invalidResponse(): never {
  throw new ApiError({
    code: 'INTERVIEW_INVALID_RESPONSE',
    message: '面試服務回傳的資料格式不正確，請稍後再試。',
    retryable: false,
  })
}

/** 只送出使用者已確認的文字；規準由後端題庫決定，音檔不包含在請求內。 */
export async function evaluateInterviewAnswer(
  answer: ConfirmedInterviewAnswer,
  selected: InterviewQuestion,
  selectedRubric: InterviewRubric,
  signal?: AbortSignal,
): Promise<InterviewFeedback> {
  if (!answer.confirmed_text.trim() || answer.confirmed_text.length > 10_000) {
    throw new ApiError({ code: 'INTERVIEW_INVALID_ANSWER', message: '請確認非空白的回答，並將內容控制在 10,000 字內。', retryable: false })
  }
  const { auth, getIdToken } = await import('../auth/auth')
  if (!auth.currentUser) throw new ApiError({ code: 'AUTH_REQUIRED', message: '請先登入，再取得 AI 面試回饋。', retryable: false })
  const token = await getIdToken()
  signal?.throwIfAborted()
  const input: EvaluateConfirmedInterviewRequest = {
    attempt_id: answer.attempt_id, transcript_version: answer.transcript_version,
    question_id: selected.question_id, question_version: selected.question_version, confirmed_text: answer.confirmed_text,
  }
  const data = await apiRequest<unknown>('interview/evaluate', { method: 'POST', body: JSON.stringify(input), signal }, token)
  signal?.throwIfAborted()
  if (!record(data) || !record(data.feedback)) return invalidResponse()
  const feedback = data.feedback
  if (!text(feedback.feedback_id) || !text(feedback.created_at) || !Number.isFinite(Date.parse(feedback.created_at))
    || feedback.source !== 'live_ai' || feedback.status !== 'valid'
    || !text(feedback.model_version) || !text(feedback.prompt_version)) return invalidResponse()
  const result = feedback as unknown as InterviewFeedback
  const view = prepareFeedback(result, selected, selectedRubric, {
    ...answer, source: 'manual', raw_text: null, draft_text: answer.confirmed_text,
    status: 'confirmed', confirmed_at: null,
  })
  if (view.status !== 'ready') return invalidResponse()
  return result
}

/** 取得後端實際提供的題型。 */
export async function fetchInterviewTypes(
  signal?: AbortSignal,
): Promise<readonly InterviewType[]> {
  const data = await apiRequest<unknown>(
    'interview/types',
    { signal },
  )

  if (
    !record(data) ||
    !Array.isArray(data.types) ||
    !data.types.every(interviewType)
  ) {
    return invalidResponse()
  }

  if (
    new Set(data.types.map(item => item.type_id)).size !==
    data.types.length
  ) {
    return invalidResponse()
  }

  return data.types
}

/** 指定題型或隨機抽題。 */
export async function drawInterviewQuestion(
  input: DrawQuestionRequest,
  signal?: AbortSignal,
): Promise<DrawQuestionResponse> {
  const data = await apiRequest<unknown>(
    'interview/questions/draw',
    {
      method: 'POST',
      body: JSON.stringify(input),
      signal,
    },
  )

  if (
    !record(data) ||
    !question(data.question) ||
    !interviewType(data.type) ||
    !rubric(data.rubric)
  ) {
    return invalidResponse()
  }

  const {
    question: selected,
    type,
    rubric: selectedRubric,
  } = data

  if (
    selected.type_id !== type.type_id ||
    (
      input.mode === 'type' &&
      selected.type_id !== input.type_id
    ) ||
    (input.answered_question_ids ?? []).includes(
      selected.question_id,
    ) ||
    selected.rubric_id !== type.rubric_id ||
    selected.rubric_version !== type.rubric_version ||
    selected.rubric_id !== selectedRubric.rubric_id ||
    selected.rubric_version !== selectedRubric.rubric_version ||
    !selectedRubric.type_ids.includes(selected.type_id) ||
    selectedRubric.star_applicable !==
      (selected.type_id === 'behavior')
  ) {
    return invalidResponse()
  }

  return {
    question: selected,
    type,
    rubric: selectedRubric,
  }
}

/** 將錯誤轉成頁面可以顯示的訊息。 */
export function describeInterviewError(
  error: unknown,
): InterviewUiError {
  if (error instanceof ApiError) {
    const messages: Record<string, string> = {
      NOT_CONFIGURED:
        '尚未設定面試服務網址，請完成設定後重新整理頁面。',
      NETWORK_ERROR:
        '目前無法連線至面試服務，請稍後再試。',
      INTERVIEW_BANK_NOT_PUBLISHED:
        '面試題庫尚未發布，目前無法選題或抽題。',
      INTERVIEW_ROUND_EXHAUSTED:
        '本輪可用題目已用完，請重新開始一輪。',
    }

    return {
      code: error.code,
      message: messages[error.code] ?? error.message,
    }
  }

  return {
    code: 'INTERVIEW_UNKNOWN_ERROR',
    message: '目前無法完成操作，請稍後再試。',
  }
}
