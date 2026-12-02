import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Clock,
  Clock3,
  Compass,
  Loader2,
  LockKeyhole,
  LogIn,
  Mic,
  RefreshCw,
  Sparkles,
  Trash2,
  UserCheck,
  Volume2,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import type { HistoryTab } from '../../types/domain'
import { ApiError } from '../../services/api'
import { useAuth } from '../auth/AuthProvider'
import { describeInterviewError } from '../interview/interview.api'
import {
  deleteInterviewHistory,
  fetchInterviewAudioBlob,
  fetchInterviewHistory,
  type InterviewHistoryRecord,
} from '../interview/interviewHistory.api'
import { JobMatchCard } from '../jobs/components/JobMatchCard'
import {
  clearHistoryClientCache,
  deleteExplorationHistory,
  fetchExplorationHistory,
  fetchFavoriteJobs,
  HISTORY_UPDATED_EVENT,
  type ExplorationHistoryRecord,
  type FavoriteJobRecord,
} from './services/historyApi'
import './HistoryPage.css'

const TABS = [
  {
    id: 'explorations',
    label: '探索紀錄',
    icon: BookOpen,
    emptyTitle: '尚無個人探索報告紀錄',
    emptyText: '完成「探索自己」問答並產生 AI 報告後，系統會自動將結果保存至你的雲端帳號歷程。',
    ctaLabel: '前往探索自己',
    ctaTo: '/explore',
  },
  {
    id: 'favorites',
    label: '收藏職缺',
    icon: Bookmark,
    emptyTitle: '尚未收藏任何實習職缺',
    emptyText: '在「職缺媒合」點擊卡片右上角的「收藏」按鈕，即可把感興趣的職缺與 AI 診斷快照存到這裡。',
    ctaLabel: '前往職缺媒合',
    ctaTo: '/jobs',
  },
  {
    id: 'interviews',
    label: '面試紀錄',
    icon: Mic,
    emptyTitle: '還沒有保存的面試紀錄',
    emptyText: '完成一次模擬面試、確認逐字稿並點選「儲存至我的歷程」，就會出現在這裡。',
    ctaLabel: '前往模擬面試',
    ctaTo: '/interview',
  },
] as const

type AudioLoadState =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'expired'; message: string }
  | { status: 'error'; message: string }

function parseTabParam(value: string | null): HistoryTab {
  return value === 'explorations' || value === 'favorites' || value === 'interviews'
    ? value
    : 'explorations'
}

function formatSavedTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return '剛剛儲存'
  return date.toLocaleString('zh-TW', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Asia/Taipei',
  })
}

function formatTaipeiDate(iso: string): string {
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return iso
  return new Intl.DateTimeFormat('zh-TW', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Asia/Taipei',
  }).format(new Date(time))
}

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds)) return '未量測'
  return `${seconds.toFixed(1)} 秒`
}

function formatHistoryError(err: unknown, fallback: string): string {
  if (err instanceof ApiError) return err.message
  if (err instanceof Error && err.message) return err.message
  return fallback
}

export function HistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState<HistoryTab>(() => parseTabParam(searchParams.get('tab')))
  const { status: authStatus, user, pendingAction, requestSignIn } = useAuth()
  const isSigningIn = pendingAction === 'sign-in'

  // 雲端探索紀錄（Azure Table: ExplorationHistory）
  const [explorations, setExplorations] = useState<ExplorationHistoryRecord[]>([])
  const [explorationsLoading, setExplorationsLoading] = useState(false)
  const [explorationsError, setExplorationsError] = useState<string | null>(null)
  const [deletingExpId, setDeletingExpId] = useState<string | null>(null)

  // 雲端收藏職缺（Azure Table: FavoriteJobs）
  const [favorites, setFavorites] = useState<FavoriteJobRecord[]>([])
  const [favoritesLoading, setFavoritesLoading] = useState(false)
  const [favoritesError, setFavoritesError] = useState<string | null>(null)

  // 雲端面試紀錄（Azure Table: InterviewHistory + Blob: interview-audio）
  const [records, setRecords] = useState<InterviewHistoryRecord[]>([])
  const [interviewsLoading, setInterviewsLoading] = useState(false)
  const [interviewsError, setInterviewsError] = useState<string | null>(null)
  const [deletingInterviewId, setDeletingInterviewId] = useState<string | null>(null)
  const [audioStates, setAudioStates] = useState<Record<string, AudioLoadState>>({})
  const activeAudioUrls = useRef<Record<string, string>>({})

  const [reloadKey, setReloadKey] = useState(0)

  function revokeAllAudioUrls() {
    Object.values(activeAudioUrls.current).forEach(url => URL.revokeObjectURL(url))
    activeAudioUrls.current = {}
  }

  function revokeAudioUrl(attemptId: string) {
    const existing = activeAudioUrls.current[attemptId]
    if (existing) {
      URL.revokeObjectURL(existing)
      delete activeAudioUrls.current[attemptId]
    }
  }

  // 登出或切換帳號時，立即清空所有私人紀錄快取並釋放錄音 ObjectURL。
  useEffect(() => {
    clearHistoryClientCache()
    revokeAllAudioUrls()
    setExplorations([])
    setExplorationsError(null)
    setDeletingExpId(null)
    setFavorites([])
    setFavoritesError(null)
    setRecords([])
    setInterviewsError(null)
    setAudioStates({})
    setDeletingInterviewId(null)
  }, [user?.uid])

  useEffect(() => {
    return () => {
      revokeAllAudioUrls()
    }
  }, [])

  // 載入探索紀錄與收藏職缺（已登入時從 Azure Table 讀取）
  const loadCloudExplorationsAndFavorites = useCallback(
    async (uid: string, signal: AbortSignal, forceFavorites: boolean) => {
      setExplorationsLoading(true)
      setFavoritesLoading(true)
      setExplorationsError(null)
      setFavoritesError(null)

      const [expResult, favResult] = await Promise.allSettled([
        fetchExplorationHistory(uid, signal),
        fetchFavoriteJobs(uid, { force: forceFavorites, signal }),
      ])

      if (signal.aborted) return

      if (expResult.status === 'fulfilled') {
        setExplorations(expResult.value)
      } else if (!(expResult.reason instanceof DOMException && expResult.reason.name === 'AbortError')) {
        setExplorationsError(
          formatHistoryError(expResult.reason, '無法載入探索紀錄，請稍後再試。'),
        )
      }
      setExplorationsLoading(false)

      if (favResult.status === 'fulfilled') {
        setFavorites(favResult.value)
      } else if (!(favResult.reason instanceof DOMException && favResult.reason.name === 'AbortError')) {
        setFavoritesError(
          formatHistoryError(favResult.reason, '無法載入收藏職缺，請稍後再試。'),
        )
      }
      setFavoritesLoading(false)
    },
    [],
  )

  useEffect(() => {
    if (authStatus !== 'authenticated' || !user?.uid) {
      setExplorationsLoading(false)
      setFavoritesLoading(false)
      return
    }

    const controller = new AbortController()
    void loadCloudExplorationsAndFavorites(user.uid, controller.signal, reloadKey > 0)

    return () => {
      controller.abort()
    }
  }, [authStatus, user?.uid, reloadKey, loadCloudExplorationsAndFavorites])

  // 同頁面收藏卡片取消收藏時，即時同步列表
  useEffect(() => {
    const uid = user?.uid
    if (!uid) return
    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string }>).detail
      if (!detail?.uid || detail.uid === uid) {
        void fetchFavoriteJobs(uid)
          .then(setFavorites)
          .catch(() => undefined)
      }
    }
    window.addEventListener(HISTORY_UPDATED_EVENT, handleUpdate)
    return () => {
      window.removeEventListener(HISTORY_UPDATED_EVENT, handleUpdate)
    }
  }, [user?.uid])

  // 載入面試紀錄（切換至面試紀錄分頁或重整時）
  useEffect(() => {
    if (tab !== 'interviews' || !user) {
      setInterviewsLoading(false)
      return
    }

    const controller = new AbortController()
    let active = true
    setInterviewsLoading(true)
    setInterviewsError(null)

    void fetchInterviewHistory(controller.signal)
      .then(items => {
        if (active) setRecords(items)
      })
      .catch(err => {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          setInterviewsError(describeInterviewError(err).message)
        }
      })
      .finally(() => {
        if (active) setInterviewsLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [tab, user?.uid, reloadKey])

  function selectTab(next: HistoryTab) {
    setTab(next)
    setSearchParams(next === 'explorations' ? {} : { tab: next }, { replace: true })
  }

  async function handleDeleteExploration(recordId: string) {
    if (!user?.uid || deletingExpId) return
    if (!window.confirm('確定要刪除這筆探索報告紀錄嗎？刪除後無法復原。')) {
      return
    }
    setDeletingExpId(recordId)
    setExplorationsError(null)
    try {
      await deleteExplorationHistory(user.uid, recordId)
      setExplorations(prev => prev.filter(item => item.id !== recordId))
    } catch (err) {
      setExplorationsError(formatHistoryError(err, '刪除探索紀錄失敗，請稍後再試。'))
    } finally {
      setDeletingExpId(null)
    }
  }

  async function handleLoadAudio(attemptId: string) {
    setAudioStates(prev => ({ ...prev, [attemptId]: { status: 'loading' } }))
    try {
      const blob = await fetchInterviewAudioBlob(attemptId)
      revokeAudioUrl(attemptId)
      const url = URL.createObjectURL(blob)
      activeAudioUrls.current[attemptId] = url
      setAudioStates(prev => ({ ...prev, [attemptId]: { status: 'ready', url } }))
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'HISTORY_AUDIO_EXPIRED' || err.status === 410)) {
        const message = err.message || '這筆錄音已超過 30 天保存期限並已清理。'
        setAudioStates(prev => ({ ...prev, [attemptId]: { status: 'expired', message } }))
        setRecords(prev =>
          prev.map(item =>
            item.attempt_id === attemptId
              ? { ...item, audio: { ...item.audio, audio_status: 'expired' } }
              : item,
          ),
        )
        return
      }
      setAudioStates(prev => ({
        ...prev,
        [attemptId]: { status: 'error', message: describeInterviewError(err).message },
      }))
    }
  }

  async function handleDeleteInterview(attemptId: string) {
    if (deletingInterviewId) return
    if (!window.confirm('確定要刪除這筆面試紀錄嗎？若已保存錄音檔也會一併刪除，無法復原。')) {
      return
    }

    setDeletingInterviewId(attemptId)
    setInterviewsError(null)
    try {
      await deleteInterviewHistory(attemptId)
      revokeAudioUrl(attemptId)
      setRecords(prev => prev.filter(item => item.attempt_id !== attemptId))
      setAudioStates(prev => {
        const next = { ...prev }
        delete next[attemptId]
        return next
      })
    } catch (err) {
      setInterviewsError(describeInterviewError(err).message)
    } finally {
      setDeletingInterviewId(null)
    }
  }

  const currentTabMeta = TABS.find(item => item.id === tab)!

  const getTabCount = (id: HistoryTab): number => {
    if (id === 'explorations') return explorations.length
    if (id === 'favorites') return favorites.length
    return records.length
  }

  return (
    <>
      <PageHeading
        eyebrow="YOUR PERSONAL JOURNEY"
        title="我的歷程"
        description="回顧每一步準備，把每一次探索報告、收藏職缺與面試練習慢慢累積起來。"
      />

      {authStatus === 'authenticated' && user && (
        <div className="history-account-bar">
          <div className="history-account-bar__info">
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt=""
                className="history-account-bar__avatar"
                referrerPolicy="no-referrer"
              />
            ) : (
              <UserCheck size={22} aria-hidden="true" />
            )}
            <div>
              <p className="history-account-bar__name">
                {user.displayName || '已登入使用者'} 的專屬準備檔案
              </p>
              <p className="history-account-bar__sub">
                探索報告、收藏職缺與面試練習皆依帳號隔離保存於雲端，僅限本人存取
              </p>
            </div>
          </div>

          <Link to="/jobs" className="button primary">
            <Compass size={16} aria-hidden="true" />
            查看職缺媒合
          </Link>
        </div>
      )}

      <div className="history-tabs" role="tablist" aria-label="歷程分類">
        {TABS.map(({ id, label, icon: Icon }) => {
          const count = authStatus === 'authenticated' ? getTabCount(id) : 0
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? 'active' : ''}
              onClick={() => selectTab(id)}
            >
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
              {authStatus === 'authenticated' && count > 0 && (
                <span className="history-tabs__count">{count}</span>
              )}
            </button>
          )
        })}
      </div>

      {/* 狀態 1：確認登入中 */}
      {authStatus === 'loading' && (
        <section className="empty-state panel" aria-live="polite">
          <div className="empty-icon">
            <Loader2 size={30} className="history-spin" />
          </div>
          <h2>正在載入你的個人歷程...</h2>
          <p>正在確認帳號登入狀態。</p>
        </section>
      )}

      {/* 狀態 2：尚未設定 Firebase */}
      {authStatus === 'unconfigured' && (
        <section className="empty-state panel" aria-live="polite">
          <div className="empty-icon">
            <LockKeyhole size={30} strokeWidth={1.5} />
          </div>
          <h2>登入服務尚未設定</h2>
          <p>
            請先於根目錄 <code>.env.local</code> 補齊團隊的{' '}
            <code>VITE_FIREBASE_*</code> 設定後重新啟動前端。
          </p>
        </section>
      )}

      {/* 狀態 3：未登入引導 */}
      {authStatus === 'unauthenticated' && (
        <section className="empty-state panel" aria-live="polite">
          <div className="empty-icon">
            <LockKeyhole size={30} strokeWidth={1.5} />
          </div>
          <h2>讓準備，成為看得見的累積。</h2>
          <p>{currentTabMeta.emptyText}</p>
          <p className="muted small">
            登入 Google 帳號後，即可保存並回顧屬於你自己的探索報告、收藏職缺與面試練習。
          </p>
          <button
            type="button"
            className="button primary"
            disabled={isSigningIn}
            onClick={requestSignIn}
          >
            <LogIn size={17} />
            {isSigningIn ? '登入視窗開啟中...' : '使用 Google 帳號登入'}
          </button>
        </section>
      )}

      {/* 狀態 4：已登入 — 分頁 A：探索紀錄（Azure Table: ExplorationHistory） */}
      {authStatus === 'authenticated' && tab === 'explorations' && (
        <section className="history-interviews" aria-live="polite">
          <div className="history-toolbar">
            <div>
              <h2>探索紀錄</h2>
              <p className="small muted">儲存於雲端個人歷程，可跨裝置回顧與刪除</p>
            </div>
            <div className="history-toolbar-actions">
              <button
                type="button"
                className="button login-button"
                disabled={explorationsLoading}
                onClick={() => setReloadKey(value => value + 1)}
              >
                <RefreshCw size={16} aria-hidden="true" />
                重新整理
              </button>
              <Link className="button primary" to="/explore">
                <BookOpen size={16} aria-hidden="true" />
                前往探索自己
              </Link>
            </div>
          </div>

          {explorationsError && (
            <div className="panel history-alert" role="alert">
              <p>{explorationsError}</p>
              <button
                type="button"
                className="button login-button"
                onClick={() => setReloadKey(value => value + 1)}
              >
                重試載入
              </button>
            </div>
          )}

          {explorationsLoading ? (
            <section className="empty-state panel">
              <p role="status">正在載入你的探索紀錄…</p>
            </section>
          ) : explorations.length === 0 ? (
            <section className="empty-state panel">
              <div className="empty-icon">
                <BookOpen size={30} strokeWidth={1.5} />
              </div>
              <h2>{currentTabMeta.emptyTitle}</h2>
              <p>{currentTabMeta.emptyText}</p>
              <Link to={currentTabMeta.ctaTo} className="button primary">
                {currentTabMeta.ctaLabel}
                <ArrowRight size={16} />
              </Link>
            </section>
          ) : (
            <div className="history-list">
              {explorations.map(record => {
                const { result } = record
                return (
                  <article key={record.id} className="history-card panel">
                    <div className="history-card__top">
                      <div>
                        <div className="history-card__meta">
                          <span className="history-card__mode">
                            {result.analysisMode === 'live_ai'
                              ? 'Azure OpenAI 個人亮點報告'
                              : '示範模式報告'}
                          </span>
                          <span>
                            <Clock size={13} aria-hidden="true" /> 儲存時間：
                            {formatSavedTime(record.savedAt)}
                          </span>
                        </div>
                        <h3 className="history-card__title">{result.headline}</h3>
                      </div>

                      <button
                        type="button"
                        className="history-card__delete"
                        disabled={deletingExpId === record.id}
                        onClick={() => { void handleDeleteExploration(record.id) }}
                        title="刪除此筆探索紀錄"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>{deletingExpId === record.id ? '刪除中…' : '刪除'}</span>
                      </button>
                    </div>

                    {result.recommendedRoles.length > 0 && (
                      <div>
                        <span className="history-card__section-label">
                          推薦實習職務方向
                        </span>
                        <div className="history-card__pills">
                          {result.recommendedRoles.map(role => (
                            <span
                              key={role}
                              className="history-card__pill history-card__pill--role"
                            >
                              {role}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {(result.hardSkills.length > 0 ||
                      result.softSkills.length > 0) && (
                      <div>
                        <span className="history-card__section-label">
                          萃取技能與人格特質
                        </span>
                        <div className="history-card__pills">
                          {result.hardSkills.map(skill => (
                            <span key={skill} className="history-card__pill">
                              {skill}
                            </span>
                          ))}
                          {result.softSkills.map(skill => (
                            <span key={skill} className="history-card__pill">
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {result.preferences.dealBreakers.length > 0 && (
                      <div>
                        <span className="history-card__section-label">
                          個人排雷條件
                        </span>
                        <div className="history-card__pills">
                          {result.preferences.dealBreakers.map(item => (
                            <span
                              key={item}
                              className="history-card__pill history-card__pill--alert"
                            >
                              {item}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    {result.resumeBullets.length > 0 && (
                      <div>
                        <span className="history-card__section-label">
                          <Sparkles size={13} aria-hidden="true" /> STAR
                          履歷亮點句子
                        </span>
                        <ul className="history-card__bullets">
                          {result.resumeBullets.map(bullet => (
                            <li key={bullet}>{bullet}</li>
                          ))}
                        </ul>
                      </div>
                    )}

                    <div className="history-card__actions">
                      <Link to="/explore" className="button">
                        前往更新問答
                      </Link>
                      <Link to="/jobs" className="button primary">
                        帶著這份畫像媒合職缺
                        <ArrowRight size={16} />
                      </Link>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* 狀態 4：已登入 — 分頁 B：收藏職缺（Azure Table: FavoriteJobs） */}
      {authStatus === 'authenticated' && tab === 'favorites' && (
        <section className="history-interviews" aria-live="polite">
          <div className="history-toolbar">
            <div>
              <h2>收藏職缺</h2>
              <p className="small muted">儲存於雲端個人收藏，含當時的職缺快照與適配診斷</p>
            </div>
            <div className="history-toolbar-actions">
              <button
                type="button"
                className="button login-button"
                disabled={favoritesLoading}
                onClick={() => setReloadKey(value => value + 1)}
              >
                <RefreshCw size={16} aria-hidden="true" />
                重新整理
              </button>
              <Link className="button primary" to="/jobs">
                <Compass size={16} aria-hidden="true" />
                探索更多職缺
              </Link>
            </div>
          </div>

          {favoritesError && (
            <div className="panel history-alert" role="alert">
              <p>{favoritesError}</p>
              <button
                type="button"
                className="button login-button"
                onClick={() => setReloadKey(value => value + 1)}
              >
                重試載入
              </button>
            </div>
          )}

          {favoritesLoading ? (
            <section className="empty-state panel">
              <p role="status">正在載入你的收藏職缺…</p>
            </section>
          ) : favorites.length === 0 ? (
            <section className="empty-state panel">
              <div className="empty-icon">
                <Bookmark size={30} strokeWidth={1.5} />
              </div>
              <h2>{currentTabMeta.emptyTitle}</h2>
              <p>{currentTabMeta.emptyText}</p>
              <Link to={currentTabMeta.ctaTo} className="button primary">
                {currentTabMeta.ctaLabel}
                <ArrowRight size={16} />
              </Link>
            </section>
          ) : (
            <div className="history-list">
              {favorites.map(fav => (
                <div key={fav.jobId} className="history-fav-item">
                  <div className="history-fav-item__stamp">
                    <Clock size={13} aria-hidden="true" />
                    <span>收藏於 {formatSavedTime(fav.savedAt)}</span>
                  </div>
                  <JobMatchCard
                    evaluation={fav.evaluation}
                    job={fav.job}
                    extractedSkills={fav.extractedSkills}
                    customSourceUrl={fav.customSourceUrl}
                  />
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 狀態 4：已登入 — 分頁 C：面試紀錄（Azure Table + Blob Storage） */}
      {authStatus === 'authenticated' && user && tab === 'interviews' && (
        <section className="history-interviews" aria-live="polite">
          <div className="history-toolbar">
            <div>
              <h2>面試紀錄</h2>
              <p className="small muted">
                目前登入帳號：{user.displayName ?? user.uid}（紀錄僅限本人存取）
              </p>
            </div>
            <div className="history-toolbar-actions">
              <button
                type="button"
                className="button login-button"
                disabled={interviewsLoading}
                onClick={() => setReloadKey(value => value + 1)}
              >
                <RefreshCw size={16} aria-hidden="true" />
                重新整理
              </button>
              <Link className="button primary" to="/interview">
                <Mic size={16} aria-hidden="true" />
                前往模擬面試
              </Link>
            </div>
          </div>

          {interviewsError && (
            <div className="panel history-alert" role="alert">
              <p>{interviewsError}</p>
              <button
                type="button"
                className="button login-button"
                onClick={() => setReloadKey(value => value + 1)}
              >
                重試載入
              </button>
            </div>
          )}

          {interviewsLoading ? (
            <section className="empty-state panel">
              <p role="status">正在載入你的面試紀錄…</p>
            </section>
          ) : records.length === 0 ? (
            <section className="empty-state panel">
              <div className="empty-icon">
                <Mic size={30} strokeWidth={1.5} />
              </div>
              <h2>{currentTabMeta.emptyTitle}</h2>
              <p>{currentTabMeta.emptyText}</p>
              <Link className="button primary" to="/interview">
                開始第一次練習
              </Link>
            </section>
          ) : (
            <div className="history-list">
              {records.map(record => {
                const audioState = audioStates[record.attempt_id]
                const criteriaMap = new Map(
                  (record.question_snapshot.rubric?.criteria ?? []).map(c => [c.criterion_id, c.name]),
                )

                return (
                  <article key={record.attempt_id} className="panel history-card">
                    <header className="history-card-header">
                      <div className="history-card-meta">
                        <span className="pill subtle">
                          {record.question_snapshot.type_name ?? record.question_snapshot.type_id}
                        </span>
                        <span className="small muted">
                          {formatTaipeiDate(record.created_at)}
                        </span>
                        <span className="small muted">
                          {record.selection_mode === 'random' ? '隨機抽題' : '指定題型'} · 限時 {record.selected_seconds} 秒
                        </span>
                        <span className="small muted history-duration">
                          <Clock3 size={14} aria-hidden="true" />
                          實際錄音：{formatDuration(record.recording_duration_seconds)}
                        </span>
                      </div>

                      <button
                        type="button"
                        className="button login-button history-delete-button"
                        disabled={deletingInterviewId === record.attempt_id}
                        onClick={() => { void handleDeleteInterview(record.attempt_id) }}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        {deletingInterviewId === record.attempt_id ? '刪除中…' : '刪除'}
                      </button>
                    </header>

                    <h3 className="history-question">{record.question_snapshot.text}</h3>
                    <p className="small muted">
                      題目快照：{record.question_snapshot.question_id}（v{record.question_snapshot.question_version}）· 回合 {record.attempt_id}
                    </p>

                    <div className="history-block">
                      <h4>確認逐字稿（v{record.transcript.version}）</h4>
                      <p className="history-transcript">{record.transcript.confirmed_text}</p>
                      {record.transcript.raw_text && record.transcript.raw_text !== record.transcript.confirmed_text && (
                        <details className="history-subdetails">
                          <summary>查看原始語音辨識稿</summary>
                          <p className="small muted">{record.transcript.raw_text}</p>
                        </details>
                      )}
                    </div>

                    <div className="history-block">
                      <h4>錄音保存狀態</h4>
                      {record.audio.audio_status === 'saved' ? (
                        <div className="history-audio-area">
                          <p className="small muted">
                            已同意私有保存
                            {record.audio.expires_at ? ` · 預計自動清理時間：${formatTaipeiDate(record.audio.expires_at)}` : '（最長保存 30 天）'}
                          </p>
                          {audioState?.status === 'ready' ? (
                            <audio controls src={audioState.url} className="history-audio-player" />
                          ) : (
                            <button
                              type="button"
                              className="button login-button"
                              disabled={audioState?.status === 'loading'}
                              onClick={() => { void handleLoadAudio(record.attempt_id) }}
                            >
                              <Volume2 size={16} aria-hidden="true" />
                              {audioState?.status === 'loading' ? '載入錄音中…' : '載入並播放錄音'}
                            </button>
                          )}
                          {audioState?.status === 'error' && (
                            <p role="alert" className="small history-error-text">{audioState.message}</p>
                          )}
                          {audioState?.status === 'expired' && (
                            <p role="status" className="small muted">{audioState.message}</p>
                          )}
                        </div>
                      ) : record.audio.audio_status === 'expired' ? (
                        <p className="small muted">錄音檔已超過 30 天保存期限並自動清理，文字與回饋仍保留。</p>
                      ) : (
                        <p className="small muted">未保存錄音檔（預設不保存，僅保留文字與回饋）。</p>
                      )}
                    </div>

                    {record.feedback && Array.isArray(record.feedback.items) ? (
                      <details className="history-feedback-details">
                        <summary>查看 AI 回饋（{record.feedback.items.length} 項評估面向）</summary>
                        <div className="history-feedback-list">
                          {record.feedback.items.map(item => (
                            <div key={item.criterion_id} className="history-feedback-item">
                              <div className="history-feedback-head">
                                <strong>{criteriaMap.get(item.criterion_id) ?? item.criterion_id}</strong>
                                <span className="pill subtle">
                                  {item.applicable ? `等級 ${item.level} / 3` : 'N/A'}
                                </span>
                              </div>
                              {item.evidence_quote && (
                                <blockquote className="history-quote">「{item.evidence_quote}」</blockquote>
                              )}
                              <p className="small">{item.reason}</p>
                              <p className="small muted">下一步建議：{item.next_action}</p>
                            </div>
                          ))}
                        </div>
                        <p className="small muted">
                          規準：{record.feedback.rubric_id}（v{record.feedback.rubric_version}）
                          {record.feedback.model_version ? ` · 模型：${record.feedback.model_version}` : ''}
                        </p>
                      </details>
                    ) : (
                      <p className="small muted">此筆練習尚未附帶 AI 回饋。</p>
                    )}
                  </article>
                )
              })}
            </div>
          )}
        </section>
      )}
    </>
  )
}

export default HistoryPage
