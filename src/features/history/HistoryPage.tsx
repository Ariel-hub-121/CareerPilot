import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  Clock,
  Compass,
  Loader2,
  LockKeyhole,
  LogIn,
  Mic,
  Sparkles,
  Trash2,
  UserCheck,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import type { HistoryTab } from '../../types/domain'
import { useAuth } from '../auth/AuthProvider'
import { syncSavedExploreToUserHistory } from '../explore/services/exploreStorage'
import { JobMatchCard } from '../jobs/components/JobMatchCard'
import {
  HISTORY_UPDATED_EVENT,
  loadUserHistory,
  removeExplorationFromHistory,
  removeInterviewFromHistory,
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
    emptyTitle: '尚無模擬面試練習紀錄',
    emptyText: '完成模擬面試練習題目與 AI 回饋分析後，逐字稿與評分紀錄將集中在這裡。',
    ctaLabel: '前往模擬面試',
    ctaTo: '/interview',
  },
] as const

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

export function HistoryPage() {
  const [tab, setTab] = useState<HistoryTab>('explorations')
  const { status: authStatus, user, pendingAction, requestSignIn } = useAuth()
  const isSigningIn = pendingAction === 'sign-in'

  const [historyData, setHistoryData] = useState<UserHistoryData>(() =>
    loadUserHistory(user?.uid),
  )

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

  const currentTabMeta = TABS.find((item) => item.id === tab)!

  const getTabCount = (id: HistoryTab): number => {
    if (id === 'explorations') return historyData.explorations.length
    if (id === 'favorites') return historyData.favorites.length
    return historyData.interviews.length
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
                所有探索報告與收藏職缺皆已綁定你的帳號獨立保存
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
              onClick={() => setTab(id)}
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
            登入 Google 帳號後，即可自動保存並回顧屬於你自己的探索報告與收藏職缺。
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
              {historyData.explorations.map((record) => {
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
                          {result.recommendedRoles.map((role) => (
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
                          {result.hardSkills.map((skill) => (
                            <span key={skill} className="history-card__pill">
                              {skill}
                            </span>
                          ))}
                          {result.softSkills.map((skill) => (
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
                          {result.preferences.dealBreakers.map((item) => (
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
                          {result.resumeBullets.map((bullet) => (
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
              {historyData.favorites.map((fav) => (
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

      {/* 狀態 4：已登入 — 分頁 C：面試紀錄 */}
      {authStatus === 'authenticated' && tab === 'interviews' && (
        <>
          {historyData.interviews.length === 0 ? (
            <section className="empty-state panel">
              <div className="empty-icon">
                <Mic size={30} strokeWidth={1.5} />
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
              {historyData.interviews.map((record) => (
                <article key={record.id} className="history-card panel">
                  <div className="history-card__top">
                    <div>
                      <div className="history-card__meta">
                        {typeof record.score === 'number' && (
                          <span className="history-card__mode">
                            綜合評分：{record.score} 分
                          </span>
                        )}
                        <span>
                          <Clock size={13} aria-hidden="true" /> 練習時間：
                          {formatSavedTime(record.savedAt)}
                        </span>
                      </div>
                      <h3 className="history-card__title">
                        {record.questionTitle}
                      </h3>
                    </div>

                    <button
                      type="button"
                      className="history-card__delete"
                      onClick={() =>
                        removeInterviewFromHistory(user?.uid, record.id)
                      }
                      title="刪除此筆面試紀錄"
                    >
                      <Trash2 size={14} aria-hidden="true" />
                      <span>刪除</span>
                    </button>
                  </div>

                  {record.feedbackSummary && (
                    <p className="muted">{record.feedbackSummary}</p>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </>
  )
}

export default HistoryPage