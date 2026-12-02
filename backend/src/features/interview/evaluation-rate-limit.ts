import { createHash } from 'node:crypto'
import { TableClient } from '@azure/data-tables'

export class EvaluationRateLimitError extends Error {
  constructor(readonly retryAfter: number) { super('Interview evaluation quota reached') }
}

let client: TableClient | undefined
let ready: Promise<unknown> | undefined
const status = (error: unknown) => typeof error === 'object' && error !== null && 'statusCode' in error ? Number(error.statusCode) : undefined

async function table() {
  if (!client) {
    const connection = process.env.INTERVIEW_RATE_LIMIT_STORAGE_CONNECTION_STRING?.trim() || process.env.AzureWebJobsStorage?.trim()
    if (!connection) throw new Error('Interview rate-limit storage is not configured')
    client = TableClient.fromConnectionString(connection, 'InterviewEvaluationLimits', {
      retryOptions: { maxRetries: 2 }, allowInsecureConnection: connection.includes('UseDevelopmentStorage=true'),
    })
  }
  ready ??= client.createTable().catch(error => { if (status(error) !== 409) { ready = undefined; throw error } })
  await ready
  return client
}

interface Counter { minute: number; minuteCount: number; day: number; dayCount: number }

async function consume(rowKey: string, perMinute: number, perDay: number) {
  const store = await table()
  for (let attempt = 0; attempt < 5; attempt++) {
    const now = Date.now(), minute = Math.floor(now / 60_000), day = Math.floor(now / 86_400_000)
    let previous: Awaited<ReturnType<typeof store.getEntity<Counter>>> | undefined
    try { previous = await store.getEntity<Counter>('interview', rowKey) }
    catch (error) { if (status(error) !== 404) throw error }
    const minuteCount = previous?.minute === minute ? previous.minuteCount : 0
    const dayCount = previous?.day === day ? previous.dayCount : 0
    if (minuteCount >= perMinute) throw new EvaluationRateLimitError(Math.ceil(((minute + 1) * 60_000 - now) / 1000))
    if (dayCount >= perDay) throw new EvaluationRateLimitError(Math.ceil(((day + 1) * 86_400_000 - now) / 1000))
    const entity = { partitionKey: 'interview', rowKey, minute, minuteCount: minuteCount + 1, day, dayCount: dayCount + 1 }
    try {
      if (previous) {
        if (!previous.etag) throw new Error('Rate-limit ETag missing')
        await store.updateEntity(entity, 'Replace', { etag: previous.etag })
      } else await store.createEntity(entity)
      return
    } catch (error) { if (![409, 412].includes(status(error) ?? 0)) throw error }
  }
  throw new EvaluationRateLimitError(2)
}

/** 與 Speech 分開計額，不因取得面試回饋消耗錄音授權次數。 */
export async function checkEvaluationRateLimit(uid: string) {
  await consume('global', 30, 300)
  await consume(createHash('sha256').update(uid).digest('hex'), 3, 50)
}
