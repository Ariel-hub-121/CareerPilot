export class SpeechServiceError extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

export interface SpeechToken {
  token: string
  region: string
  expires_at: string
}

/** Key 只用於後端換取短效 Token，不回傳也不記錄 Key。 */
export async function issueSpeechToken(): Promise<SpeechToken> {
  const key = process.env.AZURE_SPEECH_KEY?.trim()
  const region = process.env.AZURE_SPEECH_REGION?.trim()
  if (!key || !region || !/^[a-z][a-z0-9]{1,63}$/.test(region)) {
    throw new SpeechServiceError('SPEECH_NOT_CONFIGURED', '後端尚未正確設定 Azure Speech Key 與 Region。')
  }
  const issuedAt = Date.now()
  let token: string
  try {
    const response = await fetch(`https://${region}.api.cognitive.microsoft.com/sts/v1.0/issueToken`, {
      method: 'POST',
      headers: { 'Ocp-Apim-Subscription-Key': key, 'Content-Type': 'application/x-www-form-urlencoded' },
      body: '',
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    if (!response.ok) {
      throw new SpeechServiceError('SPEECH_TOKEN_FAILED', 'Azure Speech 授權失敗，請確認後端金鑰、Region 與資源狀態。')
    }
    // 讀取回應本文也可能逾時；一併轉成不包含 Azure 原始內容的錯誤。
    token = (await response.text()).trim()
  } catch (error) {
    if (error instanceof SpeechServiceError) throw error
    throw new SpeechServiceError('SPEECH_UNAVAILABLE', '無法連線至 Azure Speech，請稍後再試。')
  }
  if (!token) throw new SpeechServiceError('SPEECH_TOKEN_FAILED', 'Azure Speech 未回傳有效授權。')
  return { token, region, expires_at: new Date(issuedAt + 600_000).toISOString() }
}
