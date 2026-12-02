import { useCallback, useRef, useState } from 'react'
import type { InterviewFeedback, InterviewTranscript } from '../../../../backend/src/features/interview/interview-types'

/** 分析只能取得確認稿，不能直接取用 Speech 原始稿或編輯中的內容。 */
export interface ConfirmedInterviewAnswer {
  transcript_id: string
  transcript_version: string
  attempt_id: string
  confirmed_text: string
}

interface EditorState {
  transcript: InterviewTranscript | null
  feedback: InterviewFeedback | null
  acceptingSpeech: boolean
}

function emptyState(): EditorState {
  return { transcript: null, feedback: null, acceptingSpeech: false }
}

function stale(feedback: InterviewFeedback | null): InterviewFeedback | null {
  return feedback ? { ...feedback, status: 'stale' } : null
}

function nextVersion(transcript: InterviewTranscript): string {
  return (BigInt(transcript.transcript_version) + 1n).toString()
}

function createTranscript(attemptId: string, source: InterviewTranscript['source']): InterviewTranscript {
  return {
    transcript_id: crypto.randomUUID(), transcript_version: '1', attempt_id: attemptId,
    source, raw_text: source === 'azure_speech' ? '' : null, draft_text: '',
    confirmed_text: null, status: 'draft', confirmed_at: null,
  }
}

function confirmedAnswer(state: EditorState): ConfirmedInterviewAnswer | null {
  const transcript = state.transcript
  if (state.acceptingSpeech || !transcript || transcript.status !== 'confirmed'
    || !transcript.confirmed_text?.trim() || transcript.confirmed_text !== transcript.draft_text) return null
  return {
    transcript_id: transcript.transcript_id,
    transcript_version: transcript.transcript_version,
    attempt_id: transcript.attempt_id,
    confirmed_text: transcript.confirmed_text,
  }
}

export function useTranscriptEditor() {
  const [state, setState] = useState<EditorState>(emptyState)
  const current = useRef(state)
  // 同一個事件內的編輯／確認也讀取最新狀態，避免舊版本被確認或接收遲到回饋。
  const update = useCallback((change: (previous: EditorState) => EditorState) => {
    const next = change(current.current)
    current.current = next
    setState(next)
    return next
  }, [])

  const reset = useCallback(() => { update(emptyState) }, [update])

  const begin = useCallback((attemptId: string, source: InterviewTranscript['source']) => {
    update(previous => ({
      transcript: createTranscript(attemptId, source),
      feedback: stale(previous.feedback), acceptingSpeech: source === 'azure_speech',
    }))
  }, [update])

  const receiveSpeech = useCallback((attemptId: string, rawText: string) => {
    update(previous => {
      const transcript = previous.transcript
      if (!previous.acceptingSpeech || !transcript || transcript.attempt_id !== attemptId
        || transcript.source !== 'azure_speech' || transcript.raw_text === rawText) return previous
      return {
        ...previous,
        transcript: {
          ...transcript, raw_text: rawText, draft_text: rawText,
          transcript_version: nextVersion(transcript), status: 'draft', confirmed_text: null, confirmed_at: null,
        },
        feedback: stale(previous.feedback),
      }
    })
  }, [update])

  const finishSpeech = useCallback((attemptId: string) => {
    update(previous => previous.transcript?.attempt_id === attemptId && previous.acceptingSpeech
      ? { ...previous, acceptingSpeech: false } : previous)
  }, [update])

  const edit = useCallback((draftText: string) => {
    update(previous => {
      if (previous.acceptingSpeech || previous.transcript?.draft_text === draftText) return previous
      if (!previous.transcript && !draftText) return previous
      const transcript = previous.transcript ?? createTranscript(crypto.randomUUID(), 'manual')
      return {
        ...previous,
        transcript: {
          ...transcript, draft_text: draftText,
          transcript_version: previous.transcript ? nextVersion(transcript) : transcript.transcript_version,
          status: 'draft', confirmed_text: null, confirmed_at: null,
        },
        feedback: stale(previous.feedback),
      }
    })
  }, [update])

  const confirm = useCallback(() => {
    const next = update(previous => {
      const transcript = previous.transcript
      if (previous.acceptingSpeech || !transcript?.draft_text.trim() || transcript.status === 'confirmed') return previous
      return {
        ...previous,
        transcript: {
          ...transcript, status: 'confirmed', confirmed_text: transcript.draft_text,
          confirmed_at: new Date().toISOString(),
        },
      }
    })
    return confirmedAnswer(next) !== null
  }, [update])

  /** 後續評估服務回傳結果時呼叫；舊回合／舊版本的非同步結果一律忽略。 */
  const acceptFeedback = useCallback((feedback: InterviewFeedback) => {
    let accepted = false
    update(previous => {
      const answer = confirmedAnswer(previous)
      if (!answer || feedback.status !== 'valid' || feedback.attempt_id !== answer.attempt_id
        || feedback.transcript_version !== answer.transcript_version) return previous
      accepted = true
      return { ...previous, feedback: { ...feedback } }
    })
    return accepted
  }, [update])

  return {
    transcript: state.transcript, feedback: state.feedback, analysisInput: confirmedAnswer(state),
    begin, receiveSpeech, finishSpeech, edit, confirm, reset, acceptFeedback,
  }
}
