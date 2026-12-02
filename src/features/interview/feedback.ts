import type {
  FeedbackItem, InterviewFeedback, InterviewQuestion, InterviewRubric, InterviewTranscript,
  RubricCriterion, RubricLevel,
} from '../../../backend/src/features/interview/interview-types'

export const LEVEL_LABELS: Record<RubricLevel, string> = {
  0: '尚未呈現', 1: '有待補強', 2: '基本完整', 3: '表現充分',
}

/** 客觀量測獨立於 AI 評估；null 表示未量測，0 是有效的量測值。 */
export interface SpeechMetrics {
  attempt_id: string
  duration_seconds: number | null
  speech_rate_chars_per_minute: number | null
}

export interface EvaluatedCriterion {
  criterion: RubricCriterion
  item: FeedbackItem
}

export type FeedbackView =
  | { status: 'empty' | 'stale' | 'invalid' }
  | { status: 'ready'; criteria: EvaluatedCriterion[] }

const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0

/** 呈現前再確認版本與原句，避免過期回饋或錯配資料被當作本次結果。 */
export function prepareFeedback(
  feedback: InterviewFeedback | null,
  question: InterviewQuestion | null,
  rubric: InterviewRubric | null,
  transcript: InterviewTranscript | null,
): FeedbackView {
  if (!feedback) return { status: 'empty' }
  if (feedback.status === 'stale' || !transcript || transcript.status !== 'confirmed'
    || feedback.attempt_id !== transcript.attempt_id
    || feedback.transcript_version !== transcript.transcript_version) return { status: 'stale' }

  const confirmed = transcript.confirmed_text
  if (!question || !rubric || !nonempty(confirmed) || confirmed !== transcript.draft_text
    || feedback.status !== 'valid'
    || !['live_ai', 'prewritten_demo'].includes(feedback.source)
    || feedback.question_id !== question.question_id || feedback.question_version !== question.question_version
    || feedback.rubric_id !== rubric.rubric_id || feedback.rubric_version !== rubric.rubric_version
    || question.rubric_id !== rubric.rubric_id || question.rubric_version !== rubric.rubric_version
    || !rubric.type_ids.includes(question.type_id)
    || !Array.isArray(feedback.items) || feedback.items.length !== rubric.criteria.length
    || rubric.criteria.length === 0
    || new Set(rubric.criteria.map(criterion => criterion.criterion_id)).size !== rubric.criteria.length
    || new Set(feedback.items.map(item => item?.criterion_id)).size !== feedback.items.length) {
    return { status: 'invalid' }
  }

  const criteria: EvaluatedCriterion[] = []
  for (const criterion of rubric.criteria) {
    const item = feedback.items.find(item => item?.criterion_id === criterion.criterion_id)
    if (!item || !nonempty(item.reason) || !nonempty(item.next_action)
      || (item.applicable !== true && item.applicable !== false)
      || (item.applicable
        ? ![0, 1, 2, 3].includes(item.level as number)
        : item.level !== null || item.evidence_quote !== null)
      || (item.applicable && item.level !== 0 && item.evidence_quote === null)
      || (item.applicable && item.evidence_quote === null && !/資訊不足|證據不足/.test(item.reason))
      || (item.evidence_quote !== null
        && (!nonempty(item.evidence_quote) || !confirmed.includes(item.evidence_quote)))) {
      return { status: 'invalid' }
    }
    criteria.push({ criterion, item })
  }
  return { status: 'ready', criteria }
}

export function measuredValue(value: number | null | undefined, unit: string): string {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? `${value.toLocaleString('zh-TW', { maximumFractionDigits: 1 })} ${unit}`
    : '未量測'
}
