import { useEffect, useMemo, useState } from 'react'
import {
  Briefcase,
  CheckCircle2,
  Loader2,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import { FeaturePlaceholder } from '../../shared/FeaturePlaceholder'
import { QuestionCard } from './components/QuestionCard'
import {
  CORE_QUESTIONS,
  DIMENSIONS,
  EXTRA_QUESTIONS,
  QUESTIONS,
} from './data/questions'
import { analyzeExploreAnswers } from './services/exploreApi'
import type { Answer, ExploreAnalysisResult, Question } from './types'
import './ExplorePage.css'

type Stage = 'intro' | 'questions' | 'analyzing' | 'summary'

const STORAGE_KEY = 'ncu_intern_explore_state_v1'

interface SavedExploreState {
  stage: Stage
  step: number
  activeQuestionIds: string[]
  answers: Record<string, Answer>
  analysisResult: ExploreAnalysisResult | null
  isEditingSingle?: boolean
}

function loadSavedState(): SavedExploreState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as SavedExploreState
    // 若重新整理時剛好停在 analyzing，自動退回 summary 或 questions
    if (parsed.stage === 'analyzing') {
      parsed.stage = parsed.analysisResult ? 'summary' : 'questions'
    }
    return parsed
  } catch {
    return null
  }
}

// F1 owner: teammate. Keep feature-specific components and services in this folder.
export function ExplorePage() {
  const saved = useMemo(() => loadSavedState(), [])

  const [stage, setStage] = useState<Stage>(saved?.stage ?? 'intro')
  const [step, setStep] = useState<number>(saved?.step ?? 0)
  const [activeQuestionIds, setActiveQuestionIds] = useState<string[]>(
    saved?.activeQuestionIds ?? CORE_QUESTIONS.map((q) => q.id),
  )
  const [answers, setAnswers] = useState<Record<string, Answer>>(
    saved?.answers ?? {},
  )
  const [analysisResult, setAnalysisResult] =
    useState<ExploreAnalysisResult | null>(saved?.analysisResult ?? null)
  const [isEditingSingle, setIsEditingSingle] = useState<boolean>(
    saved?.isEditingSingle ?? false,
  )
  const [editingBackup, setEditingBackup] = useState<Answer | undefined>(
    undefined,
  )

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

  // 自動同步作答進度到 localStorage，防止重整頁面遺失
  useEffect(() => {
    const stateToSave: SavedExploreState = {
      stage,
      step,
      activeQuestionIds,
      answers,
      analysisResult,
      isEditingSingle,
    }
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(stateToSave))
    } catch {
      // 忽略無痕模式或儲存空間限制錯誤
    }
  }, [
    stage,
    step,
    activeQuestionIds,
    answers,
    analysisResult,
    isEditingSingle,
  ])

  const question = activeQuestions[step]

  const runAnalysis = async (
    targetQuestions: Question[],
    targetAnswers: Record<string, Answer>,
  ) => {
    setStage('analyzing')
    const result = await analyzeExploreAnswers(targetQuestions, targetAnswers)
    setAnalysisResult(result)
    setStage('summary')
  }

  const handleNext = async () => {
    // 若為從報告頁點入的單題修改模式，按完成後直接重新分析並返回報告
    if (isEditingSingle) {
      setEditingBackup(undefined)
      setIsEditingSingle(false)
      await runAnalysis(activeQuestions, answers)
      return
    }

    if (step < activeQuestions.length - 1) {
      setStep(step + 1)
    } else {
      await runAnalysis(activeQuestions, answers)
    }
  }

  const handleStartSingleEdit = (targetQuestion: Question, idx: number) => {
    setEditingBackup(answers[targetQuestion.id])
    setIsEditingSingle(true)
    setStep(idx)
    setStage('questions')
  }

  const handleCancelSingleEdit = () => {
    if (question) {
      setAnswers((prev) => {
        const next = { ...prev }
        if (editingBackup) {
          next[question.id] = editingBackup
        } else {
          delete next[question.id]
        }
        return next
      })
    }
    setEditingBackup(undefined)
    setIsEditingSingle(false)
    setStage('summary')
  }

  const handleAddExtraQuestions = () => {
    const nextBatch = remainingExtraQuestions.slice(0, 3)
    if (nextBatch.length === 0) return
    const nextIds = [...activeQuestionIds, ...nextBatch.map((q) => q.id)]
    setIsEditingSingle(false)
    setEditingBackup(undefined)
    setActiveQuestionIds(nextIds)
    setStep(activeQuestions.length)
    setStage('questions')
  }

  const handleRestart = () => {
    localStorage.removeItem(STORAGE_KEY)
    setActiveQuestionIds(CORE_QUESTIONS.map((q) => q.id))
    setAnswers({})
    setAnalysisResult(null)
    setIsEditingSingle(false)
    setEditingBackup(undefined)
    setStep(0)
    setStage('intro')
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
          <FeaturePlaceholder
            icon={Sparkles}
            title="每一段經驗，都有值得整理的地方。"
            description="接下來，你可以透過引導問答整理經驗，由 AI 萃取個人亮點與履歷素材，並精準媒合適合的實習職缺。"
            steps={['引導問答', 'AI 個人亮點摘要', '實習職缺精準媒合']}
          />
          <div className="explore-actions">
            <button
              type="button"
              className="explore-button explore-button--primary"
              onClick={() => setStage('questions')}
            >
              {Object.keys(answers).length > 0 ? '繼續未完成的問答' : '開始問答'}
            </button>
          </div>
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
            setAnswers((prev) => ({ ...prev, [question.id]: answer }))
          }
          onNext={handleNext}
          onBack={step > 0 ? () => setStep(step - 1) : undefined}
          isEditing={isEditingSingle}
          onCancelEdit={isEditingSingle ? handleCancelSingleEdit : undefined}
        />
      )}

      {stage === 'analyzing' && (
        <section className="explore-loading" aria-live="polite">
          <Loader2 className="explore-loading__spinner" size={36} />
          <h2 className="explore-loading__title">
            Azure AI 正在為你萃取個人亮點...
          </h2>
          <p className="explore-loading__desc">
            正在整合你的經驗故事、硬實力標籤與理想實習條件，準備生成專屬分析報告。
          </p>
        </section>
      )}

      {stage === 'summary' && (
        <section className="explore-summary" aria-labelledby="explore-summary-title">
          {analysisResult && (
            <div className="explore-report">
              <div className="explore-report__badge">
                <CheckCircle2 size={16} />
                <span>AI 個人探索報告已生成（已自動儲存供職缺媒合使用）</span>
              </div>
              <h2 id="explore-summary-title" className="explore-report__headline">
                {analysisResult.headline}
              </h2>

              <div className="explore-report__group">
                <h3>推薦探索的實習方向</h3>
                <div className="explore-report__tags">
                  {analysisResult.recommendedRoles.map((role) => (
                    <span
                      key={role}
                      className="explore-report__tag explore-report__tag--accent"
                    >
                      {role}
                    </span>
                  ))}
                </div>
              </div>

              <div className="explore-report__grid">
                <div className="explore-report__group">
                  <h3>硬實力與工具</h3>
                  <div className="explore-report__tags">
                    {analysisResult.hardSkills.map((skill) => (
                      <span key={skill} className="explore-report__tag">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>

                <div className="explore-report__group">
                  <h3>軟實力與行為亮點</h3>
                  <div className="explore-report__tags">
                    {analysisResult.softSkills.map((skill) => (
                      <span key={skill} className="explore-report__tag">
                        {skill}
                      </span>
                    ))}
                  </div>
                </div>
              </div>

              <div className="explore-report__group">
                <h3>可直接放進履歷的亮點草稿</h3>
                <ul className="explore-report__bullets">
                  {analysisResult.resumeBullets.map((bullet) => (
                    <li key={bullet}>{bullet}</li>
                  ))}
                </ul>
              </div>

              <div className="explore-report__prefs">
                <span>
                  <strong>首要目標：</strong>
                  {analysisResult.preferences.primaryGoal}
                </span>
                <span>
                  <strong>偏好環境：</strong>
                  {analysisResult.preferences.workStyle}
                </span>
                <span>
                  <strong>排雷條件：</strong>
                  {analysisResult.preferences.dealBreakers.join('、')}
                </span>
              </div>

              <div className="explore-actions">
                <button
                  type="button"
                  className="explore-button explore-button--primary"
                  onClick={() => {
                    // 之後串接路由切換到功能二（職缺媒合頁面）
                    window.dispatchEvent(
                      new CustomEvent('explore:completed', {
                        detail: analysisResult,
                      }),
                    )
                  }}
                >
                  <Briefcase size={18} />
                  前往職缺媒合（功能二）
                </button>

                {remainingExtraQuestions.length > 0 && (
                  <button
                    type="button"
                    className="explore-button"
                    onClick={handleAddExtraQuestions}
                  >
                    <Plus size={18} />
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
                        <Pencil size={14} />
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