import { randomInt } from 'node:crypto'
import {
  getPublishedInterviewCatalog,
  loadInterviewBank,
} from './interview-bank.js'
import type {
  DrawQuestionResponse,
  GetInterviewCatalogResponse,
  InterviewQuestion,
  InterviewRubric,
  InterviewType,
  InterviewTypeId,
} from './interview-types.js'

export type QuestionPickerErrorCode =
  | 'INTERVIEW_TYPE_NOT_FOUND'
  | 'INTERVIEW_QUESTION_NOT_FOUND'
  | 'INTERVIEW_RUBRIC_NOT_FOUND'
  | 'INTERVIEW_INVALID_ANSWERED_IDS'
  | 'INTERVIEW_ROUND_EXHAUSTED'

export class QuestionPickerError extends Error {
  constructor(
    readonly code: QuestionPickerErrorCode,
    message: string,
  ) {
    super(message)
    this.name = 'QuestionPickerError'
  }
}

/** 載入並確認題庫已發布。 */
async function loadCatalog(): Promise<GetInterviewCatalogResponse> {
  const bank = await loadInterviewBank()
  return getPublishedInterviewCatalog(bank)
}

function requireType(
  catalog: GetInterviewCatalogResponse,
  typeId: InterviewTypeId,
): InterviewType {
  const type = catalog.types.find(item => item.type_id === typeId)

  if (!type) {
    throw new QuestionPickerError(
      'INTERVIEW_TYPE_NOT_FOUND',
      '找不到指定的面試題型。',
    )
  }

  return type
}

/** 排除本輪已回答的題目，不修改原始題庫。 */
function remainingQuestions(
  catalog: GetInterviewCatalogResponse,
  answeredQuestionIds: readonly string[],
): readonly InterviewQuestion[] {
  if (
    !Array.isArray(answeredQuestionIds) ||
    answeredQuestionIds.some(
      id =>
        typeof id !== 'string' ||
        id.trim().length === 0 ||
        id !== id.trim(),
    )
  ) {
    throw new QuestionPickerError(
      'INTERVIEW_INVALID_ANSWERED_IDS',
      '已回答題目必須是非空 ID 字串陣列。',
    )
  }

  const answered = new Set(answeredQuestionIds)

  return catalog.questions.filter(
    question => !answered.has(question.question_id),
  )
}

/** 從候選清單等機率抽一個項目，可用於題型或題目。 */
function pickRandom<T>(candidates: readonly T[]): T {
  if (candidates.length === 0) {
    throw new QuestionPickerError(
      'INTERVIEW_ROUND_EXHAUSTED',
      '本輪已沒有符合條件的可抽題目，請重新開啟一輪。',
    )
  }

  return candidates[randomInt(candidates.length)]!
}

/** 題目與規準使用同一次載入的資料，避免版本混用。 */
function makeResponse(
  catalog: GetInterviewCatalogResponse,
  question: InterviewQuestion,
): DrawQuestionResponse {
  const type = requireType(catalog, question.type_id)

  const rubric = catalog.rubrics.find(
    item =>
      item.rubric_id === question.rubric_id &&
      item.rubric_version === question.rubric_version,
  )

  if (!rubric) {
    throw new QuestionPickerError(
      'INTERVIEW_RUBRIC_NOT_FOUND',
      '找不到題目對應版本的評分規準。',
    )
  }

  return { question, type, rubric }
}

/** 1. 取得至少有一道已發布題目的可使用題型。 */
export async function getInterviewTypes(): Promise<
  readonly InterviewType[]
> {
  const catalog = await loadCatalog()

  const availableIds = new Set(
    catalog.questions.map(question => question.type_id),
  )

  return catalog.types.filter(type =>
    availableIds.has(type.type_id),
  )
}

/** 2. 取得指定題型題目，並排除本輪已回答的 ID。 */
export async function getQuestionsByType(
  typeId: InterviewTypeId,
  answeredQuestionIds: readonly string[] = [],
): Promise<readonly InterviewQuestion[]> {
  const catalog = await loadCatalog()
  requireType(catalog, typeId)

  return remainingQuestions(catalog, answeredQuestionIds)
    .filter(question => question.type_id === typeId)
}

/** 3. 依 ID 與版本取得題目，不自動改取其他版本。 */
export async function getQuestionById(
  questionId: string,
  questionVersion: string,
): Promise<InterviewQuestion> {
  const catalog = await loadCatalog()

  const question = catalog.questions.find(
    item =>
      item.question_id === questionId &&
      item.question_version === questionVersion,
  )

  if (!question) {
    throw new QuestionPickerError(
      'INTERVIEW_QUESTION_NOT_FOUND',
      '找不到指定 ID 與版本的面試題目。',
    )
  }

  return question
}

/** 4. 取得指定 ID 與版本的評分規準。 */
export async function getRubricById(
  rubricId: string,
  rubricVersion: string,
): Promise<InterviewRubric> {
  const catalog = await loadCatalog()

  const rubric = catalog.rubrics.find(
    item =>
      item.rubric_id === rubricId &&
      item.rubric_version === rubricVersion,
  )

  if (!rubric) {
    throw new QuestionPickerError(
      'INTERVIEW_RUBRIC_NOT_FOUND',
      '找不到指定 ID 與版本的評分規準。',
    )
  }

  return rubric
}

/** 5. 指定題型，從該題型剩餘候選題目等機率抽一題。 */
export async function drawQuestion(
  typeId: InterviewTypeId,
  answeredQuestionIds: readonly string[] = [],
): Promise<DrawQuestionResponse> {
  const catalog = await loadCatalog()
  requireType(catalog, typeId)

  const candidates = remainingQuestions(
    catalog,
    answeredQuestionIds,
  ).filter(question => question.type_id === typeId)

  return makeResponse(catalog, pickRandom(candidates))
}

/** 6. 先等機率抽可用題型，再從該題型等機率抽一題。 */
export async function drawRandomQuestion(
  answeredQuestionIds: readonly string[] = [],
): Promise<DrawQuestionResponse> {
  const catalog = await loadCatalog()

  const candidates = remainingQuestions(
    catalog,
    answeredQuestionIds,
  )

  const availableIds = new Set(
    candidates.map(question => question.type_id),
  )

  const availableTypes = catalog.types.filter(type =>
    availableIds.has(type.type_id),
  )

  const selectedType = pickRandom(availableTypes)

  const typeCandidates = candidates.filter(
    question => question.type_id === selectedType.type_id,
  )

  return makeResponse(catalog, pickRandom(typeCandidates))
}