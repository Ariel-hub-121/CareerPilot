import { apiRequest, ApiError } from './api'

interface SpeechToken {
  token: string
  region: string
  expires_at: string
}
export interface SpeechSession {
  stop: () => Promise<void>
  dispose: () => void
}
interface SpeechCallbacks {
  onPartial: (text: string) => void
  /** 一個音訊片段的識別鍵，不能只用可能跨句共用的 SDK resultId。 */
  onFinal: (segmentKey: string, text: string, durationTicks: number) => void
  onFailure: (message: string) => void
}

async function fetchSpeechToken(signal: AbortSignal): Promise<SpeechToken> {
  let idToken: string | undefined
  try {
    const { auth, getIdToken } = await import('../features/auth/auth')
    if (auth.currentUser) idToken = await getIdToken()
  } catch {
    // Firebase 未設定時以訪客身分換取語音授權
  }
  signal.throwIfAborted()
  const result = await apiRequest<unknown>('speech/token', { method: 'POST', signal }, idToken)
  signal.throwIfAborted()
  if (typeof result !== 'object' || result === null
    || !('token' in result) || typeof result.token !== 'string' || !result.token.trim()
    || !('region' in result) || typeof result.region !== 'string' || !/^[a-z][a-z0-9]{1,63}$/.test(result.region)
    || !('expires_at' in result) || typeof result.expires_at !== 'string'
    || !(Date.parse(result.expires_at) > Date.now() + 150_000)) {
    throw new Error('語音服務回傳的授權無效，請稍後再試。')
  }
  return { token: result.token, region: result.region, expires_at: result.expires_at }
}

/** 使用短效 Token 與傳入串流的副本，避免再要求一次麥克風權限。 */
export async function startSpeechRecognition(
  source: MediaStream,
  signal: AbortSignal,
  callbacks: SpeechCallbacks,
): Promise<SpeechSession> {
  const [token, sdk] = await Promise.all([
    fetchSpeechToken(signal), import('microsoft-cognitiveservices-speech-sdk'),
  ])
  signal.throwIfAborted()
  sdk.Recognizer.enableTelemetry(false)
  const stream = source.clone()
  let audio: InstanceType<typeof sdk.AudioConfig> | undefined
  let recognizer: InstanceType<typeof sdk.SpeechRecognizer> | undefined
  let config: ReturnType<typeof sdk.SpeechConfig.fromAuthorizationToken> | undefined
  let disposed = false
  let stopping = false
  let stopPromise: Promise<void> | undefined
  let failStart: ((error: Error) => void) | undefined
  let failStop: ((error: Error) => void) | undefined

  const dispose = () => {
    if (disposed) return
    disposed = true
    signal.removeEventListener('abort', abort)
    // 先停止所有串流副本；即使 SDK 關閉較慢也不會繼續收音。
    stream.getTracks().forEach(track => track.stop())
    try { recognizer?.close(undefined, () => undefined) } catch { /* 已關閉 */ }
    try { audio?.close() } catch { /* 已關閉 */ }
    config?.close()
  }
  const abort = () => {
    const error = new DOMException('語音辨識已取消。', 'AbortError')
    failStart?.(error)
    failStop?.(error)
    dispose()
  }
  const failure = (message: string) => {
    if (disposed) return
    failStart?.(new Error(message))
    failStop?.(new Error(message))
    callbacks.onFailure(message)
    dispose()
  }

  try {
    config = sdk.SpeechConfig.fromAuthorizationToken(token.token, token.region)
    config.speechRecognitionLanguage = 'zh-TW'
    audio = sdk.AudioConfig.fromStreamInput(stream)
    recognizer = new sdk.SpeechRecognizer(config, audio)
    recognizer.recognizing = (_sender, event) => {
      if (!disposed) callbacks.onPartial(event.result.text)
    }
    recognizer.recognized = (_sender, event) => {
      if (!disposed && event.result.reason === sdk.ResultReason.RecognizedSpeech && event.result.text.trim()) {
        // SDK 以 requestId 填入 resultId，同一次連續辨識可能回傳多個片段。
        // 加入音訊起點與長度，只去除同一片段的重送，不漏掉後續句或重複說出的話。
        const { resultId, offset, duration } = event.result
        const segmentKey = JSON.stringify([resultId, offset, duration])
        callbacks.onPartial('')
        callbacks.onFinal(segmentKey, event.result.text.trim(), duration)
      }
    }
    recognizer.canceled = (_sender, event) => {
      // 正常停止可能先收到 EndOfStream；仍須等 stop 回呼，收齊最後的 recognized。
      if (stopping && event.reason === sdk.CancellationReason.EndOfStream
        && event.errorCode === sdk.CancellationErrorCode.NoError) return
      failure('語音辨識中斷；目前已收到的文字仍保留，請檢查網路及 Azure Speech 設定。')
    }
    recognizer.sessionStopped = () => {
      if (!stopping) failure('語音連線提早結束；請檢查已收到的文字，必要時重新錄音。')
    }
    signal.addEventListener('abort', abort, { once: true })
    signal.throwIfAborted()
    const current = recognizer
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('語音辨識啟動逾時，請檢查網路後重試。')), 15_000)
      failStart = error => { clearTimeout(timer); reject(error) }
      current.startContinuousRecognitionAsync(
        () => { clearTimeout(timer); resolve() },
        () => { clearTimeout(timer); reject(new Error('無法啟動語音辨識，請檢查 Azure Speech 授權與網路。')) },
      )
    })
    failStart = undefined
    signal.throwIfAborted()
    if (disposed) throw new Error('語音辨識已中斷，請重新錄音。')
    return {
      dispose,
      stop() {
        if (stopPromise) return stopPromise
        if (disposed) return Promise.resolve()
        stopping = true
        stream.getTracks().forEach(track => track.stop())
        stopPromise = new Promise<void>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error('語音辨識收尾逾時，逐字稿可能不完整，請確認內容。')), 8000)
          failStop = error => { clearTimeout(timer); reject(error) }
          current.stopContinuousRecognitionAsync(
            () => { clearTimeout(timer); resolve() },
            () => { clearTimeout(timer); reject(new Error('語音辨識收尾失敗，請確認逐字稿是否完整。')) },
          )
        }).finally(dispose)
        return stopPromise
      },
    }
  } catch (error) {
    dispose()
    throw error
  }
}

export function speechErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message
  return error instanceof Error ? error.message : '語音辨識失敗，請稍後再試。'
}
