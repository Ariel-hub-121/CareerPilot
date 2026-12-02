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
import { syncSavedExploreToUserHistory } from '../explore/services/exploreStorage'
import { describeInterviewError } from '../interview/interview.api'
import {
  deleteInterviewHistory,
  fetchInterviewAudioBlob,
  fetchInterviewHistory,
  type InterviewHistoryRecord,
} from '../interview/interviewHistory.api'
import { JobMatchCard } from '../jobs/components/JobMatchCard'
import {
  HISTORY_UPDATED_EVENT,
  loadUserHistory,
  removeExplorationFromHistory,
  type UserHistoryData,
} from './services/historyStorage'
import './HistoryPage.css'

const TABS = [
  {
    id: 'explorations',
    label: '探索紀錄',
    icon: BookOpen,
    emptyTitle: '尚無個人探索報告紀錄',
    emptyText: '完成「探索自己」問答並產生 AI 報告後，系統會自動將結果保存在你的帳號中。',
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

export function HistoryPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const [tab, setTab] = useState<HistoryTab>(() => parseTabParam(searchParams.get('tab')))
  const { status: authStatus, user, pendingAction, requestSignIn } = useAuth()
  const isSigningIn = pendingAction === 'sign-in'

  // 本機探索紀錄與收藏職缺（依 UID 區分）
  const [historyData, setHistoryData] = useState<UserHistoryData>(() =>
    loadUserHistory(user?.uid),
  )

  // 雲端面試紀錄（Azure Table + Blob Storage）
  const [records, setRecords] = useState<InterviewHistoryRecord[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [audioStates, setAudioStates] = useState<Record<string, AudioLoadState>>({})
  const activeAudioUrls = useRef<Record<string, string>>({})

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

  const refreshHistory = useCallback(() => {
    setHistoryData(loadUserHistory(user?.uid))
  }, [user?.uid])

  useEffect(() => {
    if (authStatus === 'authenticated' && user?.uid) {
      syncSavedExploreToUserHistory(user.uid)
      refreshHistory()
    } else {
      setHistoryData(loadUserHistory(null))
    }
  }, [authStatus, user?.uid, refreshHistory])

  useEffect(() => {
    const handleUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string }>).detail
      if (!detail?.uid || detail.uid === user?.uid) {
        refreshHistory()
      }
    }
    window.addEventListener(HISTORY_UPDATED_EVENT, handleUpdate)
    return () => {
      window.removeEventListener(HISTORY_UPDATED_EVENT, handleUpdate)
    }
  }, [user?.uid, refreshHistory])

  // 登出或切換帳號時，立即清空私人面試紀錄快取並釋放錄音 ObjectURL。
  useEffect(() => {
    revokeAllAudioUrls()
    setRecords([])
    setError(null)
    setAudioStates({})
    setDeletingId(null)
  }, [user?.uid])

  useEffect(() => {
    return () => {
      revokeAllAudioUrls()
    }
  }, [])

  useEffect(() => {
    if (tab !== 'interviews' || !user) {
      setLoading(false)
      return
    }

    const controller = new AbortController()
    let active = true
    setLoading(true)
    setError(null)

    void fetchInterviewHistory(controller.signal)
      .then(items => {
        if (active) setRecords(items)
      })
      .catch(err => {
        if (active && !(err instanceof DOMException && err.name === 'AbortError')) {
          setError(describeInterviewError(err).message)
        }
      })
      .finally(() => {
        if (active) setLoading(false)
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
    if (deletingId) return
    if (!window.confirm('確定要刪除這筆面試紀錄嗎？若已保存錄音檔也會一併刪除，無法復原。')) {
      return
    }

    setDeletingId(attemptId)
    setError(null)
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
      setError(describeInterviewError(err).message)
    } finally {
      setDeletingId(null)
    }
  }

  const currentTabMeta = TABS.find(item => item.id === tab)!

  const getTabCount = (id: HistoryTab): number => {
    if (id === 'explorations') return historyData.explorations.length
    if (id === 'favorites') return historyData.favorites.length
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
                所有探索報告、收藏職缺與面試練習皆依帳號隔離保存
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

      {/* 狀態 4：已登入 — 分頁 A：探索紀錄 */}
      {authStatus === 'authenticated' && tab === 'explorations' && (
        <>
          {historyData.explorations.length === 0 ? (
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
              {historyData.explorations.map(record => {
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
                        onClick={() =>
                          removeExplorationFromHistory(user?.uid, record.id)
                        }
                        title="刪除此筆探索紀錄"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                        <span>刪除</span>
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
        </>
      )}

      {/* 狀態 4：已登入 — 分頁 B：收藏職缺 */}
      {authStatus === 'authenticated' && tab === 'favorites' && (
        <>
          {historyData.favorites.length === 0 ? (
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
              {historyData.favorites.map(fav => (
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
        </>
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
                disabled={loading}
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

          {error && (
            <div className="panel history-alert" role="alert">
              <p>{error}</p>
              <button
                type="button"
                className="button login-button"
                onClick={() => setReloadKey(value => value + 1)}
              >
                重試載入
              </button>
            </div>
          )}

          {loading ? (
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
                        disabled={deletingId === record.attempt_id}
                        onClick={() => { void handleDeleteInterview(record.attempt_id) }}
                      >
                        <Trash2 size={15} aria-hidden="true" />
                        {deletingId === record.attempt_id ? '刪除中…' : '刪除'}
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
