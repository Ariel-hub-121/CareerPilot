import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  Bookmark,
  Clock3,
  LockKeyhole,
  LogIn,
  Mic,
  RefreshCw,
  Trash2,
  Volume2,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import { useAuth } from '../auth/AuthProvider'
import type { HistoryTab } from '../../types/domain'
import { ApiError } from '../../services/api'
import { describeInterviewError } from '../interview/interview.api'
import {
  deleteInterviewHistory,
  fetchInterviewAudioBlob,
  fetchInterviewHistory,
  type InterviewHistoryRecord,
} from '../interview/interviewHistory.api'

const tabs = [
  { id: 'explorations', label: '探索紀錄', icon: BookOpen, text: '探索問答、確認摘要、報告與履歷素材，將集中在這裡。' },
  { id: 'favorites', label: '收藏職缺', icon: Bookmark, text: '收藏的實習機會、職缺快照與準備缺口，將集中在這裡。' },
  { id: 'interviews', label: '面試紀錄', icon: Mic, text: '練習題目、逐字稿、AI 回饋與經同意保存的錄音，集中在這裡。' },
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
  const { status: authStatus, user, requestSignIn } = useAuth()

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

  // 登出或切換帳號時，立即清空私人紀錄快取並釋放錄音 ObjectURL。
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

  async function handleDelete(attemptId: string) {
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

  const current = tabs.find(item => item.id === tab)!

  return (
    <>
      <PageHeading
        eyebrow="YOUR PERSONAL JOURNEY"
        title="我的歷程"
        description="回顧每一步準備，把每一次探索與練習慢慢累積起來。"
      />

      <div className="history-tabs" aria-label="歷程分類">
        {tabs.map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={tab === id}
            className={tab === id ? 'active' : ''}
            onClick={() => selectTab(id)}
          >
            <Icon size={18} />
            {label}
          </button>
        ))}
      </div>

      {authStatus === 'loading' ? (
        <section className="empty-state panel" aria-live="polite">
          <p role="status">正在確認登入狀態…</p>
        </section>
      ) : !user ? (
        <section className="empty-state panel" aria-live="polite">
          <div className="empty-icon">
            <LockKeyhole size={30} strokeWidth={1.5} />
          </div>
          <h2>讓準備，成為看得見的累積。</h2>
          <p>{current.text}</p>
          <p className="muted small">
            {authStatus === 'unconfigured'
              ? '登入服務尚未完成設定，目前無法讀取雲端個人紀錄。'
              : '請登入 Google 帳號，系統會依你的個人帳號隔離讀取專屬紀錄。'}
          </p>
          <button className="button primary" onClick={requestSignIn}>
            <LogIn size={17} />
            {authStatus === 'unconfigured' ? '了解登入功能' : '使用 Google 登入'}
          </button>
        </section>
      ) : tab !== 'interviews' ? (
        <section className="empty-state panel" aria-live="polite">
          <div className="empty-icon">
            <current.icon size={30} strokeWidth={1.5} />
          </div>
          <h2>{current.label}</h2>
          <p>{current.text}</p>
          <p className="muted small">此分頁的雲端紀錄整合準備中；目前可先切換至「面試紀錄」查看已保存的練習。</p>
          <button type="button" className="button login-button" onClick={() => selectTab('interviews')}>
            <Mic size={17} />
            查看面試紀錄
          </button>
        </section>
      ) : (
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
              <h2>還沒有保存的面試紀錄</h2>
              <p>完成一次模擬面試、確認逐字稿並點選「儲存至我的歷程」，就會出現在這裡。</p>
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
                        onClick={() => { void handleDelete(record.attempt_id) }}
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
