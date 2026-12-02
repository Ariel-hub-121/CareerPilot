import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type {
  GetInterviewCatalogResponse,
  InterviewQuestion,
  InterviewRubric,
  InterviewType,
  InterviewTypeId,
  RubricCriterion,
} from './interview-types.js'

/** 合併題庫的發布清單；版本對照必須與資料逐筆一致。 */
export interface InterviewBankRelease {
  schema_version: 1
  bank_version: string
  status: 'draft' | 'published'
  question_versions: Readonly<Record<string, string>>
  rubric_versions: Readonly<Record<string, string>>
  reviewed_by: string | null
  reviewed_at: string | null
}

/** 來源註記只保留提供者的紀錄，載入器不會自行宣稱已查證。 */
export interface InterviewBankSource {
  source_id: string
  title: string
  url: string | null
  verification?: string
  scope?: string
  checked_on?: string
  reuse_permission?: string
  question_ids?: readonly string[]
}

/** 單一 interview-bank.json 的五個區塊。 */
export interface InterviewBank extends GetInterviewCatalogResponse {
  release: InterviewBankRelease
  sources: readonly InterviewBankSource[]
}

export type InterviewBankErrorCode =
  | 'INTERVIEW_BANK_FILE_NOT_FOUND'
  | 'INTERVIEW_BANK_READ_FAILED'
  | 'INTERVIEW_BANK_INVALID_JSON'
  | 'INTERVIEW_BANK_INVALID'
  | 'INTERVIEW_BANK_NOT_PUBLISHED'

export class InterviewBankError extends Error {
  constructor(
    readonly code: InterviewBankErrorCode,
    message: string,
    readonly path?: string,
  ) {
    super(message)
    this.name = 'InterviewBankError'
  }
}

// 由模組位置解析，與啟動指令的工作目錄無關。
// tsc 將 src/data 的 JSON 複製至 dist/data，讓編譯後使用相同相對路徑。
export const DEFAULT_INTERVIEW_BANK_PATH = resolve(
  __dirname, '../../data/interview-bank.json',
)

const TYPE_IDS: Record<InterviewTypeId, true> = {
  personal: true,
  motivation: true,
  behavior: true,
  situational: true,
  technical: true,
  career_planning: true,
}

function invalid(path: string, message: string): never {
  throw new InterviewBankError('INTERVIEW_BANK_INVALID', `${path}: ${message}`, path)
}

function object(value: unknown, path: string, allowedKeys?: readonly string[]): Record<string, unknown> {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    invalid(path, '必須是物件。')
  }
  const result = value as Record<string, unknown>
  if (allowedKeys) {
    for (const key of Object.keys(result)) {
      if (!allowedKeys.includes(key)) invalid(`${path}.${key}`, '不支援的欄位。')
    }
  }
  return result
}

function array(value: unknown, path: string, nonEmpty = false): unknown[] {
  if (!Array.isArray(value)) invalid(path, '必須是陣列。')
  if (nonEmpty && value.length === 0) invalid(path, '不可為空陣列。')
  return value
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) invalid(path, '必須是非空字串。')
  return value
}

function identifier(value: unknown, path: string): string {
  const result = text(value, path)
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(result)) {
    invalid(path, 'ID 只能包含英數字、點、底線與連字號，並須以英數字開頭。')
  }
  return result
}

function nullableText(value: unknown, path: string): string | null {
  return value === null ? null : text(value, path)
}

function boolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') invalid(path, '必須是 boolean。')
  return value
}

function typeId(value: unknown, path: string): InterviewTypeId {
  if (typeof value !== 'string' || !Object.hasOwn(TYPE_IDS, value)) invalid(path, '不是已定義的面試題型 ID。')
  return value as InterviewTypeId
}

function versionMap(value: unknown, path: string): Record<string, string> {
  const entries = Object.entries(object(value, path)).map(([id, version]) => [
    identifier(id, `${path}.${id}`), text(version, `${path}.${id}`),
  ])
  return Object.fromEntries(entries)
}

function parseRelease(value: unknown): InterviewBankRelease {
  const path = '$.release'
  const row = object(value, path, [
    'schema_version', 'bank_version', 'status', 'question_versions',
    'rubric_versions', 'reviewed_by', 'reviewed_at',
  ])
  if (row.schema_version !== 1) invalid(`${path}.schema_version`, '目前只支援數字 1。')
  if (row.status !== 'draft' && row.status !== 'published') invalid(`${path}.status`, '必須是 draft 或 published。')
  const reviewedAt = nullableText(row.reviewed_at, `${path}.reviewed_at`)
  if (reviewedAt !== null && (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(reviewedAt)
    || !Number.isFinite(Date.parse(reviewedAt))
  )) invalid(`${path}.reviewed_at`, '必須是含時區的 ISO 8601 時間。')
  const release: InterviewBankRelease = {
    schema_version: 1,
    bank_version: text(row.bank_version, `${path}.bank_version`),
    status: row.status,
    question_versions: versionMap(row.question_versions, `${path}.question_versions`),
    rubric_versions: versionMap(row.rubric_versions, `${path}.rubric_versions`),
    reviewed_by: nullableText(row.reviewed_by, `${path}.reviewed_by`),
    reviewed_at: reviewedAt,
  }
  if ((release.reviewed_by === null) !== (release.reviewed_at === null)) {
    invalid(path, 'reviewed_by 與 reviewed_at 必須一起填寫或一起為 null。')
  }
  return release
}

function parseType(value: unknown, path: string): InterviewType {
  const row = object(value, path, ['type_id', 'name', 'description', 'rubric_id', 'rubric_version'])
  return {
    type_id: typeId(row.type_id, `${path}.type_id`),
    name: text(row.name, `${path}.name`),
    description: text(row.description, `${path}.description`),
    rubric_id: identifier(row.rubric_id, `${path}.rubric_id`),
    rubric_version: text(row.rubric_version, `${path}.rubric_version`),
  }
}

function parseCriterion(value: unknown, path: string): RubricCriterion {
  const row = object(value, path, ['criterion_id', 'name', 'description', 'levels'])
  const levels = object(row.levels, `${path}.levels`, ['0', '1', '2', '3'])
  return {
    criterion_id: identifier(row.criterion_id, `${path}.criterion_id`),
    name: text(row.name, `${path}.name`),
    description: text(row.description, `${path}.description`),
    levels: {
      '0': text(levels['0'], `${path}.levels.0`),
      '1': text(levels['1'], `${path}.levels.1`),
      '2': text(levels['2'], `${path}.levels.2`),
      '3': text(levels['3'], `${path}.levels.3`),
    },
  }
}

function parseRubric(value: unknown, path: string): InterviewRubric {
  const row = object(value, path, ['rubric_id', 'rubric_version', 'type_ids', 'star_applicable', 'criteria'])
  return {
    rubric_id: identifier(row.rubric_id, `${path}.rubric_id`),
    rubric_version: text(row.rubric_version, `${path}.rubric_version`),
    type_ids: array(row.type_ids, `${path}.type_ids`, true).map((id, i) => typeId(id, `${path}.type_ids[${i}]`)),
    star_applicable: boolean(row.star_applicable, `${path}.star_applicable`),
    criteria: array(row.criteria, `${path}.criteria`, true).map((entry, i) => parseCriterion(entry, `${path}.criteria[${i}]`)),
  }
}

function parseQuestion(value: unknown, path: string): InterviewQuestion {
  const row = object(value, path, [
    'question_id', 'question_version', 'type_id', 'text',
    'rubric_id', 'rubric_version', 'evaluation_focus',
  ])
  const question: InterviewQuestion = {
    question_id: identifier(row.question_id, `${path}.question_id`),
    question_version: text(row.question_version, `${path}.question_version`),
    type_id: typeId(row.type_id, `${path}.type_id`),
    text: text(row.text, `${path}.text`),
    rubric_id: identifier(row.rubric_id, `${path}.rubric_id`),
    rubric_version: text(row.rubric_version, `${path}.rubric_version`),
  }
  if (Object.hasOwn(row, 'evaluation_focus')) {
    question.evaluation_focus = array(row.evaluation_focus, `${path}.evaluation_focus`).map((entry, i) => {
      const focusPath = `${path}.evaluation_focus[${i}]`
      const focus = object(entry, focusPath, ['id', 'description'])
      return { id: identifier(focus.id, `${focusPath}.id`), description: text(focus.description, `${focusPath}.description`) }
    })
    indexUnique(question.evaluation_focus, focus => focus.id, `${path}.evaluation_focus`)
  }
  return question
}

function parseSource(value: unknown, path: string): InterviewBankSource {
  const notes = ['verification', 'scope', 'checked_on', 'reuse_permission'] as const
  const row = object(value, path, ['source_id', 'title', 'url', 'question_ids', ...notes])
  const url = nullableText(row.url, `${path}.url`)
  if (url !== null) {
    let parsed: URL
    try { parsed = new URL(url) } catch { invalid(`${path}.url`, '必須是完整的 HTTP 或 HTTPS 網址，或 null。') }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') invalid(`${path}.url`, '只接受 HTTP 或 HTTPS 網址。')
  }
  const source: InterviewBankSource = {
    source_id: identifier(row.source_id, `${path}.source_id`),
    title: text(row.title, `${path}.title`),
    url,
  }
  for (const key of notes) {
    if (Object.hasOwn(row, key)) source[key] = text(row[key], `${path}.${key}`)
  }
  if (Object.hasOwn(row, 'question_ids')) {
    source.question_ids = array(row.question_ids, `${path}.question_ids`).map((id, i) => identifier(id, `${path}.question_ids[${i}]`))
    indexUnique(source.question_ids, id => id, `${path}.question_ids`)
  }
  return source
}

function indexUnique<T>(items: readonly T[], idOf: (item: T) => string, path: string): Map<string, T> {
  const result = new Map<string, T>()
  items.forEach((item, i) => {
    const id = idOf(item)
    if (result.has(id)) invalid(`${path}[${i}]`, `ID 重複：${id}。`)
    result.set(id, item)
  })
  return result
}

function checkVersions<T>(
  items: readonly T[],
  idOf: (item: T) => string,
  versionOf: (item: T) => string,
  versions: Readonly<Record<string, string>>,
  path: string,
): void {
  const actual = new Map(items.map(item => [idOf(item), versionOf(item)]))
  for (const [id, version] of actual) {
    if (!Object.hasOwn(versions, id) || versions[id] !== version) invalid(`${path}.${id}`, '發布清單缺少此 ID，或版本與資料不一致。')
  }
  for (const id of Object.keys(versions)) {
    if (!actual.has(id)) invalid(`${path}.${id}`, '發布清單引用不存在的 ID。')
  }
}

function checkReferences(bank: InterviewBank): void {
  const types = indexUnique(bank.types, row => row.type_id, '$.types')
  const rubrics = indexUnique(bank.rubrics, row => row.rubric_id, '$.rubrics')
  const questions = indexUnique(bank.questions, row => row.question_id, '$.questions')
  indexUnique(bank.sources, row => row.source_id, '$.sources')

  bank.rubrics.forEach((rubric, i) => {
    const path = `$.rubrics[${i}]`
    indexUnique(rubric.criteria, row => row.criterion_id, `${path}.criteria`)
    indexUnique(rubric.type_ids, id => id, `${path}.type_ids`)
    rubric.type_ids.forEach(id => {
      if (!types.has(id)) invalid(`${path}.type_ids`, `題型 ${id} 未在 types 定義。`)
      if (rubric.star_applicable !== (id === 'behavior')) invalid(`${path}.star_applicable`, '只有行為題可以使用 STAR，行為題也必須使用 STAR。')
    })
  })
  bank.types.forEach((type, i) => {
    const rubric = rubrics.get(type.rubric_id)
    if (!rubric || rubric.rubric_version !== type.rubric_version || !rubric.type_ids.includes(type.type_id)) {
      invalid(`$.types[${i}]`, '對應規準不存在、版本不符，或不適用此題型。')
    }
  })
  bank.questions.forEach((question, i) => {
    const type = types.get(question.type_id)
    if (!type) invalid(`$.questions[${i}].type_id`, '題型未在 types 定義。')
    if (question.rubric_id !== type.rubric_id || question.rubric_version !== type.rubric_version) {
      invalid(`$.questions[${i}]`, '題目的規準 ID／版本與題型定義不一致。')
    }
  })
  bank.sources.forEach((source, i) => {
    for (const id of source.question_ids ?? []) {
      if (!questions.has(id)) invalid(`$.sources[${i}].question_ids`, `引用不存在的題目 ${id}。`)
    }
  })
  checkVersions(bank.questions, row => row.question_id, row => row.question_version, bank.release.question_versions, '$.release.question_versions')
  checkVersions(bank.rubrics, row => row.rubric_id, row => row.rubric_version, bank.release.rubric_versions, '$.release.rubric_versions')

  if (bank.release.status === 'published') {
    if (bank.release.reviewed_by === null || bank.release.reviewed_at === null) invalid('$.release', '正式發布前必須填入人工審查者與審查時間。')
    if (bank.sources.length === 0) invalid('$.sources', '正式發布前須提供來源／原創說明。')
  }
}

function freeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

/** 驗證未知資料並回傳獨立、不可變的題庫；不修改輸入、不自動發布。 */
export function validateInterviewBank(value: unknown): InterviewBank {
  if (Array.isArray(value)) {
    invalid('$', '目前是舊版題目陣列；請先轉換成包含 release、sources、types、rubrics、questions 的合併題庫。criteria 應轉為 evaluation_focus，不能當成正式規準。')
  }
  const root = object(value, '$', ['release', 'sources', 'types', 'rubrics', 'questions'])
  const bank: InterviewBank = {
    release: parseRelease(root.release),
    sources: array(root.sources, '$.sources').map((row, i) => parseSource(row, `$.sources[${i}]`)),
    types: array(root.types, '$.types', true).map((row, i) => parseType(row, `$.types[${i}]`)),
    rubrics: array(root.rubrics, '$.rubrics', true).map((row, i) => parseRubric(row, `$.rubrics[${i}]`)),
    questions: array(root.questions, '$.questions', true).map((row, i) => parseQuestion(row, `$.questions[${i}]`)),
  }
  checkReferences(bank)
  return freeze(bank)
}

/** 載入標準 JSON（允許 UTF-8 BOM）；草稿可驗證，但不能交給正式抽題。 */
export async function loadInterviewBank(filePath = DEFAULT_INTERVIEW_BANK_PATH): Promise<InterviewBank> {
  let content: string
  try {
    content = await readFile(filePath, 'utf8')
  } catch (error) {
    const missing = typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
    throw new InterviewBankError(
      missing ? 'INTERVIEW_BANK_FILE_NOT_FOUND' : 'INTERVIEW_BANK_READ_FAILED',
      missing ? '找不到合併題庫。請建立 backend/src/data/interview-bank.json 後重新編譯，或傳入題庫路徑。' : '無法讀取面試題庫。',
      filePath,
    )
  }
  let value: unknown
  try {
    value = JSON.parse(content.replace(/^\uFEFF/, ''))
  } catch {
    throw new InterviewBankError('INTERVIEW_BANK_INVALID_JSON', '題庫必須是有效的標準 JSON，不可包含註解或尾端逗號。', filePath)
  }
  return validateInterviewBank(value)
}

/** 正式查題／抽題的入口；草稿不可用，也不回傳內部審查與來源註記。 */
export function getPublishedInterviewCatalog(bank: InterviewBank): GetInterviewCatalogResponse {
  const validated = validateInterviewBank(bank)
  if (validated.release.status !== 'published') {
    throw new InterviewBankError('INTERVIEW_BANK_NOT_PUBLISHED', '題庫尚未正式發布，不可用於正式查題或抽題。')
  }
  return freeze({ types: validated.types, questions: validated.questions, rubrics: validated.rubrics })
}
