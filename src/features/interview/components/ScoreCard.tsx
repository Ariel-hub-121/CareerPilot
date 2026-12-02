import { LEVEL_LABELS } from '../feedback'
import type { EvaluatedCriterion } from '../feedback'

export function ScoreCard({ criterion, item }: EvaluatedCriterion) {
  const level = item.applicable ? item.level : null
  return (
    <article className="feedback-score">
      <div className="feedback-card-heading">
        <h4>{criterion.name}</h4>
        <span className={`feedback-level feedback-level-${level ?? 'na'}`}>
          {level === null ? 'N/A · 不適用' : `${level} · ${LEVEL_LABELS[level]}`}
        </span>
      </div>
      <p className="feedback-copy">{item.reason}</p>
      <details className="feedback-rubric">
        <summary>查看評估標準</summary>
        <p>{criterion.description}</p>
        {level !== null && <p><strong>本次等級：</strong>{criterion.levels[level]}</p>}
      </details>
    </article>
  )
}
