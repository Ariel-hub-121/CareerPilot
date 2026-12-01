import { useCallback, useEffect, useRef, useState } from 'react'

export type RecorderStatus = 'idle' | 'requesting' | 'recording' | 'stopping' | 'ready' | 'error'
export interface RecordingStart {
  attemptId: string
  startedAt: number
}
export interface LocalRecording extends RecordingStart {
  blob: Blob
  url: string
  mimeType: string
  durationSeconds: number
}
interface RecorderOptions {
  /** 可在開始錄音前準備 Speech；傳入同一條麥克風串流。 */
  prepare?: (stream: MediaStream, signal: AbortSignal) => Promise<void>
  onStart?: (recording: RecordingStart) => void
  onStop?: () => void
  onCancel?: () => void
}
interface Session {
  controller: AbortController
  stream: MediaStream | null
  recorder: MediaRecorder | null
  stopped: boolean
  stoppedAt: number | null
  finishStart: (started: boolean) => void
}

function release(session: Session) {
  session.stream?.getTracks().forEach(track => {
    track.onended = null
    track.stop()
  })
}

function recorderError(error: unknown): string {
  const name = error instanceof Error ? error.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return '請允許此網站使用麥克風，並透過 localhost 或 HTTPS 開啟頁面。'
  if (name === 'NotFoundError') return '找不到麥克風，請確認裝置已連接。'
  if (name === 'NotReadableError') return '無法讀取麥克風，請確認裝置可用，或關閉其他使用麥克風的程式。'
  return error instanceof Error ? error.message : '錄音失敗，請重新嘗試。'
}

export function useRecorder(options: RecorderOptions = {}) {
  const [status, setStatus] = useState<RecorderStatus>('idle')
  const [recording, setRecording] = useState<LocalRecording | null>(null)
  const [attemptId, setAttemptId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const callbacks = useRef(options)
  callbacks.current = options
  const sessionRef = useRef<Session | null>(null)
  const recordingRef = useRef<LocalRecording | null>(null)
  const mounted = useRef(true)

  const isActive = useCallback(() => sessionRef.current !== null, [])

  const stop = useCallback(() => {
    const session = sessionRef.current
    if (!session || session.stopped || !session.recorder) return
    session.stopped = true
    session.stoppedAt = Date.now()
    setStatus('stopping')
    callbacks.current.onStop?.()
    if (session.recorder.state !== 'inactive') session.recorder.stop()
    release(session)
  }, [])

  const cancel = useCallback(() => {
    const session = sessionRef.current
    sessionRef.current = null
    if (session) {
      session.controller.abort()
      if (session.recorder) {
        session.recorder.onstart = null
        session.recorder.ondataavailable = null
        session.recorder.onstop = null
        session.recorder.onerror = null
        if (session.recorder.state !== 'inactive') session.recorder.stop()
      }
      release(session)
      session.finishStart(false)
    }
    if (mounted.current) callbacks.current.onCancel?.()
    if (mounted.current) setStatus(recordingRef.current ? 'ready' : 'idle')
  }, [])

  const reset = useCallback(() => {
    cancel()
    if (recordingRef.current) URL.revokeObjectURL(recordingRef.current.url)
    recordingRef.current = null
    setRecording(null)
    setAttemptId(null)
    setError(null)
    setStatus('idle')
  }, [cancel])

  const start = useCallback(async (): Promise<boolean> => {
    if (sessionRef.current) return false
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('此瀏覽器不支援錄音，請使用新版 Chrome、Edge 或 Safari，並透過 localhost 或 HTTPS 開啟。')
      setStatus('error')
      return false
    }

    let resolveStart!: (started: boolean) => void
    const started = new Promise<boolean>(resolve => { resolveStart = resolve })
    const session: Session = {
      controller: new AbortController(), stream: null, recorder: null,
      stopped: false, stoppedAt: null, finishStart: resolveStart,
    }
    sessionRef.current = session
    const current = () => mounted.current && sessionRef.current === session
    setStatus('requesting')
    setError(null)

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      session.stream = stream
      if (!current()) { release(session); return false }
      await callbacks.current.prepare?.(stream, session.controller.signal)
      if (!current()) { release(session); return false }

      const mimeType = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm']
        .find(type => MediaRecorder.isTypeSupported(type))
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined)
      session.recorder = recorder
      const chunks: Blob[] = []
      let info: RecordingStart | null = null
      let failed = false

      recorder.onstart = () => {
        if (!current()) return
        if (recordingRef.current) URL.revokeObjectURL(recordingRef.current.url)
        recordingRef.current = null
        setRecording(null)
        info = { attemptId: crypto.randomUUID(), startedAt: Date.now() }
        setAttemptId(info.attemptId)
        setStatus('recording')
        callbacks.current.onStart?.(info)
        resolveStart(true)
      }
      recorder.ondataavailable = event => {
        if (current() && event.data.size > 0) chunks.push(event.data)
      }
      recorder.onerror = () => {
        if (!current()) return
        failed = true
        setError('錄音發生錯誤，請檢查麥克風後重新錄音。')
        resolveStart(false)
        if (!session.stopped) {
          session.stopped = true
          callbacks.current.onStop?.()
        }
        release(session)
      }
      recorder.onstop = () => {
        release(session)
        if (!current()) return
        session.stoppedAt ??= Date.now()
        sessionRef.current = null
        resolveStart(false)
        if (!session.stopped) callbacks.current.onStop?.()
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || chunks[0]?.type || mimeType || '' })
          if (!info || blob.size === 0 || failed) {
            setStatus('error')
            if (!failed) setError('沒有取得可播放的錄音資料，請重新錄音。')
            return
          }
          const asset: LocalRecording = {
            ...info, blob, url: URL.createObjectURL(blob), mimeType: blob.type,
            durationSeconds: Math.max(0, (session.stoppedAt - info.startedAt) / 1000),
          }
          recordingRef.current = asset
          setRecording(asset)
          setStatus('ready')
        } catch {
          setError('無法建立錄音回放，請重新錄音。')
          setStatus('error')
        }
      }
      stream.getTracks().forEach(track => {
        track.onended = () => {
          if (!current()) return
          setError('麥克風已中斷，錄音已停止。')
          stop()
        }
      })
      recorder.start(250)
      return await started
    } catch (cause) {
      release(session)
      if (!current()) return false
      sessionRef.current = null
      session.controller.abort()
      callbacks.current.onCancel?.()
      setError(recorderError(cause))
      setStatus('error')
      resolveStart(false)
      return false
    }
  }, [stop])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      cancel()
      if (recordingRef.current) URL.revokeObjectURL(recordingRef.current.url)
      recordingRef.current = null
    }
  }, [cancel])

  return {
    status, recording, attemptId, error, start, stop, cancel, reset, isActive,
    isBusy: status === 'requesting' || status === 'recording' || status === 'stopping',
  }
}
