import { useCallback, useEffect, useRef, useState } from 'react'
import type { InterviewFeedback, InterviewQuestion, InterviewRubric } from '../../../../backend/src/features/interview/interview-types'
import { describeInterviewError, evaluateInterviewAnswer } from '../interview.api'
import type { ConfirmedInterviewAnswer } from './useTranscriptEditor'

interface EvaluationInput {
  answer: ConfirmedInterviewAnswer | null
  question: InterviewQuestion | null
  rubric: InterviewRubric | null
  onFeedback: (feedback: InterviewFeedback) => boolean
}

export function useInterviewEvaluation(input: EvaluationInput) {
  const key = input.answer && input.question && input.rubric ? JSON.stringify([
    input.answer.attempt_id, input.answer.transcript_version, input.question.question_id,
    input.question.question_version, input.rubric.rubric_id, input.rubric.rubric_version,
  ]) : null
  const [state, setState] = useState<{ key: string | null; loading: boolean; error: string | null }>({ key: null, loading: false, error: null })
  const latest = useRef({ ...input, key })
  latest.current = { ...input, key }
  const pending = useRef<{ controller: AbortController; key: string } | null>(null)

  useEffect(() => () => {
    pending.current?.controller.abort()
    pending.current = null
  }, [key])

  const analyze = useCallback(async () => {
    const { answer, question, rubric, key: requestKey } = latest.current
    if (!answer || !question || !rubric || !requestKey || pending.current) return
    const request = { controller: new AbortController(), key: requestKey }
    pending.current = request
    setState({ key: requestKey, loading: true, error: null })
    const current = () => pending.current === request && !request.controller.signal.aborted && latest.current.key === requestKey
    try {
      const feedback = await evaluateInterviewAnswer(answer, question, rubric, request.controller.signal)
      if (current()) latest.current.onFeedback(feedback)
    } catch (error) {
      if (current()) setState({ key: requestKey, loading: false, error: describeInterviewError(error).message })
    } finally {
      if (current()) setState(previous => ({ ...previous, loading: false }))
      if (pending.current === request) pending.current = null
    }
  }, [])

  return { analyze, loading: state.key === key && state.loading, error: state.key === key ? state.error : null }
}
