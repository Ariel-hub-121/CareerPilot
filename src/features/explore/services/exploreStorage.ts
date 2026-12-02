import { saveExplorationToHistory } from '../../history/services/historyStorage'
import { CORE_QUESTIONS, QUESTIONS } from '../data/questions'
import type {
  ExploreAnalysisResult,
  ExploreEditingState,
  ExploreStage,
  ExploreState,
} from '../types'
import {
  isRecord,
  parseAnalysisResult,
  parseAnswer,
  parseAnswers,
} from './exploreSchema'

const USER_STORAGE_PREFIX = 'ncu_intern_explore_state_v2_uid_'
const GUEST_STORAGE_KEY = 'ncu_intern_explore_state_v2_guest'
/** 舊版資料（含未區分帳號的 v2 共用鍵）無法安全歸屬給特定帳號，讀取時一併清除 */
const LEGACY_STORAGE_KEYS = [
  'ncu_intern_explore_state_v1',
  'ncu_intern_explore_state_v2',
]
const SCHEMA_VERSION = 2

function getStorageKey(uid?: string | null): string {
  const normalized = uid?.trim()
  return normalized ? `${USER_STORAGE_PREFIX}${normalized}` : GUEST_STORAGE_KEY
}

export function createInitialState(): ExploreState {
  return {
    stage: 'intro',
    step: 0,
    activeQuestionIds: CORE_QUESTIONS.map((q) => q.id),
    answers: {},
    analysisResult: null,
    editing: null,
  }
}

function toStage(value: unknown): ExploreStage {
  return value === 'questions' ||
    value === 'summary' ||
    value === 'analyzing' ||
    value === 'error'
    ? value
    : 'intro'
}

function toStep(value: unknown, lastStep: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return 0
  return Math.min(Math.max(value, 0), Math.max(lastStep, 0))
}

function parseEditing(
  value: unknown,
  activeQuestionIds: string[],
  step: number,
): ExploreEditingState | null {
  if (!isRecord(value)) return null
  const questionId = value.questionId
  if (typeof questionId !== 'string') return null
  // 必須真的停在那一題，否則這份修改狀態已經對不上畫面
  if (activeQuestionIds[step] !== questionId) return null

  if (value.backup === null) return { questionId, backup: null }
  const backup = parseAnswer(value.backup)
  if (!backup || backup.questionId !== questionId) return null
  return { questionId, backup }
}

/** 把讀到的內容整理成安全的狀態；整份不合法就回傳 null */
function normalizeState(parsed: unknown): ExploreState | null {
  if (!isRecord(parsed) || parsed.schemaVersion !== SCHEMA_VERSION) return null

  const knownIds = new Set(QUESTIONS.map((q) => q.id))
  const savedIds = Array.isArray(parsed.activeQuestionIds)
    ? parsed.activeQuestionIds.filter(
        (id): id is string => typeof id === 'string' && knownIds.has(id),
      )
    : []
  const uniqueIds = [...new Set(savedIds)]
  const activeQuestionIds =
    uniqueIds.length > 0 ? uniqueIds : CORE_QUESTIONS.map((q) => q.id)

  const answers = parseAnswers(parsed.answers)
  const analysisResult: ExploreAnalysisResult | null =
    parsed.analysisResult == null
      ? null
      : parseAnalysisResult(parsed.analysisResult)
  const step = toStep(parsed.step, activeQuestionIds.length - 1)

  // 分析中與錯誤畫面無法在重新整理後延續：有報告就回報告，沒有就回問答
  let stage = toStage(parsed.stage)
  if (stage === 'analyzing' || stage === 'error') {
    stage = analysisResult ? 'summary' : 'questions'
  }
  if (stage === 'summary' && !analysisResult) stage = 'questions'

  const editing =
    stage === 'questions'
      ? parseEditing(parsed.editing, activeQuestionIds, step)
      : null

  return { stage, step, activeQuestionIds, answers, analysisResult, editing }
}

export function loadExploreState(uid?: string | null): ExploreState {
  try {
    for (const key of LEGACY_STORAGE_KEYS) localStorage.removeItem(key)
    const raw = localStorage.getItem(getStorageKey(uid))
    if (!raw) return createInitialState()
    return normalizeState(JSON.parse(raw)) ?? createInitialState()
  } catch {
    // 無痕模式、儲存空間被停用或內容損毀：當作全新開始
    return createInitialState()
  }
}

export function saveExploreState(
  state: ExploreState,
  uid?: string | null,
): void {
  try {
    localStorage.setItem(
      getStorageKey(uid),
      JSON.stringify({ schemaVersion: SCHEMA_VERSION, ...state }),
    )
  } catch {
    // 忽略無痕模式或儲存空間限制錯誤
  }
}

export function clearExploreState(uid?: string | null): void {
  try {
    localStorage.removeItem(getStorageKey(uid))
  } catch {
    // 忽略
  }
}

/** 給 F2 使用：讀取指定帳號（或訪客）已完成的分析結果，沒有（或尚未完成）時回傳 null */
export function loadSavedAnalysis(
  uid?: string | null,
): ExploreAnalysisResult | null {
  return loadExploreState(uid).analysisResult
}

/** 將該帳號目前已完成的 F1 探索報告同步寫入該帳號的歷程清單（僅讀本人暫存，不跨帳號） */
export function syncSavedExploreToUserHistory(
  uid: string | null | undefined,
): void {
  if (!uid?.trim()) return
  const currentResult = loadSavedAnalysis(uid)
  if (currentResult) {
    saveExplorationToHistory(uid, currentResult)
  }
}