import { ApiError, apiRequest } from '../../services/api'
import type {
  DrawQuestionRequest,
  DrawQuestionResponse,
  InterviewQuestion,
  InterviewRubric,
  InterviewType,
  InterviewTypeId,
  RubricCriterion,
} from '../../../backend/src/features/interview/interview-types'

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