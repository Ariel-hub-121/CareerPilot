import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { getAzureOpenAI } from '../../azure/openai.js'
import { getPublishedInterviewCatalog, loadInterviewBank } from './interview-bank.js'
import { buildInterviewPrompt } from './interview-prompt.js'
import type {
  EvaluateConfirmedInterviewRequest, FeedbackItem, InterviewEvaluationOutput, InterviewFeedback, InterviewRubric,
} from './interview-types.js'

export class InterviewEvaluationError extends Error {
  constructor(readonly code: string, message: string, readonly status = 502, readonly retryable = true) {
    super(message)
  }
}

const requestSchema = z.object({
  attempt_id: z.string().min(1).max(128).regex(/^[A-Za-z0-9_-]+$/),
  transcript_version: z.string().regex(/^[1-9][0-9]{0,19}$/),
  question_id: z.string().trim().min(1).max(128),
  question_version: z.string().trim().min(1).max(64),
  confirmed_text: z.string().min(1).max(10_000).refine(value => value.trim().length > 0),
}).strict()

export function parseEvaluationRequest(value: unknown): EvaluateConfirmedInterviewRequest {
  const result = requestSchema.safeParse(value)
  if (!result.success) throw new InterviewEvaluationError(
    'INTERVIEW_INVALID_EVALUATION_REQUEST', '請先確認非空白的逐字稿（最多 10,000 字），並提供正確的題目與回答版本。', 400, false,
  )
  return result.data
}

const outputSchema = z.object({ items: z.array(z.object({
  criterion_id: z.string().min(1), applicable: z.boolean(),
  level: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.null()]),
  evidence_quote: z.string().nullable(), reason: z.string().trim().min(1), next_action: z.string().trim().min(1),
}).strict()) }).strict()

function invalidOutput(): never {
  throw new InterviewEvaluationError('INTERVIEW_INVALID_EVALUATION', 'AI 回饋未通過評估項目或原句證據核對，請重試；你的逐字稿仍保留。')
}

export function validateEvaluationOutput(value: unknown, rubric: InterviewRubric, confirmedText: string): InterviewEvaluationOutput {
  const parsed = outputSchema.safeParse(value)
  if (!parsed.success || parsed.data.items.length !== rubric.criteria.length) return invalidOutput()
  const items: FeedbackItem[] = parsed.data.items
  for (let index = 0; index < items.length; index++) {
    const item = items[index]
    if (item.criterion_id !== rubric.criteria[index].criterion_id) return invalidOutput()
    if (item.applicable ? item.level === null : item.level !== null || item.evidence_quote !== null) return invalidOutput()
    if (item.evidence_quote !== null
      && (!item.evidence_quote.trim() || !confirmedText.includes(item.evidence_quote))) return invalidOutput()
    if (item.applicable && item.evidence_quote === null
      && (item.level !== 0 || !/資訊不足|證據不足/.test(item.reason))) return invalidOutput()
  }
  return { items }
}

function evaluationSchema(rubric: InterviewRubric) {
  return {
    type: 'object', additionalProperties: false, required: ['items'],
    properties: { items: {
      type: 'array', minItems: rubric.criteria.length, maxItems: rubric.criteria.length,
      items: {
        type: 'object', additionalProperties: false,
        required: ['criterion_id', 'applicable', 'level', 'evidence_quote', 'reason', 'next_action'],
        properties: {
          criterion_id: { type: 'string', enum: rubric.criteria.map(item => item.criterion_id) },
          applicable: { type: 'boolean' }, level: { anyOf: [{ type: 'integer', enum: [0, 1, 2, 3] }, { type: 'null' }] },
          evidence_quote: { type: ['string', 'null'] }, reason: { type: 'string' }, next_action: { type: 'string' },
        },
      },
    } },
  }
}

/** 無狀態分析：只送出本次確認文字，固定規準從正式題庫取得，不保存個人稿件。 */
export async function evaluateConfirmedInterview(input: EvaluateConfirmedInterviewRequest): Promise<InterviewFeedback> {
  const catalog = getPublishedInterviewCatalog(await loadInterviewBank())
  const question = catalog.questions.find(item => item.question_id === input.question_id)
  if (!question || question.question_version !== input.question_version) {
    throw new InterviewEvaluationError('INTERVIEW_QUESTION_VERSION_MISMATCH', '題目版本已變更或不存在，請重新抽題。', 409, false)
  }
  const rubric = catalog.rubrics.find(item => item.rubric_id === question.rubric_id && item.rubric_version === question.rubric_version)!
  const prompt = buildInterviewPrompt({ question, rubric, transcript: { status: 'confirmed', confirmed_text: input.confirmed_text } })
  let connection: ReturnType<typeof getAzureOpenAI>
  try { connection = getAzureOpenAI() }
  catch { throw new InterviewEvaluationError('INTERVIEW_AI_NOT_CONFIGURED', '面試模型的後端設定缺少或格式不正確，請檢查 Azure OpenAI 設定。', 503, false) }

  let response: Awaited<ReturnType<typeof connection.client.responses.create>>
  try {
    response = await connection.client.responses.create({
      model: connection.deployment, instructions: prompt.system, input: prompt.user,
      text: { format: { type: 'json_schema', name: 'interview_evaluation', strict: true, schema: evaluationSchema(rubric) } },
      max_output_tokens: 6000, store: false,
    })
  } catch {
    throw new InterviewEvaluationError('INTERVIEW_AI_UNAVAILABLE', '目前無法取得 AI 面試回饋，請稍後重試。', 503)
  }
  if (!('status' in response) || response.status !== 'completed' || !('output_text' in response) || !response.output_text) {
    throw new InterviewEvaluationError('INTERVIEW_AI_INCOMPLETE', 'AI 尚未完成回饋，請重試；你的逐字稿仍保留。')
  }
  let output: unknown
  try { output = JSON.parse(response.output_text) }
  catch { return invalidOutput() }
  const validated = validateEvaluationOutput(output, rubric, input.confirmed_text)
  return {
    ...validated, feedback_id: randomUUID(), attempt_id: input.attempt_id, transcript_version: input.transcript_version,
    question_id: question.question_id, question_version: question.question_version,
    rubric_id: rubric.rubric_id, rubric_version: rubric.rubric_version, source: 'live_ai', status: 'valid',
    model_version: response.model, prompt_version: prompt.promptVersion, created_at: new Date().toISOString(),
  }
}
