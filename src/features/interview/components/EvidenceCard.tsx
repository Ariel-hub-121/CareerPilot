import { Quote } from 'lucide-react'
import type { EvaluatedCriterion } from '../feedback'

/** 引用文字保持原樣，缺少證據時不以 AI 改寫句代替。 */
export function EvidenceCard({ criterion, item }: EvaluatedCriterion) {
  return (
    <article className="feedback-evidence">
      <div className="feedback-card-heading">
        <h4><Quote size={16} aria-hidden="true" />{criterion.name}</h4>
        {item.evidence_quote !== null && <span className="feedback-caption">已核對確認稿原句</span>}
      </div>
      {item.evidence_quote !== null
        ? <blockquote>{item.evidence_quote}</blockquote>
        : <p className="feedback-no-evidence">證據不足：此面向沒有可引用的回答原句。</p>}
      <p className="feedback-copy"><strong>評估依據：</strong>{item.reason}</p>
      <div className="feedback-evidence-action">
        <strong>下次可以這樣做</strong>
        <p>{item.next_action}</p>
      </div>
    </article>
  )
}
