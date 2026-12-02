import { Mic, RotateCcw, Square, X } from 'lucide-react'
import type { useRecorder } from '../hooks/useRecorder'

interface Props {
  recorder: ReturnType<typeof useRecorder>
  secondsLeft: number
  disabled: boolean
  onStart: () => void
}

export function AudioRecorder({ recorder, secondsLeft, disabled, onStart }: Props) {
  const messages = {
    idle: '準備好後按開始錄音；成功開始收音才會倒數。',
    requesting: '正在等待麥克風權限或準備語音服務，尚未開始倒數。',
    recording: '正在錄音，時間到會自動停止。',
    stopping: '正在整理錄音資料…',
    ready: '錄音完成，可以試聽或重新錄音。',
    error: '錄音尚未成功完成，請查看提示後重試。',
  }
  return <div className="recording-controls">
    <div className="timer" role="timer" aria-label={`剩餘 ${secondsLeft} 秒`}>
      {String(Math.floor(secondsLeft / 60)).padStart(2, '0')}<span>:</span>{String(secondsLeft % 60).padStart(2, '0')}
    </div>
    <p className="small muted" role="status">{messages[recorder.status]}</p>
    {recorder.error && <p role="alert">{recorder.error}</p>}
    {recorder.status === 'recording' ? (
      <button type="button" className="button primary wide" onClick={recorder.stop}><Square size={17} />停止錄音</button>
    ) : recorder.status === 'requesting' ? (
      <button type="button" className="button login-button wide" onClick={recorder.cancel}><X size={17} />取消準備</button>
    ) : (
      <button type="button" className="button primary wide" disabled={disabled || recorder.isBusy} onClick={onStart}>
        {recorder.recording ? <RotateCcw size={17} /> : <Mic size={17} />}
        {recorder.recording ? '重新錄音' : '開始錄音'}
      </button>
    )}
    {recorder.recording && <div className="recording-playback">
      <label htmlFor="interview-audio">本次錄音試聽</label>
      <audio id="interview-audio" key={recorder.recording.attemptId} src={recorder.recording.url} controls preload="metadata" />
      <p className="small muted">錄音長度約 {Math.round(recorder.recording.durationSeconds)} 秒；{Math.ceil(recorder.recording.blob.size / 1024)} KB。</p>
    </div>}
    {recorder.attemptId && <p className="small muted recording-id">錄音回合 ID：{recorder.attemptId}</p>}
  </div>
}
