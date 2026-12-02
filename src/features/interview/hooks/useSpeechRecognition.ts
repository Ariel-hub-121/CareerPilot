import { useCallback, useEffect, useRef, useState } from 'react'
import { speechErrorMessage, startSpeechRecognition, type SpeechSession } from '../../../services/speech'

type SpeechStatus = 'idle' | 'preparing' | 'listening' | 'stopping' | 'done' | 'error'
interface Run {
  controller: AbortController
  session: SpeechSession | null
  seenSegments: Set<string>
  segments: string[]
}

export function useSpeechRecognition(onFailure?: () => void) {
  const [status, setStatus] = useState<SpeechStatus>('idle')
  const [text, setText] = useState('')
  const [partial, setPartial] = useState('')
  const [error, setError] = useState<string | null>(null)
  const active = useRef<Run | null>(null)
  const failureCallback = useRef(onFailure)
  failureCallback.current = onFailure

  const cancel = useCallback(() => {
    const run = active.current
    active.current = null
    run?.controller.abort()
    run?.session?.dispose()
  }, [])

  const reset = useCallback(() => {
    cancel()
    setStatus('idle')
    setText('')
    setPartial('')
    setError(null)
  }, [cancel])

  const prepare = useCallback(async (stream: MediaStream, signal: AbortSignal) => {
    reset()
    const run: Run = { controller: new AbortController(), session: null, seenSegments: new Set(), segments: [] }
    active.current = run
    const current = () => active.current === run && !run.controller.signal.aborted
    const abort = () => { if (active.current === run) cancel() }
    signal.addEventListener('abort', abort, { once: true })
    setStatus('preparing')
    try {
      signal.throwIfAborted()
      const session = await startSpeechRecognition(stream, run.controller.signal, {
        onPartial: value => { if (current()) setPartial(value) },
        onFinal: (segmentKey, value) => {
          if (!current() || run.seenSegments.has(segmentKey)) return
          run.seenSegments.add(segmentKey)
          run.segments.push(value)
          setText(run.segments.join('\n'))
        },
        onFailure: message => {
          if (!current()) return
          setError(message)
          setPartial('')
          setStatus('error')
          cancel()
          failureCallback.current?.()
        },
      })
      if (!current()) { session.dispose(); throw new DOMException('已取消。', 'AbortError') }
      run.session = session
      setStatus('listening')
    } catch (cause) {
      if (current()) {
        setError(speechErrorMessage(cause))
        setStatus('error')
        cancel()
      }
      throw cause
    } finally {
      signal.removeEventListener('abort', abort)
    }
  }, [cancel, reset])

  const stop = useCallback(async () => {
    const run = active.current
    if (!run?.session) { cancel(); return }
    setStatus('stopping')
    try {
      await run.session.stop()
      if (active.current === run) { setStatus('done'); setPartial('') }
    } catch (cause) {
      if (active.current === run) {
        setError(speechErrorMessage(cause))
        setStatus('error')
        setPartial('')
      }
    } finally {
      if (active.current === run) cancel()
    }
  }, [cancel])

  useEffect(() => cancel, [cancel])

  return { status, text, partial, error, prepare, stop, reset, cancel,
    isBusy: status === 'preparing' || status === 'listening' || status === 'stopping' }
}
