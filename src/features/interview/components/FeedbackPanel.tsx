import { useId } from 'react'
import { ArrowUpRight, AudioLines, ListChecks, Sparkles } from 'lucide-react'
import type {
  InterviewFeedback, InterviewQuestion, InterviewRubric, InterviewTranscript,
} from '../../../../backend/src/features/interview/interview-types'
import { measuredValue, prepareFeedback } from '../feedback'
import type { SpeechMetrics } from '../feedback'
import { EvidenceCard } from './EvidenceCard'
import { ScoreCard } from './ScoreCard'

interface FeedbackPanelProps {
  feedback: InterviewFeedback | null
  question: InterviewQuestion | null
  rubric: InterviewRubric | null
  transcript: InterviewTranscript | null
  speechMetrics?: SpeechMetrics | null
  loading?: boolean
  error?: string | null
  onRetry?: () => void
}

export function FeedbackPanel({
  feedback, question, rubric, transcript, speechMetrics, loading = false, error, onRetry,
}: FeedbackPanelProps) {
  const titleId = useId()
  const view = prepareFeedback(feedback, question, rubric, transcript)
  const criteria = view.status === 'ready' ? view.criteria : []
  const applicable = criteria.filter(({ item }) => item.applicable)
  const strengths = applicable.filter(({ item }) => item.level! >= 2 && item.evidence_quote !== null)
  const improvements = applicable.filter(({ item }) => item.level! < 3)
  const actions = [...applicable].sort((a, b) => a.item.level! - b.item.level!)
  const metrics = speechMetrics?.attempt_id === transcript?.attempt_id ? speechMetrics : null
  const showResult = !loading && !error && view.status === 'ready'

  return (
    <section className="panel feedback-panel" aria-labelledby={titleId} aria-busy={loading}>
      <header className="feedback-header">
        <div>
          <p className="eyebrow">REFLECT & GROW</p>
          <h2 id={titleId}><Sparkles size={22} aria-hidden="true" />AI 面試回饋</h2>
          <p className="feedback-copy">從回答原句出發，找到下一次練習的方向。</p>
        </div>
        {showResult && <span className={`feedback-source ${feedback?.source === 'prewritten_demo' ? 'is-demo' : ''}`}>
          {feedback?.source === 'prewritten_demo' ? '預寫示範 · 非即時 AI 分析' : '即時 AI 評估'}
        </span>}
      </header>

      {loading ? <p className="feedback-state" role="status">正在整理 AI 回饋，請稍候…</p>
        : error ? <div className="feedback-state" role="alert">
          <p>{error}</p>
          {onRetry && <button type="button" className="button login-button" onClick={onRetry}>重新分析</button>}
        </div>
          : view.status === 'stale' ? <p className="feedback-state" role="status">
            逐字稿或回答回合已變更，先前回饋已過期。請確認最新內容後重新分析。
          </p>
            : view.status === 'invalid' ? <p className="feedback-state" role="alert">
              回饋的題目、評估項目或原句證據未通過核對，暫不顯示結果。請重新取得評估。
            </p>
              : view.status === 'empty' && <p className="feedback-state" role="status">
                {transcript?.status === 'confirmed'
                  ? '回答內容已確認，請按「取得 AI 回饋」開始分析。'
                  : '請先完成回答並確認逐字稿，才能取得本次回饋。'}
              </p>}

      {showResult && <>
        <section className="feedback-overall" aria-label="整體表現 Overall Feedback">
          <p className="eyebrow">OVERALL FEEDBACK</p>
          <h3>整體表現</h3>
          <p>{applicable.length === 0 ? '本次評估項目皆不適用，請參考各面向的不適用原因。'
            : `本次 ${applicable.length} 個適用面向中，${applicable.filter(({ item }) => item.level! >= 2).length} 個達到基本完整以上。`}
            {improvements.length > 0 && ` 下次可先練習「${actions[0].criterion.name}」，再依下方建議補充內容。`}
            {applicable.length > 0 && improvements.length === 0 && ' 各面向皆已充分呈現，可依下方建議繼續練習。'}
          </p>
          <span className="feedback-caption">依各面向等級整理，未另計總分；等級描述的是這份回答的內容。</span>
        </section>

        <section className="feedback-section" aria-label="各面向評估 Evaluation Criteria">
          <p className="eyebrow">EVALUATION CRITERIA</p>
          <h3><ListChecks size={19} aria-hidden="true" />各面向評估</h3>
          <p className="feedback-copy">0 尚未呈現 · 1 有待補強 · 2 基本完整 · 3 表現充分 · N/A 不適用</p>
          <div className="feedback-score-grid">{criteria.map(entry => <ScoreCard key={entry.criterion.criterion_id} {...entry} />)}</div>
        </section>

        <div className="feedback-insight-grid">
          <section className="feedback-insight" aria-label="回答優點 Strengths">
            <p className="eyebrow">STRENGTHS</p><h3>值得保留的優點</h3>
            {strengths.length === 0 ? <p className="feedback-copy">目前沒有等級達到基本完整且有原句支持的優點，請先參考改善建議。</p>
              : <ul>{strengths.map(({ criterion, item }) => <li key={criterion.criterion_id}>
                <strong>{criterion.name}</strong><p>{item.reason}</p>
              </li>)}</ul>}
          </section>
          <section className="feedback-insight feedback-improvements" aria-label="改善方向 Improvements">
            <p className="eyebrow">IMPROVEMENTS</p><h3>可以再補充的部分</h3>
            {improvements.length === 0 ? <p className="feedback-copy">{applicable.length ? '各面向皆已充分呈現，可參考下一步持續練習。' : '沒有適用的改善項目。'}</p>
              : <ul>{improvements.map(({ criterion, item }) => <li key={criterion.criterion_id}>
                <strong>{criterion.name}</strong><p>{item.reason}</p>
              </li>)}</ul>}
          </section>
        </div>

        <section className="feedback-section" aria-label="原句證據 Evidence">
          <p className="eyebrow">EVIDENCE</p><h3>讓回饋有跡可循</h3>
          <p className="feedback-copy">引用已確認的回答原句，對照評估依據與個人化練習建議。</p>
          <div className="feedback-evidence-grid">{applicable.map(entry => <EvidenceCard key={entry.criterion.criterion_id} {...entry} />)}</div>
          {applicable.length === 0 && <p className="feedback-copy">本次沒有適用的原句證據。</p>}
        </section>

        <section className="feedback-next" aria-label="下次練習 Next Action">
          <p className="eyebrow">NEXT ACTION</p><h3><ArrowUpRight size={20} aria-hidden="true" />下一次，這樣練習</h3>
          <p className="feedback-copy">依等級由低到高排列，從最需要補充的面向開始。</p>
          {actions.length === 0 ? <p>本次沒有適用的練習建議。</p>
            : <ol>{actions.map(({ criterion, item }) => <li key={criterion.criterion_id}>
              <strong>{criterion.name}</strong><p>{item.next_action}</p>
            </li>)}</ol>}
        </section>
        <details className="feedback-provenance">
          <summary>查看回饋來源與版本</summary>
          <dl>
            <div><dt>逐字稿版本</dt><dd>{feedback?.transcript_version}</dd></div>
            <div><dt>評估規準</dt><dd>{feedback?.rubric_id} · {feedback?.rubric_version}</dd></div>
            <div><dt>模型版本</dt><dd>{feedback?.model_version ?? '未提供'}</dd></div>
            <div><dt>提示詞版本</dt><dd>{feedback?.prompt_version ?? '未提供'}</dd></div>
          </dl>
        </details>
      </>}

      <section className="feedback-metrics" aria-label="客觀語音量測 Speech Metrics">
        <p className="eyebrow">SPEECH METRICS</p><h3><AudioLines size={19} aria-hidden="true" />客觀語音量測</h3>
        <p className="feedback-copy">獨立於 AI 內容評估，僅顯示本次回答實際取得的量測。</p>
        <dl className="feedback-metrics-grid">
          <div><dt>實際回答時長</dt><dd>{measuredValue(metrics?.duration_seconds, '秒')}</dd></div>
          <div><dt>語速</dt><dd>{measuredValue(metrics?.speech_rate_chars_per_minute, '字／分鐘')}</dd></div>
        </dl>
        <p className="feedback-caption">回答時長採錄音起訖時間（含停頓）；語速依語音辨識有效字數與發聲時長計算，未量測的項目顯示「未量測」。文字作答不推估語速或時長。</p>
      </section>
    </section>
  )
}
