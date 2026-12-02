import { useEffect, useRef, useState } from 'react'
import {
  Check,
  Clock3,
  Dice5,
  Mic,
  RotateCcw,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import type { InterviewDuration } from '../../types/domain'
import {
  describeInterviewError,
  drawInterviewQuestion,
  fetchInterviewTypes,
} from './interview.api'
import type {
  DrawQuestionRequest,
  DrawQuestionResponse,
  InterviewType,
  InterviewTypeId,
  InterviewUiError,
} from './interview.api'

export function InterviewPage() {
  const [types, setTypes] = useState<readonly InterviewType[]>([])
  const [typesLoading, setTypesLoading] = useState(true)
  const [typesError, setTypesError] =
    useState<InterviewUiError | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [selectedType, setSelectedType] =
    useState<InterviewTypeId | ''>('')
  const [duration, setDuration] =
    useState<InterviewDuration>(120)

  const [result, setResult] =
    useState<DrawQuestionResponse | null>(null)
  const [drawMode, setDrawMode] =
    useState<'type' | 'random' | null>(null)
  const [drawError, setDrawError] =
    useState<InterviewUiError | null>(null)

  const [draft, setDraft] = useState('')
  const [answeredIds, setAnsweredIds] = useState<string[]>([])

  const drawing = useRef(false)
  const drawController = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setTypesLoading(true)
    setTypesError(null)

    void fetchInterviewTypes(controller.signal)
      .then(items => {
        if (!active) return

        setTypes(items)
        setSelectedType(current =>
          items.some(item => item.type_id === current)
            ? current
            : items[0]?.type_id ?? '',
        )
      })
      .catch(error => {
        if (active) {
          setTypesError(describeInterviewError(error))
        }
      })
      .finally(() => {
        if (active) setTypesLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [reloadKey])

  useEffect(() => {
    return () => {
      drawController.current?.abort()
    }
  }, [])

  const isDrawing = drawMode !== null

  const canDraw =
    !typesLoading &&
    !typesError &&
    types.length > 0 &&
    !isDrawing

  const isAnswered =
    result !== null &&
    answeredIds.includes(result.question.question_id)

  function canLeaveAnswer(): boolean {
    return (
      !draft.trim() ||
      isAnswered ||
      window.confirm(
        '目前回答尚未標記完成，繼續會清空這份文字，確定繼續嗎？',
      )
    )
  }

  async function handleDraw(mode: 'type' | 'random') {
    if (drawing.current || !canDraw) return

    let input: DrawQuestionRequest

    if (mode === 'random') {
      input = {
        mode: 'random',
        answered_question_ids: answeredIds,
      }
    } else {
      if (!selectedType) return

      input = {
        mode: 'type',
        type_id: selectedType,
        answered_question_ids: answeredIds,
      }
    }

    if (!canLeaveAnswer()) return

    const controller = new AbortController()
    drawController.current = controller
    drawing.current = true

    setDrawMode(mode)
    setDrawError(null)

    try {
      const next = await drawInterviewQuestion(
        input,
        controller.signal,
      )

      if (controller.signal.aborted) return

      setResult(next)
      setSelectedType(next.type.type_id)
      setDraft('')
    } catch (error) {
      if (!controller.signal.aborted) {
        setDrawError(describeInterviewError(error))
      }
    } finally {
      drawing.current = false

      if (!controller.signal.aborted) {
        setDrawMode(null)
      }
    }
  }

  function completeQuestion() {
    if (!result || !draft.trim() || drawing.current) return

    const id = result.question.question_id

    setAnsweredIds(current =>
      current.includes(id) ? current : [...current, id],
    )
  }

  function startNewRound() {
    if (drawing.current || !canLeaveAnswer()) return

    setAnsweredIds([])
    setResult(null)
    setDraft('')
    setDrawError(null)
  }

  return (
    <>
      <PageHeading
        eyebrow="PRACTICE YOUR STORY"
        title="模擬面試"
        description="選擇題目與回答時間，練習把自己的經驗說清楚。"
      />

      <div className="interview-grid">
        <section className="panel interview-settings">
          <span className="pill subtle">選題與時間設定</span>
          <h2>準備一回合練習</h2>

          {typesLoading && (
            <p role="status">正在載入題型…</p>
          )}

          {typesError && (
            <div role="alert">
              <p>{typesError.message}</p>
              <button
                type="button"
                className="button login-button"
                disabled={typesLoading}
                onClick={() => setReloadKey(value => value + 1)}
              >
                重新載入題型
              </button>
            </div>
          )}

          {!typesLoading && !typesError && types.length === 0 && (
            <p role="status">目前沒有可用的題型。</p>
          )}

          <fieldset
            className="duration-field"
            disabled={!canDraw}
          >
            <legend>下一題題型</legend>

            <select
              aria-label="選擇下一題題型"
              value={selectedType}
              style={{
                width: '100%',
                padding: 12,
                border: '1px solid var(--line)',
                borderRadius: 8,
                background: 'white',
              }}
              onChange={event => {
                const next = types.find(
                  item => item.type_id === event.target.value,
                )
                if (next) setSelectedType(next.type_id)
              }}
            >
              <option value="" disabled>
                請選擇題型
              </option>

              {types.map(type => (
                <option key={type.type_id} value={type.type_id}>
                  {type.name}
                </option>
              ))}
            </select>
          </fieldset>

          <div
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              className="button primary"
              disabled={!canDraw || !selectedType}
              onClick={() => {
                void handleDraw('type')
              }}
            >
              {drawMode === 'type'
                ? '抽題中…'
                : '指定題型抽題'}
            </button>

            <button
              type="button"
              className="button login-button"
              disabled={!canDraw}
              onClick={() => {
                void handleDraw('random')
              }}
            >
              <Dice5 size={18} />
              {drawMode === 'random' ? '抽題中…' : '隨機抽題'}
            </button>
          </div>

          {drawError && (
            <p role="alert" style={{ marginTop: 16 }}>
              {drawError.message}
            </p>
          )}

          <p className="small muted">
            隨機模式先從仍有題目的題型等機率抽選，再抽出一題。
          </p>

          <fieldset
            className="duration-field"
            disabled={isDrawing}
          >
            <legend>
              <Clock3 size={17} />
              回答時間
            </legend>

            <div className="segmented">
              {([60, 120] as const).map(seconds => (
                <button
                  key={seconds}
                  type="button"
                  aria-pressed={duration === seconds}
                  className={
                    duration === seconds ? 'selected' : ''
                  }
                  onClick={() => setDuration(seconds)}
                >
                  {seconds} 秒
                </button>
              ))}
            </div>
          </fieldset>

          <div
            className="timer"
            aria-label={`設定回答時間 ${duration} 秒`}
          >
            {duration === 120 ? '02' : '01'}
            <span>:</span>
            00
          </div>

          <p className="small muted">
            這是回答時間設定，尚未開始倒數或錄音。
          </p>

          <button
            type="button"
            className="button primary wide"
            disabled
          >
            <Mic size={17} />
            錄音功能尚未串接
          </button>

          <p className="small muted" role="status">
            本輪已完成 {answeredIds.length} 題
          </p>

          <button
            type="button"
            className="button login-button"
            disabled={
              isDrawing ||
              (!result && answeredIds.length === 0)
            }
            onClick={startNewRound}
          >
            <RotateCcw size={16} />
            重新開始一輪
          </button>
        </section>

        <section
          className="panel interview-settings"
          aria-busy={isDrawing}
        >
          <h2>目前題目</h2>

          <div
            className="question-preview"
            aria-live="polite"
          >
            <h3>
              {result?.question.text ??
                '選好題型，或按骰子隨機抽一題。'}
            </h3>

            {result && (
              <p>
                題型：{result.type.name}
                {isAnswered ? ' · 本題已完成' : ''}
              </p>
            )}
          </div>

          {result && (
            <details style={{ marginBottom: 20 }}>
              <summary>查看本題評估重點</summary>
              <ul>
                {result.rubric.criteria.map(item => (
                  <li key={item.criterion_id}>
                    <strong>{item.name}</strong>
                    ：{item.description}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <label htmlFor="interview-answer">
            文字練習
          </label>

          <textarea
            id="interview-answer"
            rows={8}
            value={draft}
            disabled={!result || isDrawing}
            aria-describedby="interview-answer-note"
            placeholder="抽題後，可以先在這裡練習文字回答。"
            style={{
              width: '100%',
              marginTop: 10,
              padding: 14,
              border: '1px solid var(--line)',
              borderRadius: 10,
              resize: 'vertical',
            }}
            onChange={event => {
              setDraft(event.target.value)

              if (result) {
                setAnsweredIds(current =>
                  current.filter(
                    id => id !== result.question.question_id,
                  ),
                )
              }
            }}
          />

          <p
            id="interview-answer-note"
            className="small muted"
          >
            回答與本輪紀錄只暫存在此頁面；離開或重新整理後會清除。
          </p>

          <button
            type="button"
            className="button primary"
            disabled={
              !result ||
              !draft.trim() ||
              isDrawing ||
              isAnswered
            }
            onClick={completeQuestion}
          >
            <Check size={17} />
            {isAnswered ? '本題已完成' : '標記本題已練習'}
          </button>

          <p className="small muted">
            標記完成後，後續抽題會排除本題；這不會送出 AI 分析。
          </p>
        </section>
      </div>

      <section
        className="panel"
        style={{ marginTop: 24, padding: 24 }}
      >
        <h2>AI 回饋</h2>
        <p className="muted">
          AI 評估尚未串接，目前沒有分析結果。
        </p>
      </section>
    </>
  )
}