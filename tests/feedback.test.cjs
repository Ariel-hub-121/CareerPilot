const { test } = require('node:test')
const assert = require('node:assert/strict')
const React = require('react')
const jsxRuntime = require('react/jsx-runtime')
const { renderToStaticMarkup } = require('react-dom/server')
const { evaluate } = require('./helpers/runtime.cjs')

const helpers = evaluate('src/features/interview/feedback.ts', {})
const demo = evaluate('src/features/interview/feedback-demo.ts', {})
const icons = require('lucide-react')
const score = evaluate('src/features/interview/components/ScoreCard.tsx', {
  'react/jsx-runtime': jsxRuntime, '../feedback': helpers,
})
const evidence = evaluate('src/features/interview/components/EvidenceCard.tsx', {
  'react/jsx-runtime': jsxRuntime, 'lucide-react': icons,
})
const { FeedbackPanel } = evaluate('src/features/interview/components/FeedbackPanel.tsx', {
  react: React, 'react/jsx-runtime': jsxRuntime, 'lucide-react': icons,
  '../feedback': helpers, './ScoreCard': score, './EvidenceCard': evidence,
})

function props() {
  return structuredClone({
    feedback: demo.demoFeedback, question: demo.demoQuestion,
    rubric: demo.demoRubric, transcript: demo.demoTranscript,
  })
}
const view = p => helpers.prepareFeedback(p.feedback, p.question, p.rubric, p.transcript)
const render = p => renderToStaticMarkup(React.createElement(FeedbackPanel, p))

test('complete feedback renders seven sections, exact quotes and personalized actions without an aggregate score', () => {
  const p = props()
  assert.equal(view(p).status, 'ready')
  const html = render(p)
  for (const section of ['Overall Feedback', 'Evaluation Criteria', 'Strengths', 'Improvements', 'Evidence', 'Next Action', 'Speech Metrics']) {
    assert.ok(html.includes(section), section)
  }
  for (const item of p.feedback.items) {
    assert.ok(html.includes(item.evidence_quote))
    assert.ok(html.includes(item.next_action))
  }
  assert.ok(html.includes('預寫示範 · 非即時 AI 分析'))
  assert.ok(html.includes('未另計總分'))
  assert.ok(html.indexOf('<strong>結果</strong>', html.indexOf('NEXT ACTION'))
    < html.indexOf('<strong>情境</strong>', html.indexOf('NEXT ACTION')))
})

test('demo rubric remains a pinned copy of the published rubric', () => {
  const bank = require('../backend/src/data/interview-bank.json')
  const published = bank.rubrics.find(r => r.rubric_id === demo.demoRubric.rubric_id && r.rubric_version === demo.demoRubric.rubric_version)
  assert.deepEqual(JSON.parse(JSON.stringify(demo.demoRubric)), published)
})

test('empty, loading and failure states never show sample results as user feedback', () => {
  const p = props()
  p.feedback = null
  let html = render(p)
  assert.ok(html.includes('請按「取得 AI 回饋」開始分析'))
  assert.ok(!html.includes('EVALUATION CRITERIA'))
  p.transcript = null
  assert.ok(render(p).includes('請先完成回答並確認逐字稿'))
  const loading = render({ ...props(), loading: true })
  assert.ok(loading.includes('aria-busy="true"'))
  assert.ok(loading.includes('正在整理 AI 回饋'))
  assert.ok(!loading.includes(demo.demoFeedback.items[0].evidence_quote))
  html = render({ ...props(), error: '分析暫時失敗', onRetry() {} })
  assert.ok(html.includes('role="alert"'))
  assert.ok(html.includes('重新分析'))
  assert.ok(!html.includes('EVALUATION CRITERIA'))
})

test('edited, stale and mismatched attempt/transcript versions suppress previous feedback', () => {
  for (const change of [
    p => { p.feedback.status = 'stale' },
    p => { p.transcript.status = 'draft' },
    p => { p.transcript = null },
    p => { p.feedback.attempt_id = 'older-attempt' },
    p => { p.feedback.transcript_version = 'older-version' },
  ]) {
    const p = props(); change(p)
    assert.equal(view(p).status, 'stale')
    const html = render(p)
    assert.ok(html.includes('已過期'))
    assert.ok(!html.includes(demo.demoFeedback.items[0].evidence_quote))
  }
})

test('question/rubric version mismatches cannot be shown as current results', () => {
  for (const field of ['question_id', 'question_version', 'rubric_id', 'rubric_version']) {
    const p = props(); p.feedback[field] = 'different'
    assert.equal(view(p).status, 'invalid', field)
    assert.ok(!render(p).includes(p.feedback.items[0].evidence_quote))
  }
  const p = props(); p.transcript.draft_text = '未確認的不同文字'
  assert.equal(view(p).status, 'invalid')
})

test('missing, duplicate, unknown, fractional and malformed evaluation items are rejected', () => {
  for (const change of [
    p => p.feedback.items.pop(),
    p => { p.feedback.items[0] = p.feedback.items[1] },
    p => { p.feedback.items[0].criterion_id = 'unknown' },
    p => { p.feedback.items[0].level = 1.5 },
    p => { p.feedback.items[0].level = null },
    p => { p.feedback.items[0].reason = ' ' },
    p => { p.feedback.items[0].next_action = '' },
    p => { p.feedback.items[0] = null },
    p => { p.feedback.source = 'unknown' },
  ]) {
    const p = props(); change(p)
    assert.equal(view(p).status, 'invalid')
  }
})

test('fabricated, paraphrased and empty evidence never reaches the UI', () => {
  for (const quote of ['我成功提升效率 50%。', '我們訪談資料的格式不一致', '', '   ', 42]) {
    const p = props(); p.feedback.items[0].evidence_quote = quote
    assert.equal(view(p).status, 'invalid')
    assert.ok(render(p).includes('未通過核對'))
  }
})

test('level zero and N/A are distinct; missing evidence is explicit and never generates praise', () => {
  const p = props()
  p.feedback.items[0] = {
    criterion_id: 'situation', applicable: true, level: 0, evidence_quote: null,
    reason: '證據不足，未交代事件背景。', next_action: '下次先介紹事件背景。',
  }
  p.feedback.items[1] = {
    criterion_id: 'task', applicable: false, level: null, evidence_quote: null,
    reason: '本題不適用此面向。', next_action: '不需針對此面向練習。',
  }
  assert.equal(view(p).status, 'ready')
  let html = render(p)
  assert.ok(html.includes('0 · 尚未呈現'))
  assert.ok(html.includes('N/A · 不適用'))
  assert.ok(html.includes('此面向沒有可引用的回答原句'))
  assert.ok(!html.includes('不需針對此面向練習。'))
  p.feedback.items[0].level = 2
  assert.equal(view(p).status, 'invalid', 'positive levels require evidence')
  p.feedback.items[0].level = 0
  p.feedback.items[0].reason = '未提到背景'
  assert.equal(view(p).status, 'invalid', 'missing evidence needs an explicit explanation')
})

test('all N/A, all zero and fully developed responses have truthful summaries', () => {
  const p = props()
  p.feedback.items = p.feedback.items.map(item => ({ ...item, applicable: false, level: null, evidence_quote: null }))
  let html = render(p)
  assert.ok(html.includes('本次評估項目皆不適用'))
  assert.ok(!html.includes('可參考下一步持續練習'))
  p.feedback.items = p.feedback.items.map(item => ({ ...item, applicable: true, level: 0, reason: '證據不足', evidence_quote: null }))
  html = render(p)
  assert.ok(html.includes('0 個達到基本完整以上'))
  assert.ok(html.includes('目前沒有等級達到基本完整且有原句支持的優點'))
  const full = props()
  full.feedback.source = 'live_ai'
  full.feedback.items.forEach(item => { item.level = 3 })
  html = render(full)
  assert.ok(html.includes('即時 AI 評估'))
  assert.ok(html.includes('各面向皆已充分呈現'))
})

test('speech metrics require the current attempt and preserve measured zero while missing values stay unmeasured', () => {
  const p = props()
  const metrics = values => ({ attempt_id: p.transcript.attempt_id, ...values })
  assert.equal((render(p).match(/<dd>未量測<\/dd>/g) ?? []).length, 2)
  let html = render({ ...p, speechMetrics: metrics({ duration_seconds: 62.4, speech_rate_chars_per_minute: null }) })
  assert.ok(html.includes('62.4 秒'))
  assert.ok(html.includes('<dd>未量測</dd>'))
  html = render({ ...p, speechMetrics: metrics({ duration_seconds: 0, speech_rate_chars_per_minute: 180 }) })
  assert.ok(html.includes('0 秒'))
  assert.ok(html.includes('180 字／分鐘'))
  html = render({ ...p, speechMetrics: { attempt_id: 'older', duration_seconds: 99, speech_rate_chars_per_minute: 999 } })
  assert.ok(!html.includes('99 秒'))
  assert.ok(!html.includes('999 字／分鐘'))
  for (const value of [null, undefined, -1, NaN, Infinity]) assert.equal(helpers.measuredValue(value, '秒'), '未量測')
})

test('quotes are escaped as text and preserve whitespace', () => {
  const p = props()
  const quote = '第一句\n  <script>alert("text")</script>'
  p.transcript.confirmed_text = quote
  p.transcript.draft_text = quote
  p.feedback.items.forEach(item => { item.evidence_quote = quote })
  assert.equal(view(p).status, 'ready')
  const html = render(p)
  assert.ok(html.includes('第一句\n  &lt;script&gt;'))
  assert.ok(!html.includes('<script>'))
})
