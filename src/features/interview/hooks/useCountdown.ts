import { useCallback, useEffect, useRef, useState } from 'react'

/** 依實際經過時間計算；背景頁籤恢復時立即校正。 */
export function useCountdown(duration: 60 | 120, onExpire: () => void) {
  const [secondsLeft, setSecondsLeft] = useState<number>(duration)
  const [isRunning, setIsRunning] = useState(false)
  const startedAt = useRef<number | null>(null)
  const limit = useRef<number>(duration)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const expire = useRef(onExpire)
  expire.current = onExpire

  const clearTimer = useCallback(() => {
    if (timer.current !== null) clearInterval(timer.current)
    timer.current = null
  }, [])

  const remaining = useCallback(() => startedAt.current === null ? limit.current
    : Math.max(0, Math.ceil(limit.current - (Date.now() - startedAt.current) / 1000)), [])

  const sync = useCallback(() => {
    if (startedAt.current === null) return
    const next = remaining()
    setSecondsLeft(next)
    if (next === 0) {
      startedAt.current = null
      clearTimer()
      setIsRunning(false)
      expire.current()
    }
  }, [clearTimer, remaining])

  const start = useCallback((actualStartedAt: number) => {
    clearTimer()
    limit.current = duration
    startedAt.current = actualStartedAt
    setIsRunning(true)
    sync()
    if (startedAt.current !== null) timer.current = setInterval(sync, 200)
  }, [clearTimer, duration, sync])

  const stop = useCallback(() => {
    if (startedAt.current !== null) setSecondsLeft(remaining())
    startedAt.current = null
    clearTimer()
    setIsRunning(false)
  }, [clearTimer, remaining])

  const reset = useCallback(() => {
    stop()
    limit.current = duration
    setSecondsLeft(duration)
  }, [duration, stop])

  useEffect(() => {
    if (startedAt.current === null) {
      limit.current = duration
      setSecondsLeft(duration)
    }
  }, [duration])

  useEffect(() => {
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('focus', sync)
    window.addEventListener('pageshow', sync)
    return () => {
      startedAt.current = null
      clearTimer()
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('focus', sync)
      window.removeEventListener('pageshow', sync)
    }
  }, [clearTimer, sync])

  return { secondsLeft, isRunning, start, stop, reset }
}
