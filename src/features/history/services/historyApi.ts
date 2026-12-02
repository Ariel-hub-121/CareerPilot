import { appConfig } from '../../../config/app-config'
import { ApiError, apiRequest } from '../../../services/api'
import type { ExploreAnalysisResult } from '../../explore/types'
import {
  HISTORY_UPDATED_EVENT,
  isJobFavorited as isLocalJobFavorited,
  loadUserHistory as loadLocalUserHistory,
  removeExplorationFromHistory as removeLocalExploration,
  saveExplorationToHistory as saveLocalExploration,
  toggleFavoriteJob as toggleLocalFavoriteJob,
  type ExplorationHistoryRecord,
  type FavoriteJobRecord,
} from './historyStorage'

export type { ExplorationHistoryRecord, FavoriteJobRecord }
export { HISTORY_UPDATED_EVENT }

const favoritesCache = new Map<string, FavoriteJobRecord[]>()
const favoritesInFlight = new Map<string, Promise<FavoriteJobRecord[]>>()

function isCloudEnabled(): boolean {
  return Boolean(appConfig.apiBaseUrl)
}

function emitHistoryUpdated(uid: string): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(HISTORY_UPDATED_EVENT, { detail: { uid } }),
  )
}

async function getFirebaseIdToken(): Promise<string> {
  const { auth, getIdToken } = await import('../../auth/auth')
  if (!auth.currentUser) {
    throw new ApiError(
      { code: 'AUTH_REQUIRED', message: '請先登入 Google 帳號。', retryable: false },
      401,
    )
  }
  return getIdToken()
}

export function clearHistoryClientCache(): void {
  favoritesCache.clear()
  favoritesInFlight.clear()
}

// ── 探索紀錄 API ────────────────────────────────────────────────────────────

export async function fetchExplorationHistory(
  uid: string,
  signal?: AbortSignal,
): Promise<ExplorationHistoryRecord[]> {
  if (!isCloudEnabled()) {
    return loadLocalUserHistory(uid).explorations
  }
  const token = await getFirebaseIdToken()
  signal?.throwIfAborted()
  const data = await apiRequest<{ items?: ExplorationHistoryRecord[] }>(
    'history/explorations',
    { method: 'GET', signal },
    token,
  )
  return Array.isArray(data.items) ? data.items : []
}

export async function saveExplorationHistory(
  uid: string,
  result: ExploreAnalysisResult,
): Promise<void> {
  if (!uid.trim()) return
  if (!isCloudEnabled()) {
    saveLocalExploration(uid, result)
    return
  }
  const token = await getFirebaseIdToken()
  await apiRequest(
    'history/explorations',
    {
      method: 'POST',
      body: JSON.stringify({ result }),
    },
    token,
  )
  emitHistoryUpdated(uid)
}

export async function deleteExplorationHistory(
  uid: string,
  recordId: string,
): Promise<void> {
  if (!uid.trim()) return
  if (!isCloudEnabled()) {
    removeLocalExploration(uid, recordId)
    return
  }
  const token = await getFirebaseIdToken()
  await apiRequest(
    `history/explorations/${encodeURIComponent(recordId)}`,
    { method: 'DELETE' },
    token,
  )
  emitHistoryUpdated(uid)
}

// ── 收藏職缺 API（含單帳號共用快取，避免多張卡片重複呼叫） ────────────────────

export function isFavoriteJobCached(
  uid: string | null | undefined,
  jobId: string,
): boolean {
  if (!uid?.trim()) return false
  if (!isCloudEnabled()) {
    return isLocalJobFavorited(uid, jobId)
  }
  const cached = favoritesCache.get(uid)
  return cached ? cached.some((item) => item.jobId === jobId) : false
}

export async function fetchFavoriteJobs(
  uid: string,
  options?: { force?: boolean; signal?: AbortSignal },
): Promise<FavoriteJobRecord[]> {
  if (!uid.trim()) return []
  if (!isCloudEnabled()) {
    return loadLocalUserHistory(uid).favorites
  }

  const force = options?.force ?? false
  if (!force && favoritesCache.has(uid)) {
    return favoritesCache.get(uid)!
  }

  const existing = favoritesInFlight.get(uid)
  if (!force && existing) {
    return existing
  }

  const requestPromise = (async () => {
    const token = await getFirebaseIdToken()
    options?.signal?.throwIfAborted()
    const data = await apiRequest<{ items?: FavoriteJobRecord[] }>(
      'history/favorites',
      { method: 'GET', signal: options?.signal },
      token,
    )
    const items = Array.isArray(data.items) ? data.items : []
    favoritesCache.set(uid, items)
    return items
  })()

  favoritesInFlight.set(uid, requestPromise)
  try {
    return await requestPromise
  } finally {
    if (favoritesInFlight.get(uid) === requestPromise) {
      favoritesInFlight.delete(uid)
    }
  }
}

export async function toggleFavoriteJob(
  uid: string,
  item: Omit<FavoriteJobRecord, 'savedAt'>,
): Promise<boolean> {
  if (!uid.trim()) return false
  if (!isCloudEnabled()) {
    return toggleLocalFavoriteJob(uid, item)
  }

  const current = favoritesCache.has(uid)
    ? favoritesCache.get(uid)!
    : await fetchFavoriteJobs(uid)
  const exists = current.some((fav) => fav.jobId === item.jobId)
  const token = await getFirebaseIdToken()

  if (exists) {
    await apiRequest(
      `history/favorites?jobId=${encodeURIComponent(item.jobId)}`,
      { method: 'DELETE' },
      token,
    )
    favoritesCache.set(
      uid,
      current.filter((fav) => fav.jobId !== item.jobId),
    )
    emitHistoryUpdated(uid)
    return false
  }

  const response = await apiRequest<{ item?: FavoriteJobRecord }>(
    'history/favorites',
    {
      method: 'POST',
      body: JSON.stringify(item),
    },
    token,
  )
  const saved: FavoriteJobRecord = response.item ?? {
    ...item,
    savedAt: new Date().toISOString(),
  }
  favoritesCache.set(uid, [
    saved,
    ...current.filter((fav) => fav.jobId !== item.jobId),
  ])
  emitHistoryUpdated(uid)
  return true
}
