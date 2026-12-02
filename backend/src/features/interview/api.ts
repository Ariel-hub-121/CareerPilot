import {
  app,
  type HttpRequest,
  type HttpResponseInit,
  type InvocationContext,
} from '@azure/functions'
import { InterviewBankError } from './interview-bank.js'
import {
  drawQuestion,
  drawRandomQuestion,
  getInterviewTypes,
  QuestionPickerError,
} from './interview-question-picker.js'
import type {
  DrawQuestionRequest,
  GetInterviewTypesResponse,
  InterviewApiErrorResponse,
  InterviewTypeId,
} from './interview-types.js'

class DrawRequestError extends Error {}

function isTypeId(value: unknown): value is InterviewTypeId {
  return (
    value === 'personal' ||
    value === 'motivation' ||
    value === 'behavior' ||
    value === 'situational' ||
    value === 'technical' ||
    value === 'career_planning'
  )
}

/** 驗證 HTTP 傳入的資料，不能只依賴 TypeScript 型別。 */
function parseDrawRequest(value: unknown): DrawQuestionRequest {
  if (
    value === null ||
    typeof value !== 'object' ||
    Array.isArray(value)
  ) {
    throw new DrawRequestError('請求內容必須是 JSON 物件。')
  }

  const body = value as Record<string, unknown>
  const allowedKeys = [
    'mode',
    'type_id',
    'answered_question_ids',
  ]

  if (Object.keys(body).some(key => !allowedKeys.includes(key))) {
    throw new DrawRequestError('請求包含不支援的欄位。')
  }

  let answered: string[] = []

  if (Object.hasOwn(body, 'answered_question_ids')) {
    if (!Array.isArray(body.answered_question_ids)) {
      throw new DrawRequestError(
        'answered_question_ids 必須是字串陣列。',
      )
    }

    answered = body.answered_question_ids.map(id => {
      if (
        typeof id !== 'string' ||
        id.trim().length === 0 ||
        id !== id.trim()
      ) {
        throw new DrawRequestError(
          '已回答題目的 ID 必須是非空且沒有前後空白的字串。',
        )
      }

      return id
    })
  }

  if (body.mode === 'random') {
    if (Object.hasOwn(body, 'type_id')) {
      throw new DrawRequestError(
        '隨機模式不可指定 type_id。',
      )
    }

    return {
      mode: 'random',
      answered_question_ids: answered,
    }
  }

  if (body.mode === 'type') {
    if (!isTypeId(body.type_id)) {
      throw new DrawRequestError(
        'type_id 必須是六種已定義題型之一。',
      )
    }

    return {
      mode: 'type',
      type_id: body.type_id,
      answered_question_ids: answered,
    }
  }

  throw new DrawRequestError('mode 必須是 type 或 random。')
}

function jsonResponse(
  status: number,
  body: unknown,
): HttpResponseInit {
  return {
    status,
    jsonBody: body,
    headers: { 'Cache-Control': 'no-store' },
  }
}

function errorResponse(
  status: number,
  code: string,
  message: string,
  retryable = false,
): HttpResponseInit {
  const body: InterviewApiErrorResponse = {
    code,
    message,
    retryable,
  }

  return jsonResponse(status, body)
}

function handleError(
  error: unknown,
  context: InvocationContext,
): HttpResponseInit {
  if (error instanceof DrawRequestError) {
    return errorResponse(
      400,
      'INTERVIEW_INVALID_DRAW_REQUEST',
      error.message,
    )
  }

  if (error instanceof QuestionPickerError) {
    const status =
      error.code === 'INTERVIEW_ROUND_EXHAUSTED'
        ? 409
        : error.code === 'INTERVIEW_INVALID_ANSWERED_IDS'
          ? 400
          : 404

    return errorResponse(status, error.code, error.message)
  }

  if (error instanceof InterviewBankError) {
    if (error.code === 'INTERVIEW_BANK_NOT_PUBLISHED') {
      return errorResponse(
        409,
        error.code,
        '面試題庫尚未完成審查發布，目前不能查題或抽題。',
      )
    }

    context.error('Interview bank unavailable', error)

    return errorResponse(
      503,
      error.code,
      '面試題庫暫時無法使用，請聯絡專案管理者。',
      error.code === 'INTERVIEW_BANK_READ_FAILED',
    )
  }

  context.error('Unexpected interview API error', error)

  return errorResponse(
    500,
    'INTERVIEW_INTERNAL_ERROR',
    '面試服務發生錯誤，請稍後再試。',
    true,
  )
}

/** GET /api/interview/types */
export async function getInterviewTypesHandler(
  _request: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  try {
    const body: GetInterviewTypesResponse = {
      types: await getInterviewTypes(),
    }

    return jsonResponse(200, body)
  } catch (error) {
    return handleError(error, context)
  }
}

/** POST /api/interview/questions/draw */
export async function drawInterviewQuestionHandler(
  request: HttpRequest,
  context: InvocationContext,
): Promise<HttpResponseInit> {
  const contentType = request.headers
    .get('content-type')
    ?.split(';')[0]
    ?.trim()
    .toLowerCase()

  if (contentType !== 'application/json') {
    return errorResponse(
      415,
      'INTERVIEW_UNSUPPORTED_MEDIA_TYPE',
      'Content-Type 必須是 application/json。',
    )
  }

  let body: unknown

  try {
    body = await request.json()
  } catch {
    return errorResponse(
      400,
      'INTERVIEW_INVALID_JSON',
      '請提供有效的 JSON 請求內容。',
    )
  }

  try {
    const input = parseDrawRequest(body)

    const result =
      input.mode === 'random'
        ? await drawRandomQuestion(input.answered_question_ids)
        : await drawQuestion(
            input.type_id,
            input.answered_question_ids,
          )

    return jsonResponse(200, result)
  } catch (error) {
    return handleError(error, context)
  }
}

app.http('interviewTypes', {
  methods: ['GET'],
  authLevel: 'anonymous',
  route: 'interview/types',
  handler: getInterviewTypesHandler,
})

app.http('drawInterviewQuestion', {
  methods: ['POST'],
  authLevel: 'anonymous',
  route: 'interview/questions/draw',
  handler: drawInterviewQuestionHandler,
})