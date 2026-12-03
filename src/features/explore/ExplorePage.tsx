import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  Briefcase,
  CheckCircle2,
  Info,
  Loader2,
  LogIn,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  TriangleAlert,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import { ApiError } from '../../services/api'
import { useAuth } from '../auth/AuthProvider'
import { saveExplorationHistory } from '../history/services/historyApi'
import { QuestionCard } from './components/QuestionCard'
import { DIMENSIONS, EXTRA_QUESTIONS, QUESTIONS } from './data/questions'
import { analyzeExploreAnswers } from './services/exploreApi'
import {
  clearExploreState,
  createInitialState,
  loadExploreState,
  saveExploreState,
} from './services/exploreStorage'
import type { Answer, ExploreState, Question } from './types'
import './ExplorePage.css'

interface AnalysisError {
  code?: string
  message: string
  retryable: boolean
}

function toAnalysisError(error: unknown): AnalysisError {
  if (error instanceof ApiError) {
    return { code: error.code, message: error.message, retryable: error.retryable }
  }
  return { message: '分析時發生未預期的錯誤，請重試一次。', retryable: true }
}

/** 報告中的標籤清單；沒有內容時顯示說明，而不是留一塊空白 */
function ReportTags({
  items,
  accent = false,
  emptyText,
}: {
  items: string[]
  accent?: boolean
  emptyText: string
}) {
  if (items.length === 0) {
    return <p className="explore-report__empty">{emptyText}</p>
  }
  return (
    <div className="explore-report__tags">
      {items.map((item) => (
        <span
          key={item}
          className={
            accent
              ? 'explore-report__tag explore-report__tag--accent'
              : 'explore-report__tag'
          }
        >
          {item}
        </span>
      ))}
    </div>
  )
}

// F1 owner: teammate. Keep feature-specific components and services in this folder.
export function ExplorePage() {
  const navigate = useNavigate()
  const { status: authStatus, user, requestSignIn } = useAuth()
  const currentUid = user?.uid ?? null
  const [state, setState] = useState<ExploreState>(() =>
    authStatus === 'loading' ? createInitialState() : loadExploreState(currentUid),
  )
  const [analysisError, setAnalysisError] = useState<AnalysisError | null>(null)
  const analyzingRef = useRef(false)
  const prevAuthRef = useRef<{ status: typeof authStatus; uid: string | null }>({
    status: authStatus,
    uid: currentUid,
  })
  const skipNextSaveRef = useRef(authStatus === 'loading')

  const { stage, step, activeQuestionIds, answers, analysisResult, editing } =
    state

  // 依據 activeQuestionIds 取得目前題目清單
  const activeQuestions = useMemo(
    () =>
      activeQuestionIds
        .map((id) => QUESTIONS.find((q) => q.id === id))
        .filter((q): q is Question => Boolean(q)),
    [activeQuestionIds],
  )

  // 尚未納入的選填擴充題
  const remainingExtraQuestions = useMemo(
    () => EXTRA_QUESTIONS.filter((q) => !activeQuestionIds.includes(q.id)),
    [activeQuestionIds],
  )

  // 登入狀態或帳號變更時切換至對應帳號的暫存狀態；僅在「未登入作答中→登入」時保留草稿
  useEffect(() => {
    const prev = prevAuthRef.current
    prevAuthRef.current = { status: authStatus, uid: currentUid }

    if (authStatus === 'loading') return
    if (prev.status !== 'loading' && prev.uid === currentUid) return

    const isGuestToSignedIn =
      prev.status === 'unauthenticated' &&
      prev.uid === null &&
      currentUid !== null

    if (isGuestToSignedIn) {
      setState((current) => {
        const hasUnsavedDraft =
          Object.keys(current.answers).length > 0 && !current.analysisResult
        if (hasUnsavedDraft) {
          saveExploreState(current, currentUid)
          clearExploreState(null)
          return current
        }
        skipNextSaveRef.current = true
        return loadExploreState(currentUid)
      })
      return
    }

    skipNextSaveRef.current = true
    setAnalysisError(null)
    setState(loadExploreState(currentUid))
  }, [authStatus, currentUid])

  // 每次狀態改變都同步到該帳號專屬的 localStorage，防止重新整理遺失
  useEffect(() => {
    if (authStatus === 'loading') return
    if (skipNextSaveRef.current) {
      skipNextSaveRef.current = false
      return
    }
    saveExploreState(state, currentUid)
  }, [state, authStatus, currentUid])

  const question = activeQuestions[step]

  const runAnalysis = async (
    targetQuestions: Question[],
    targetAnswers: Record<string, Answer>,
  ) => {
    if (analyzingRef.current) return
    analyzingRef.current = true
    setAnalysisError(null)
    setState((prev) => ({ ...prev, stage: 'analyzing', editing: null }))
    try {
      const result = await analyzeExploreAnswers(targetQuestions, targetAnswers)
      if (currentUid) {
        void saveExplorationHistory(currentUid, result).catch(() => {
          // 歷程雲端同步失敗不阻斷當下報告顯示；重新整理後仍會保留本機暫存
        })
      }
      setState((prev) => ({ ...prev, stage: 'summary', analysisResult: result }))
    } catch (error) {
      setAnalysisError(toAnalysisError(error))
      setState((prev) => ({ ...prev, stage: 'error' }))
    } finally {
      analyzingRef.current = false
    }
  }

  const handleNext = async () => {
    // 單題修改模式：按完成後直接重新分析並返回報告
    if (editing) {
      await runAnalysis(activeQuestions, answers)
      return
    }
    if (step < activeQuestions.length - 1) {
      setState((prev) => ({ ...prev, step: prev.step + 1 }))
    } else {
      await runAnalysis(activeQuestions, answers)
    }
  }

  const handleBack = () => {
    setState((prev) => ({ ...prev, step: Math.max(prev.step - 1, 0) }))
  }

  const handleStartSingleEdit = (targetQuestion: Question, idx: number) => {
    setState((prev) => ({
      ...prev,
      editing: {
        questionId: targetQuestion.id,
        backup: prev.answers[targetQuestion.id] ?? null,
      },
      step: idx,
      stage: 'questions',
    }))
  }

  const handleCancelSingleEdit = () => {
    setState((prev) => {
      if (!prev.editing) return { ...prev, stage: 'summary' }
      // 備份存在 state（也會存進 localStorage），重新整理後取消也能正確還原
      const nextAnswers = { ...prev.answers }
      if (prev.editing.backup) {
        nextAnswers[prev.editing.questionId] = prev.editing.backup
      } else {
        delete nextAnswers[prev.editing.questionId]
      }
      return { ...prev, answers: nextAnswers, editing: null, stage: 'summary' }
    })
  }

  const handleAddExtraQuestions = () => {
    const nextBatch = remainingExtraQuestions.slice(0, 3)
    if (nextBatch.length === 0) return
    setState((prev) => ({
      ...prev,
      activeQuestionIds: [
        ...prev.activeQuestionIds,
        ...nextBatch.map((q) => q.id),
      ],
      step: prev.activeQuestionIds.length,
      editing: null,
      stage: 'questions',
    }))
  }

  const handleRestart = () => {
    clearExploreState(currentUid)
    setAnalysisError(null)
    setState(createInitialState())
  }

  const handleRetry = () => {
    void runAnalysis(activeQuestions, answers)
  }

  const handleBackToQuestions = () => {
    setState((prev) => ({
      ...prev,
      stage: 'questions',
      step: Math.max(activeQuestions.length - 1, 0),
    }))
  }

  const handleBackToReport = () => {
    setState((prev) => ({ ...prev, stage: 'summary' }))
  }

  const isDemoReport = analysisResult?.analysisMode === 'prewritten_demo'
  const shownError: AnalysisError = analysisError ?? {
    message: '分析時發生未預期的錯誤，請重試一次。',
    retryable: true,
  }

  return (
    <>
      <PageHeading
        eyebrow="DISCOVER YOURSELF"
        title="探索自己"
        description="從你的真實經驗出發，找到可以說明的貢獻、偏好與下一步。"
      />

      {stage === 'intro' && (
        <div className="explore-intro">
          <div className="process-strip">
            {['引導問答', 'AI 個人亮點摘要', '實習職缺精準媒合'].map(
              (label, index) => (
                <div key={label}>
                  <span>{String(index + 1).padStart(2, '0')}</span>
                  {label}
                </div>
              ),
            )}
          </div>
          <section className="empty-state panel">
            <div className="empty-icon">
              <Sparkles size={32} strokeWidth={1.5} />
            </div>
            <h2>每一段經驗，都有值得整理的地方。</h2>
            <p>
              接下來，你可以透過引導問答整理經驗，由 AI 萃取個人亮點與履歷素材，並精準媒合適合的實習職缺。
            </p>
            <div className="explore-actions">
              <button
                type="button"
                className="explore-button explore-button--primary"
                onClick={() =>
                  setState((prev) => ({ ...prev, stage: 'questions' }))
                }
              >
                {Object.keys(answers).length > 0 ? '繼續未完成的問答' : '開始問答'}
              </button>
            </div>
          </section>
        </div>
      )}

      {stage === 'questions' && question && (
        <QuestionCard
          key={question.id}
          question={question}
          dimension={DIMENSIONS[question.dimensionId]}
          index={step}
          total={activeQuestions.length}
          value={answers[question.id]}
          onChange={(answer) =>
            setState((prev) => ({
              ...prev,
              answers: { ...prev.answers, [question.id]: answer },
            }))
          }
          onNext={handleNext}
          onBack={step > 0 ? handleBack : undefined}
          isEditing={editing !== null}
          onCancelEdit={editing ? handleCancelSingleEdit : undefined}
        />
      )}

      {stage === 'analyzing' && (
        <section className="explore-loading" aria-live="polite">
          <Loader2
            className="explore-loading__spinner"
            size={36}
            aria-hidden="true"
          />
          <h2 className="explore-loading__title">正在整理你的回答…</h2>
          <p className="explore-loading__desc">
            正在整合你的經驗故事、硬實力標籤與理想實習條件，準備生成分析報告。
          </p>
        </section>
      )}

      {stage === 'error' && (
        <section className="explore-error" role="alert">
          <TriangleAlert
            className="explore-error__icon"
            size={32}
            aria-hidden="true"
          />
          <h2 className="explore-error__title">分析沒有完成</h2>
          <p className="explore-error__desc">{shownError.message}</p>
          <p className="explore-error__note">你的答案都還在，不會遺失。</p>
          <div className="explore-actions explore-actions--center">
            {shownError.code === 'AUTH_REQUIRED' && authStatus !== 'authenticated' ? (
              <button
                type="button"
                className="explore-button explore-button--primary"
                onClick={requestSignIn}
              >
                <LogIn size={18} aria-hidden="true" />
                Google 登入
              </button>
            ) : (
              (shownError.retryable || shownError.code === 'AUTH_REQUIRED') && (
                <button
                  type="button"
                  className="explore-button explore-button--primary"
                  onClick={handleRetry}
                >
                  <RotateCcw size={18} aria-hidden="true" />
                  重試分析
                </button>
              )
            )}
            <button
              type="button"
              className="explore-button"
              onClick={handleBackToQuestions}
            >
              <ArrowLeft size={18} aria-hidden="true" />
              回去修改答案
            </button>
            {analysisResult && (
              <button
                type="button"
                className="explore-button"
                onClick={handleBackToReport}
              >
                回到先前的報告（尚未反映剛才的修改）
              </button>
            )}
          </div>
        </section>
      )}

      {stage === 'summary' && (
        <section className="explore-summary" aria-labelledby="explore-summary-title">
          {analysisResult && (
            <div className="explore-report">
              <div
                className={
                  isDemoReport
                    ? 'explore-report__badge explore-report__badge--demo'
                    : 'explore-report__badge'
                }
              >
                {isDemoReport ? (
                  <Info size={16} aria-hidden="true" />
                ) : (
                  <CheckCircle2 size={16} aria-hidden="true" />
                )}
                <span>
                  {isDemoReport
                    ? '示範模式：這份報告不是 AI 即時產生，只整理你剛才填寫的內容，不會改寫成履歷句。'
                    : 'AI 個人探索報告已生成'}
                </span>
              </div>
              <p className="explore-report__storage-note">
                目前只暫存在這個瀏覽器，登入與雲端儲存功能開通後才會保存到帳號。
              </p>
              <h2 id="explore-summary-title" className="explore-report__headline">
                {analysisResult.headline}
              </h2>

              <div className="explore-report__group">
                <h3>推薦探索的實習方向</h3>
                <ReportTags
                  items={analysisResult.recommendedRoles}
                  accent
                  emptyText="目前沒有足夠資訊推薦方向。"
                />
              </div>

              <div className="explore-report__grid">
                <div className="explore-report__group">
                  <h3>硬實力與工具</h3>
                  <ReportTags
                    items={analysisResult.hardSkills}
                    emptyText="尚未從你的回答中辨識出工具或技能。"
                  />
                </div>

                <div className="explore-report__group">
                  <h3>軟實力與行為亮點</h3>
                  <ReportTags
                    items={analysisResult.softSkills}
                    emptyText="尚未辨識出軟實力亮點。"
                  />
                </div>
              </div>

              <div className="explore-report__group">
                <h3>
                  {isDemoReport
                    ? '你的原話整理（尚未改寫成履歷句）'
                    : '可直接放進履歷的亮點草稿'}
                </h3>
                {analysisResult.resumeBullets.length > 0 ? (
                  <ul className="explore-report__bullets">
                    {analysisResult.resumeBullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                ) : (
                  <p className="explore-report__empty">目前沒有可整理的內容。</p>
                )}
              </div>

              <div className="explore-report__prefs">
                <span>
                  <strong>首要目標：</strong>
                  {analysisResult.preferences.primaryGoal || '尚未填寫'}
                </span>
                <span>
                  <strong>偏好環境：</strong>
                  {analysisResult.preferences.workStyle || '尚未填寫'}
                </span>
                <span>
                  <strong>排雷條件：</strong>
                  {analysisResult.preferences.dealBreakers.length > 0
                    ? analysisResult.preferences.dealBreakers.join('、')
                    : '尚未填寫'}
                </span>
              </div>

              <div className="explore-actions">
                <button
                  type="button"
                  className="explore-button explore-button--primary"
                  onClick={() => navigate('/jobs')}
                >
                  <Briefcase size={18} aria-hidden="true" />
                  前往職缺媒合（功能二）
                </button>

                {remainingExtraQuestions.length > 0 && (
                  <button
                    type="button"
                    className="explore-button"
                    onClick={handleAddExtraQuestions}
                  >
                    <Plus size={18} aria-hidden="true" />
                    再多探索 {Math.min(3, remainingExtraQuestions.length)} 題（讓分析更精準）
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="explore-answers-review">
            <div className="explore-answers-review__header">
              <h3>你的作答紀錄（共 {activeQuestions.length} 題）</h3>
              <button
                type="button"
                className="explore-button explore-button--small"
                onClick={handleRestart}
              >
                全部重新開始
              </button>
            </div>
            <dl>
              {activeQuestions.map((q, idx) => {
                const a = answers[q.id]
                return (
                  <div key={q.id} className="explore-summary__item">
                    <div className="explore-summary__item-head">
                      <dt>
                        {idx + 1}. {q.prompt}
                      </dt>
                      <button
                        type="button"
                        className="explore-edit-link"
                        onClick={() => handleStartSingleEdit(q, idx)}
                      >
                        <Pencil size={14} aria-hidden="true" />
                        修改此題
                      </button>
                    </div>
                    <dd>
                      {a?.choice && <strong>{a.choice}</strong>}
                      {a?.text && <span>{a.text}</span>}
                    </dd>
                  </div>
                )
              })}
            </dl>
          </div>
        </section>
      )}
    </>
  )
}