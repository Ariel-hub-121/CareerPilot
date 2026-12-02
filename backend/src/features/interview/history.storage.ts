import { TableClient, odata } from '@azure/data-tables'
import { BlobServiceClient } from '@azure/storage-blob'

const TABLE_NAME = 'InterviewHistory'
const CONTAINER_NAME = 'interview-audio'
const AUDIO_RETENTION_DAYS = 30

function getConnectionString(): string {
  const conn =
    process.env.HISTORY_STORAGE_CONNECTION_STRING?.trim() ||
    process.env.AzureWebJobsStorage?.trim()
  if (!conn) throw new Error('Storage connection string is not configured')
  return conn
}

let tableClient: TableClient | undefined
let tableReady: Promise<unknown> | undefined

async function getTable(): Promise<TableClient> {
  if (!tableClient) {
    const conn = getConnectionString()
    tableClient = TableClient.fromConnectionString(conn, TABLE_NAME, {
      allowInsecureConnection: conn.includes('UseDevelopmentStorage=true'),
    })
  }
  tableReady ??= tableClient.createTable().catch((err: { statusCode?: number }) => {
    if (err?.statusCode !== 409) {
      tableReady = undefined
      throw err
    }
  })
  await tableReady
  return tableClient
}

async function getAudioContainer() {
  const service = BlobServiceClient.fromConnectionString(getConnectionString())
  const container = service.getContainerClient(CONTAINER_NAME)
  // 不傳 access 參數 = 預設 Private（完全私有）
  await container.createIfNotExists()
  return container
}

// 1. 儲存文字紀錄（拆成多個 JSON 欄位避免超過 Table 單欄 64KB 上限）
export async function saveInterviewRecord(uid: string, record: {
  attempt_id: string
  selection_mode: 'manual' | 'random'
  selected_seconds: 60 | 120
  input_source: 'speech' | 'typed'
  recording_duration_seconds: number | null
  question_snapshot: unknown
  transcript: { raw_text: string | null; confirmed_text: string; version: string }
  feedback: unknown
  audio_consent_version?: string | null
}) {
  const table = await getTable()
  const now = new Date().toISOString()

  await table.upsertEntity({
    partitionKey: uid,
    rowKey: record.attempt_id,
    ownerUid: uid,
    attemptId: record.attempt_id,
    selectionMode: record.selection_mode,
    selectedSeconds: record.selected_seconds,
    inputSource: record.input_source,
    // Table 不允許 undefined，無錄音用 -1 或空字串，讀出時轉回 null
    recordingDurationSeconds: record.recording_duration_seconds ?? -1,
    questionSnapshotJson: JSON.stringify(record.question_snapshot),
    transcriptJson: JSON.stringify(record.transcript),
    feedbackJson: JSON.stringify(record.feedback),
    audioStatus: 'not_saved',
    audioBlobPath: '',
    audioMimeType: '',
    audioConsentVersion: record.audio_consent_version ?? '',
    audioExpiresAt: '',
    createdAt: now,
    updatedAt: now,
  }, 'Merge')
}

// 2. 列出本人紀錄（天然 UID 隔離）
export async function listInterviewRecords(uid: string) {
  const table = await getTable()
  const items: Array<Record<string, unknown>> = []
  const iter = table.listEntities({
    queryOptions: { filter: odata`PartitionKey eq ${uid}` },
  })

  for await (const entity of iter) {
    const expiresAt = String(entity.audioExpiresAt || '')
    const isExpired = expiresAt !== '' && Date.now() > Date.parse(expiresAt)
    items.push({
      owner_uid: entity.ownerUid,
      attempt_id: entity.attemptId,
      selection_mode: entity.selectionMode,
      selected_seconds: entity.selectedSeconds,
      input_source: entity.inputSource,
      recording_duration_seconds:
        Number(entity.recordingDurationSeconds) >= 0
          ? Number(entity.recordingDurationSeconds)
          : null,
      question_snapshot: JSON.parse(String(entity.questionSnapshotJson)),
      transcript: JSON.parse(String(entity.transcriptJson)),
      feedback: JSON.parse(String(entity.feedbackJson)),
      audio: {
        audio_status: isExpired && entity.audioStatus === 'saved' ? 'expired' : entity.audioStatus,
        mime_type: entity.audioMimeType || null,
        expires_at: expiresAt || null,
      },
      created_at: entity.createdAt,
      updated_at: entity.updatedAt,
    })
  }

  return items.sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
}

// 3. 上傳同意保存的錄音檔（私有 Blob）
export async function saveInterviewAudio(
  uid: string,
  attemptId: string,
  buffer: Buffer,
  mimeType: string,
  consentVersion: string,
) {
  const table = await getTable()
  // 先確認該筆紀錄屬於本人
  await table.getEntity(uid, attemptId)

  const container = await getAudioContainer()
  const blobPath = `${uid}/${attemptId}.audio`
  const blockBlob = container.getBlockBlobClient(blobPath)
  await blockBlob.uploadData(buffer, {
    blobHTTPHeaders: { blobContentType: mimeType },
  })

  const now = new Date()
  const expiresAt = new Date(now.getTime() + AUDIO_RETENTION_DAYS * 86_400_000).toISOString()

  await table.updateEntity({
    partitionKey: uid,
    rowKey: attemptId,
    audioStatus: 'saved',
    audioBlobPath: blobPath,
    audioMimeType: mimeType,
    audioConsentVersion: consentVersion,
    audioConsentedAt: now.toISOString(),
    audioExpiresAt: expiresAt,
    updatedAt: now.toISOString(),
  }, 'Merge')

  return { audio_status: 'saved', expires_at: expiresAt }
}

// 4. 讀取本人錄音（驗證未過期後回傳 Buffer 與 MIME）
export async function readInterviewAudio(uid: string, attemptId: string) {
  const table = await getTable()
  const entity = await table.getEntity(uid, attemptId)
  const blobPath = String(entity.audioBlobPath || '')
  const expiresAt = String(entity.audioExpiresAt || '')

  if (!blobPath || entity.audioStatus !== 'saved') return null
  if (expiresAt && Date.now() > Date.parse(expiresAt)) return 'expired' as const

  const container = await getAudioContainer()
  const blob = container.getBlockBlobClient(blobPath)
  if (!(await blob.exists())) return 'expired' as const

  return {
    buffer: await blob.downloadToBuffer(),
    mimeType: String(entity.audioMimeType || 'audio/webm'),
  }
}

// 5. 刪除單筆紀錄（連同私有音檔一起清掉）
export async function deleteInterviewRecord(uid: string, attemptId: string) {
  const table = await getTable()
  const container = await getAudioContainer()
  await container.getBlockBlobClient(`${uid}/${attemptId}.audio`).deleteIfExists()
  try {
    await table.deleteEntity(uid, attemptId)
  } catch (err: unknown) {
    if ((err as { statusCode?: number })?.statusCode !== 404) throw err
  }
}