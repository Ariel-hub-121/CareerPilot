import { createHash } from 'node:crypto'
import { TableClient } from '@azure/data-tables'

export class SpeechRateLimitError extends Error {
  constructor(readonly retryAfter: number) { super('Speech token request limit reached') }
}

let client: TableClient | undefined
let ready: Promise<unknown> | undefined

function status(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'statusCode' in error
    ? Number(error.statusCode) : undefined
}

async function table() {
  if (!client) {
    const connection = process.env.SPEECH_RATE_LIMIT_STORAGE_CONNECTION_STRING?.trim()
      || process.env.AzureWebJobsStorage?.trim()
    if (!connection) throw new Error('Speech token rate-limit storage is not configured')
    client = TableClient.fromConnectionString(connection, 'SpeechTokenLimits', {
      retryOptions: { maxRetries: 2 },
      allowInsecureConnection: connection.includes('UseDevelopmentStorage=true'),
    })
  }
  const current = client
  ready ??= current.createTable().catch(error => {
    if (status(error) !== 409) { ready = undefined; throw error }
  })
  await ready
  return current
}

interface Counter {
  minute: number
  minuteCount: number
  day: number
  dayCount: number
}

/** ETag 條件更新：多個 Functions 程序共用限制，競爭或儲存失敗時不發 Token。 */
async function consume(rowKey: string, perMinute: number, perDay: number) {
  const store = await table()
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now()
    const minute = Math.floor(now / 60_000)
    const day = Math.floor(now / 86_400_000)
    let previous: Awaited<ReturnType<typeof store.getEntity<Counter>>> | undefined
    try { previous = await store.getEntity<Counter>('speech-token', rowKey) }
    catch (error) { if (status(error) !== 404) throw error }
    const minuteCount = previous?.minute === minute ? previous.minuteCount : 0
    const dayCount = previous?.day === day ? previous.dayCount : 0
    if (minuteCount >= perMinute) throw new SpeechRateLimitError(Math.ceil(((minute + 1) * 60_000 - now) / 1000))
    if (dayCount >= perDay) throw new SpeechRateLimitError(Math.ceil(((day + 1) * 86_400_000 - now) / 1000))
    const entity = { partitionKey: 'speech-token', rowKey, minute, minuteCount: minuteCount + 1, day, dayCount: dayCount + 1 }
    try {
      if (previous) {
        if (!previous.etag) throw new Error('Rate-limit ETag missing')
        await store.updateEntity(entity, 'Replace', { etag: previous.etag })
      } else await store.createEntity(entity)
      return
    } catch (error) {
      if (![409, 412].includes(status(error) ?? 0)) throw error
    }
  }
  throw new SpeechRateLimitError(2)
}

export async function checkSpeechRateLimit(uid: string) {
  // 全站限制也計入已驗證但超過個人配額的請求。
  await consume('global', 100, 1000)
  await consume(createHash('sha256').update(uid).digest('hex'), 3, 50)
}
