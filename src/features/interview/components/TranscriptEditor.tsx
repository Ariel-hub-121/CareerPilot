import type { InterviewFeedback, InterviewTranscript } from '../../../../backend/src/features/interview/interview-types'

interface Props {
  transcript: InterviewTranscript | null
  disabled: boolean
  feedbackStatus?: InterviewFeedback['status'] | null
  onChange: (value: string) => void
  onConfirm: () => void
}

export function TranscriptEditor({ transcript, disabled, feedbackStatus, onChange, onConfirm }: Props) {
  const text = transcript?.draft_text ?? ''
  const confirmed = transcript?.status === 'confirmed'
  return <div className="transcript-editor">
    <label htmlFor="interview-answer">回答文字／逐字稿</label>
    <textarea
      id="interview-answer" rows={8} value={text} disabled={disabled}
      aria-describedby="transcript-status interview-answer-note"
      placeholder="可以直接輸入回答，或在錄音結束後校正辨識文字。確認內容後，才能進行 AI 分析。"
      onChange={event => onChange(event.target.value)}
    />
    {transcript?.raw_text !== null && transcript?.raw_text !== undefined && <details className="transcript-original">
      <summary>查看語音原始辨識稿（唯讀）</summary>
      <p className="small muted">校正內容不會修改這份原始稿。</p>
      <pre>{transcript.raw_text || '尚未收到辨識文字。'}</pre>
    </details>}
    <div className="transcript-actions">
      <button type="button" className="button primary" onClick={onConfirm}
        disabled={disabled || !text.trim() || confirmed}>
        {confirmed ? '已確認回答內容' : '確認回答內容'}
      </button>
      <p id="transcript-status" className="small muted" role="status">
        {confirmed ? '內容已確認；若再修改，需重新確認。'
          : text.trim() ? '內容尚未確認，請校正後按「確認回答內容」。'
            : '請輸入回答，或錄音後校正逐字稿。'}
      </p>
    </div>
    {feedbackStatus === 'stale' && <p role="status">先前 AI 回饋待更新，請重新確認內容後再分析。</p>}
    <p id="interview-answer-note" className="small muted">
      回答、錄音與本輪紀錄只暫存在此頁面；離開或重新整理後會清除。
    </p>
  </div>
}
