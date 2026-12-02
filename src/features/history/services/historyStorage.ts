import type { ExploreAnalysisResult } from '../../explore/types'
import type { InternshipJob, JobMatchEvaluation } from '../../jobs/types'

export interface ExplorationHistoryRecord {
  id: string
  savedAt: string
  result: ExploreAnalysisResult
}

export interface FavoriteJobRecord {
  jobId: string
  savedAt: string
  evaluation: JobMatchEvaluation
  job?: InternshipJob
  extractedSkills?: string[]
  customSourceUrl?: string
}

export interface InterviewHistoryRecord {
  id: string
  savedAt: string
  questionTitle: string
  transcript: string
  score?: number
  feedbackSummary?: string
}

export interface UserHistoryData {
  explorations: ExplorationHistoryRecord[]
  favorites: FavoriteJobRecord[]
  interviews: InterviewHistoryRecord[]
}

const STORAGE_PREFIX = 'careerpilot_history_v1_'
const MAX_RECORDS = 30
export const HISTORY_UPDATED_EVENT = 'careerpilot:history-updated'

function getStorageKey(uid: string): string {
  return `${STORAGE_PREFIX}${uid.trim()}`
}

function createEmptyHistory(): UserHistoryData {
  return {
    explorations: [],
    favorites: [],
    interviews: [],
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function emitHistoryUpdated(uid: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(HISTORY_UPDATED_EVENT, { detail: { uid } }),
  )
}

/** 讀取指定使用者的完整歷程資料 */
export function loadUserHistory(uid: string | null | undefined): UserHistoryData {
  if (!uid?.trim()) return createEmptyHistory()
  try {
    const raw = localStorage.getItem(getStorageKey(uid))
    if (!raw) return createEmptyHistory()
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return createEmptyHistory()

    return {
      explorations: Array.isArray(parsed.explorations)
        ? (parsed.explorations as ExplorationHistoryRecord[])
        : [],
      favorites: Array.isArray(parsed.favorites)
        ? (parsed.favorites as FavoriteJobRecord[])
        : [],
      interviews: Array.isArray(parsed.interviews)
        ? (parsed.interviews as InterviewHistoryRecord[])
        : [],
    }
  } catch {
    return createEmptyHistory()
  }
}

function writeUserHistory(uid: string, data: UserHistoryData): void {
  if (!uid.trim()) return
  try {
    localStorage.setItem(getStorageKey(uid), JSON.stringify(data))
    emitHistoryUpdated(uid)
  } catch {
    // 忽略無痕模式或儲存空間限制錯誤
  }
}

/** 寫入 F1 探索報告紀錄（若最新一筆內容相同則更新時間，避免重複累積） */
export function saveExplorationToHistory(
  uid: string | null | undefined,
  result: ExploreAnalysisResult,
): void {
  if (!uid?.trim()) return
  const current = loadUserHistory(uid)
  const now = new Date().toISOString()
  const fingerprint = JSON.stringify({
    headline: result.headline,
    recommendedRoles: result.recommendedRoles,
    hardSkills: result.hardSkills,
    resumeBullets: result.resumeBullets,
  })

  const existingIndex = current.explorations.findIndex((item) => {
    const itemFingerprint = JSON.stringify({
      headline: item.result.headline,
      recommendedRoles: item.result.recommendedRoles,
      hardSkills: item.result.hardSkills,
      resumeBullets: item.result.resumeBullets,
    })
    return itemFingerprint === fingerprint
  })

  let nextExplorations: ExplorationHistoryRecord[]
  if (existingIndex >= 0) {
    const updated: ExplorationHistoryRecord = {
      ...current.explorations[existingIndex],
      savedAt: now,
      result,
    }
    nextExplorations = [
      updated,
      ...current.explorations.filter((_, idx) => idx !== existingIndex),
    ]
  } else {
    const newRecord: ExplorationHistoryRecord = {
      id: `exp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      savedAt: now,
      result,
    }
    nextExplorations = [newRecord, ...current.explorations].slice(0, MAX_RECORDS)
  }

  writeUserHistory(uid, {
    ...current,
    explorations: nextExplorations,
  })
}

export function removeExplorationFromHistory(
  uid: string | null | undefined,
  id: string,
): void {
  if (!uid?.trim()) return
  const current = loadUserHistory(uid)
  writeUserHistory(uid, {
    ...current,
    explorations: current.explorations.filter((item) => item.id !== id),
  })
}

/** 檢查某筆職缺是否已被該帳號收藏 */
export function isJobFavorited(
  uid: string | null | undefined,
  jobId: string,
): boolean {
  if (!uid?.trim()) return false
  const current = loadUserHistory(uid)
  return current.favorites.some((item) => item.jobId === jobId)
}

/** 切換職缺收藏狀態（回傳 true 代表已加入收藏，false 代表已取消收藏） */
export function toggleFavoriteJob(
  uid: string | null | undefined,
  item: Omit<FavoriteJobRecord, 'savedAt'>,
): boolean {
  if (!uid?.trim()) return false
  const current = loadUserHistory(uid)
  const exists = current.favorites.some((fav) => fav.jobId === item.jobId)

  if (exists) {
    writeUserHistory(uid, {
      ...current,
      favorites: current.favorites.filter((fav) => fav.jobId !== item.jobId),
    })
    return false
  }

  const newFavorite: FavoriteJobRecord = {
    ...item,
    savedAt: new Date().toISOString(),
  }
  writeUserHistory(uid, {
    ...current,
    favorites: [newFavorite, ...current.favorites].slice(0, MAX_RECORDS),
  })
  return true
}

export function removeFavoriteJob(
  uid: string | null | undefined,
  jobId: string,
): void {
  if (!uid?.trim()) return
  const current = loadUserHistory(uid)
  writeUserHistory(uid, {
    ...current,
    favorites: current.favorites.filter((fav) => fav.jobId !== jobId),
  })
}

/** 寫入 F3 模擬面試紀錄（預留給面試完成時呼叫） */
export function saveInterviewToHistory(
  uid: string | null | undefined,
  item: Omit<InterviewHistoryRecord, 'id' | 'savedAt'>,
): void {
  if (!uid?.trim()) return
  const current = loadUserHistory(uid)
  const newRecord: InterviewHistoryRecord = {
    ...item,
    id: `int_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    savedAt: new Date().toISOString(),
  }
  writeUserHistory(uid, {
    ...current,
    interviews: [newRecord, ...current.interviews].slice(0, MAX_RECORDS),
  })
}

export function removeInterviewFromHistory(
  uid: string | null | undefined,
  id: string,
): void {
  if (!uid?.trim()) return
  const current = loadUserHistory(uid)
  writeUserHistory(uid, {
    ...current,
    interviews: current.interviews.filter((item) => item.id !== id),
  })
}