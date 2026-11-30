import type { KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, Check } from 'lucide-react'
import type { Answer, Dimension, Question } from '../types'
import './QuestionCard.css'

const MAX_TEXT_LENGTH = 500

interface QuestionCardProps {
  question: Question
  dimension: Dimension
  /** 目前是第幾題（從 0 開始） */
  index: number
  total: number
  /** 這題目前的回答，尚未作答時為 undefined */
  value: Answer | undefined
  onChange: (answer: Answer) => void
  onNext: () => void
  /** 第一題不用傳，就不會顯示「上一題」 */
  onBack?: () => void
  /** 是否為從總覽頁進入的「單題修改模式」 */
  isEditing?: boolean
  /** 單題修改模式下點擊「取消修改」的處理函式 */
  onCancelEdit?: () => void
}

export function QuestionCard({
  question,
  dimension,
  index,
  total,
  value,
  onChange,
  onNext,
  onBack,
  isEditing = false,
  onCancelEdit,
}: QuestionCardProps) {
  const text = value?.text ?? ''
  const choice = value?.choice
  const isLast = index === total - 1
  const promptId = `${question.id}-prompt`
  const textId = `${question.id}-text`

  // 文字題：至少要有內容；選擇題：一定要選一項，補充文字為選填
  const canProceed =
    question.type === 'choice' ? Boolean(choice) : text.trim().length > 0

  const update = (patch: Partial<Omit<Answer, 'questionId'>>) => {
    onChange({ questionId: question.id, text, choice, ...patch })
  }

  const handleSuggestionClick = (suggestion: string) => {
    const trimmed = text.trim()
    if (!trimmed) {
      update({ text: `${suggestion}：` })
      return
    }
    if (!trimmed.includes(suggestion)) {
      update({ text: `${trimmed}\n${suggestion}：` })
    }
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && canProceed) {
      event.preventDefault()
      onNext()
    }
  }

  return (
    <section className="question-card" aria-labelledby={promptId}>
      <div
        className="question-card__track"
        role="progressbar"
        aria-label="問答進度"
        aria-valuemin={1}
        aria-valuemax={total}
        aria-valuenow={index + 1}
      >
        <div
          className="question-card__bar"
          style={{ width: `${((index + 1) / total) * 100}%` }}
        />
      </div>

      <p className="question-card__meta">
        <span>
          {dimension.title}
          {isEditing ? '（單題修改中）' : ''}
        </span>
        <span>
          第 {index + 1} 題，共 {total} 題
        </span>
      </p>

      <h2 id={promptId} className="question-card__prompt">
        {question.prompt}
      </h2>
      {question.hint && <p className="question-card__hint">{question.hint}</p>}

      {question.type === 'choice' && (
        <div
          className="question-card__options"
          role="radiogroup"
          aria-labelledby={promptId}
        >
          {question.options.map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={choice === option}
              className="question-card__option"
              onClick={() => update({ choice: option })}
            >
              <span className="question-card__check" aria-hidden="true">
                {choice === option && <Check size={14} strokeWidth={3} />}
              </span>
              {option}
            </button>
          ))}
        </div>
      )}

      {question.suggestions && question.suggestions.length > 0 && (
        <div className="question-card__suggestions">
          <span className="question-card__suggestions-label">
            沒有頭緒嗎？點選靈感標籤快速補充：
          </span>
          <div className="question-card__chips">
            {question.suggestions.map((item) => (
              <button
                key={item}
                type="button"
                className="question-card__chip"
                onClick={() => handleSuggestionClick(item)}
              >
                + {item}
              </button>
            ))}
          </div>
        </div>
      )}

      {question.type === 'choice' && (
        <label className="question-card__label" htmlFor={textId}>
          想補充的話（選填）
        </label>
      )}
      <textarea
        id={textId}
        className="question-card__textarea"
        rows={question.type === 'choice' ? 2 : 4}
        maxLength={MAX_TEXT_LENGTH}
        value={text}
        placeholder={
          question.placeholder ??
          (question.type === 'choice'
            ? '例如：發生了什麼事、為什麼這樣選'
            : '用你自己的話寫就可以，簡單舉一個真實的小例子')
        }
        aria-labelledby={question.type === 'text' ? promptId : undefined}
        onChange={(event) => update({ text: event.target.value })}
        onKeyDown={handleKeyDown}
      />
      <p className="question-card__count">
        {text.length} / {MAX_TEXT_LENGTH}
      </p>

      <div className="question-card__actions">
        {isEditing && onCancelEdit ? (
          <button
            type="button"
            className="question-card__button question-card__button--ghost"
            onClick={onCancelEdit}
          >
            取消修改
          </button>
        ) : onBack ? (
          <button
            type="button"
            className="question-card__button question-card__button--ghost"
            onClick={onBack}
          >
            <ArrowLeft size={18} aria-hidden="true" />
            上一題
          </button>
        ) : (
          <span />
        )}

        <button
          type="button"
          className="question-card__button question-card__button--primary"
          disabled={!canProceed}
          onClick={onNext}
        >
          {isEditing
            ? '修改完成並重新分析'
            : isLast
              ? '完成並生成 AI 亮點'
              : '下一題'}
          {isEditing ? (
            <Check size={18} aria-hidden="true" />
          ) : (
            !isLast && <ArrowRight size={18} aria-hidden="true" />
          )}
        </button>
      </div>
    </section>
  )
}