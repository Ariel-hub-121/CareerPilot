import { createHash, randomBytes } from 'node:crypto'
import { TableClient, odata } from '@azure/data-tables'

const EXPLORATIONS_TABLE = 'ExplorationHistory'
const FAVORITES_TABLE = 'FavoriteJobs'
const MAX_EXPLORATION_RECORDS = 30
const MAX_FAVORITE_RECORDS = 50

export interface ExplorationResultPayload {
  headline: string
  recommendedRoles: string[]
  hardSkills: string[]
  softSkills: string[]
  resumeBullets: string[]
  preferences: {
    primaryGoal: string
    workStyle: string
    dealBreakers: string[]
  }
  analysisMode: 'live_ai' | 'prewritten_demo'
}

export interface ExplorationHistoryRecord {
  id: string
  savedAt: string
  result: ExplorationResultPayload
}

export interface FavoriteJobPayload {
  jobId: string
  evaluation: Record<string, unknown>
  job?: Record<string, unknown>
  extractedSkills?: string[]
  customSourceUrl?: string
}

export interface FavoriteJobRecord extends FavoriteJobPayload {
  savedAt: string
}

export interface HistoryStorage {
  listExplorations(uid: string): Promise<ExplorationHistoryRecord[]>
  saveExploration(
    uid: string,
    result: ExplorationResultPayload,
  ): Promise<ExplorationHistoryRecord>
  deleteExploration(uid: string, recordId: string): Promise<void>
  listFavorites(uid: string): Promise<FavoriteJobRecord[]>
  saveFavorite(
    uid: string,
    item: FavoriteJobPayload,
  ): Promise<FavoriteJobRecord>
  deleteFavorite(uid: string, jobId: string): Promise<void>
}

function getConnectionString(): string {
  const conn =
    process.env.HISTORY_STORAGE_CONNECTION_STRING?.trim() ||
    process.env.AzureWebJobsStorage?.trim()
  if (!conn) throw new Error('Storage connection string is not configured')
  return conn
}

function statusCode(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'statusCode' in error
    ? Number((error as { statusCode?: unknown }).statusCode)
    : undefined
}

export function hashFavoriteRowKey(jobId: string): string {
  return createHash('sha256').update(jobId).digest('hex')
}

export function buildExplorationFingerprint(
  result: ExplorationResultPayload,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify({
        headline: result.headline,
        recommendedRoles: result.recommendedRoles,
        hardSkills: result.hardSkills,
        resumeBullets: result.resumeBullets,
      }),
    )
    .digest('hex')
}

let explorationsTable: TableClient | undefined
let explorationsReady: Promise<unknown> | undefined
let favoritesTable: TableClient | undefined
let favoritesReady: Promise<unknown> | undefined

async function getExplorationsTable(): Promise<TableClient> {
  if (!explorationsTable) {
    const conn = getConnectionString()
    explorationsTable = TableClient.fromConnectionString(
      conn,
      EXPLORATIONS_TABLE,
      {
        allowInsecureConnection: conn.includes('UseDevelopmentStorage=true'),
      },
    )
  }
  explorationsReady ??= explorationsTable.createTable().catch((err) => {
    if (statusCode(err) !== 409) {
      explorationsReady = undefined
      throw err
    }
  })
  await explorationsReady
  return explorationsTable
}

async function getFavoritesTable(): Promise<TableClient> {
  if (!favoritesTable) {
    const conn = getConnectionString()
    favoritesTable = TableClient.fromConnectionString(conn, FAVORITES_TABLE, {
      allowInsecureConnection: conn.includes('UseDevelopmentStorage=true'),
    })
  }
  favoritesReady ??= favoritesTable.createTable().catch((err) => {
    if (statusCode(err) !== 409) {
      favoritesReady = undefined
      throw err
    }
  })
  await favoritesReady
  return favoritesTable
}

export async function listExplorationRecords(
  uid: string,
): Promise<ExplorationHistoryRecord[]> {
  const table = await getExplorationsTable()
  const items: ExplorationHistoryRecord[] = []
  const iter = table.listEntities({
    queryOptions: { filter: odata`PartitionKey eq ${uid}` },
  })

  for await (const entity of iter) {
    try {
      const result = JSON.parse(
        String(entity.resultJson),
      ) as ExplorationResultPayload
      items.push({
        id: String(entity.recordId || entity.rowKey),
        savedAt: String(entity.savedAt || entity.updatedAt || ''),
        result,
      })
    } catch {
      // 忽略損毀資料列，避免影響其餘紀錄
    }
  }

  return items.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

export async function saveExplorationRecord(
  uid: string,
  result: ExplorationResultPayload,
): Promise<ExplorationHistoryRecord> {
  const table = await getExplorationsTable()
  const now = new Date().toISOString()
  const fingerprint = buildExplorationFingerprint(result)

  const existing: Array<{ rowKey: string; savedAt: string; fingerprint: string }> = []
  const iter = table.listEntities({
    queryOptions: { filter: odata`PartitionKey eq ${uid}` },
  })
  for await (const entity of iter) {
    existing.push({
      rowKey: String(entity.rowKey),
      savedAt: String(entity.savedAt || ''),
      fingerprint: String(entity.fingerprint || ''),
    })
  }

  const matched = existing.find((item) => item.fingerprint === fingerprint)
  const recordId =
    matched?.rowKey ??
    `exp_${Date.now()}_${randomBytes(3).toString('hex')}`

  await table.upsertEntity(
    {
      partitionKey: uid,
      rowKey: recordId,
      ownerUid: uid,
      recordId,
      fingerprint,
      resultJson: JSON.stringify(result),
      savedAt: now,
      updatedAt: now,
    },
    'Replace',
  )

  if (!matched && existing.length >= MAX_EXPLORATION_RECORDS) {
    const sorted = [...existing].sort((a, b) =>
      b.savedAt.localeCompare(a.savedAt),
    )
    const toDelete = sorted.slice(MAX_EXPLORATION_RECORDS - 1)
    for (const old of toDelete) {
      try {
        await table.deleteEntity(uid, old.rowKey)
      } catch (err) {
        if (statusCode(err) !== 404) throw err
      }
    }
  }

  return { id: recordId, savedAt: now, result }
}

export async function deleteExplorationRecord(
  uid: string,
  recordId: string,
): Promise<void> {
  const table = await getExplorationsTable()
  try {
    await table.deleteEntity(uid, recordId)
  } catch (err) {
    if (statusCode(err) !== 404) throw err
  }
}

export async function listFavoriteJobRecords(
  uid: string,
): Promise<FavoriteJobRecord[]> {
  const table = await getFavoritesTable()
  const items: FavoriteJobRecord[] = []
  const iter = table.listEntities({
    queryOptions: { filter: odata`PartitionKey eq ${uid}` },
  })

  for await (const entity of iter) {
    try {
      const evaluation = JSON.parse(
        String(entity.evaluationJson),
      ) as Record<string, unknown>
      const job = entity.jobJson
        ? (JSON.parse(String(entity.jobJson)) as Record<string, unknown>)
        : undefined
      const extractedSkills = entity.extractedSkillsJson
        ? (JSON.parse(String(entity.extractedSkillsJson)) as string[])
        : undefined
      const customSourceUrl = entity.customSourceUrl
        ? String(entity.customSourceUrl)
        : undefined

      items.push({
        jobId: String(entity.jobId),
        savedAt: String(entity.savedAt || ''),
        evaluation,
        ...(job ? { job } : {}),
        ...(extractedSkills ? { extractedSkills } : {}),
        ...(customSourceUrl ? { customSourceUrl } : {}),
      })
    } catch {
      // 忽略損毀資料列
    }
  }

  return items.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

export async function saveFavoriteJobRecord(
  uid: string,
  item: FavoriteJobPayload,
): Promise<FavoriteJobRecord> {
  const table = await getFavoritesTable()
  const now = new Date().toISOString()
  const rowKey = hashFavoriteRowKey(item.jobId)

  await table.upsertEntity(
    {
      partitionKey: uid,
      rowKey,
      ownerUid: uid,
      jobId: item.jobId,
      evaluationJson: JSON.stringify(item.evaluation),
      jobJson: item.job ? JSON.stringify(item.job) : '',
      extractedSkillsJson: item.extractedSkills
        ? JSON.stringify(item.extractedSkills)
        : '',
      customSourceUrl: item.customSourceUrl ?? '',
      savedAt: now,
      updatedAt: now,
    },
    'Replace',
  )

  // 若收藏數超出上限，清理最舊的紀錄
  const all = await listFavoriteJobRecords(uid)
  if (all.length > MAX_FAVORITE_RECORDS) {
    for (const old of all.slice(MAX_FAVORITE_RECORDS)) {
      try {
        await table.deleteEntity(uid, hashFavoriteRowKey(old.jobId))
      } catch (err) {
        if (statusCode(err) !== 404) throw err
      }
    }
  }

  return {
    ...item,
    savedAt: now,
  }
}

export async function deleteFavoriteJobRecord(
  uid: string,
  jobId: string,
): Promise<void> {
  const table = await getFavoritesTable()
  try {
    await table.deleteEntity(uid, hashFavoriteRowKey(jobId))
  } catch (err) {
    if (statusCode(err) !== 404) throw err
  }
}

export const azureHistoryStorage: HistoryStorage = {
  listExplorations: listExplorationRecords,
  saveExploration: saveExplorationRecord,
  deleteExploration: deleteExplorationRecord,
  listFavorites: listFavoriteJobRecords,
  saveFavorite: saveFavoriteJobRecord,
  deleteFavorite: deleteFavoriteJobRecord,
}
