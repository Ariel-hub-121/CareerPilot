const { test } = require('node:test')
const assert = require('node:assert/strict')
const { evaluate, hooks } = require('./helpers/runtime.cjs')

function editor() {
  const h = hooks()
  const { useTranscriptEditor } = evaluate('src/features/interview/hooks/useTranscriptEditor.ts', { react: h.react })
  const render = () => h.render(useTranscriptEditor)
  return { render, h }
}

function feedback(transcript) {
  return {
    feedback_id: 'synthetic-feedback', attempt_id: transcript.attempt_id,
    transcript_version: transcript.transcript_version, status: 'valid', items: [],
    question_id: 'fixture-question', question_version: '1', rubric_id: 'fixture-rubric', rubric_version: '1',
    source: 'prewritten_demo', model_version: null, prompt_version: null, created_at: '2026-12-02T00:00:00Z',
  }
}

test('blank and whitespace-only answers cannot be confirmed or used for analysis', () => {
  const { render } = editor()
  assert.equal(render().confirm(), false)
  assert.equal(render().analysisInput, null)
  render().edit(' \n\t ')
  assert.equal(render().confirm(), false)
  assert.equal(render().transcript.status, 'draft')
  assert.equal(render().transcript.confirmed_text, null)
  assert.equal(render().analysisInput, null)
})

test('manual answers have distinct IDs, a string version and no raw speech; confirmation preserves exact text', () => {
  const { render } = editor()
  const text = '  我在專題中整理訪談資料。\n最後製作了一份報告。  '
  render().edit(text)
  const draft = render().transcript
  assert.ok(draft.transcript_id)
  assert.ok(draft.attempt_id)
  assert.notEqual(draft.transcript_id, draft.attempt_id)
  assert.equal(draft.transcript_version, '1')
  assert.equal(draft.raw_text, null)
  assert.equal(draft.status, 'draft')
  assert.equal(draft.confirmed_text, null)
  assert.equal(render().analysisInput, null)
  assert.equal(render().confirm(), true)
  const confirmed = render().transcript
  assert.equal(confirmed.transcript_id, draft.transcript_id)
  assert.equal(confirmed.transcript_version, draft.transcript_version)
  assert.equal(confirmed.confirmed_text, text)
  assert.ok(Number.isFinite(Date.parse(confirmed.confirmed_at)))
  assert.equal(JSON.stringify(render().analysisInput), JSON.stringify({
    transcript_id: draft.transcript_id, transcript_version: '1', attempt_id: draft.attempt_id, confirmed_text: text,
  }))
  assert.ok(!('raw_text' in render().analysisInput))
  assert.ok(!('draft_text' in render().analysisInput))
})

test('Speech results remain unconfirmed until capture finishes; correction never overwrites the original', () => {
  const { render } = editor()
  render().begin('audio-attempt', 'azure_speech')
  render().receiveSpeech('audio-attempt', '第一句。')
  render().edit('收音時不應接受編輯')
  assert.equal(render().transcript.draft_text, '第一句。')
  assert.equal(render().confirm(), false)
  render().receiveSpeech('old-attempt', '舊回合')
  render().receiveSpeech('audio-attempt', '第一句。\n辨視可能出錯。')
  render().finishSpeech('audio-attempt')
  const raw = render().transcript.raw_text
  const previousVersion = render().transcript.transcript_version
  render().edit('第一句。\n辨識可能出錯。')
  assert.equal(render().transcript.raw_text, raw)
  assert.notEqual(render().transcript.transcript_version, previousVersion)
  render().receiveSpeech('audio-attempt', '收尾後的遲到事件')
  assert.equal(render().transcript.raw_text, raw)
  assert.equal(render().transcript.draft_text, '第一句。\n辨識可能出錯。')
  assert.equal(render().confirm(), true)
  assert.equal(render().analysisInput.confirmed_text, '第一句。\n辨識可能出錯。')
})

test('editing a confirmed answer clears confirmation, advances the version and marks existing feedback stale', () => {
  const { render } = editor()
  render().edit('原本確認的回答。')
  render().confirm()
  const original = render().transcript
  const oldFeedback = feedback(original)
  assert.equal(render().acceptFeedback(oldFeedback), true)
  render().edit('重新修改的回答。')
  const changed = render().transcript
  assert.equal(changed.transcript_id, original.transcript_id)
  assert.equal(changed.attempt_id, original.attempt_id)
  assert.equal(changed.transcript_version, '2')
  assert.equal(changed.status, 'draft')
  assert.equal(changed.confirmed_text, null)
  assert.equal(changed.confirmed_at, null)
  assert.equal(render().analysisInput, null)
  assert.equal(render().feedback.status, 'stale')
  assert.equal(oldFeedback.status, 'valid', 'state changes must not mutate previously returned feedback')
  assert.equal(render().acceptFeedback(oldFeedback), false)
  render().confirm()
  assert.equal(render().feedback.status, 'stale', 'confirming does not regenerate feedback')
  assert.equal(render().acceptFeedback(oldFeedback), false)
  assert.equal(render().acceptFeedback(feedback(render().transcript)), true)
  assert.equal(render().feedback.status, 'valid')
})

test('no-op edits preserve confirmation, but reverting real edits never revalidates old feedback', () => {
  const { render } = editor()
  render().edit('已確認的文字。')
  render().confirm()
  const first = render().transcript
  const firstFeedback = feedback(first)
  render().acceptFeedback(firstFeedback)
  render().edit(first.draft_text)
  render().confirm()
  assert.equal(render().transcript, first)
  assert.equal(render().feedback.status, 'valid')
  render().edit('暫時修改。')
  render().edit(first.draft_text)
  render().confirm()
  assert.equal(render().transcript.transcript_version, '3')
  assert.equal(render().feedback.status, 'stale')
  assert.equal(render().acceptFeedback(firstFeedback), false)
})

test('new recording attempts and resets cannot accept feedback or Speech events from older answers', () => {
  const { render } = editor()
  render().edit('前次的文字回答。')
  render().confirm()
  const oldTranscript = render().transcript
  const oldFeedback = feedback(oldTranscript)
  render().acceptFeedback(oldFeedback)
  render().begin('new-audio-attempt', 'azure_speech')
  assert.notEqual(render().transcript.transcript_id, oldTranscript.transcript_id)
  assert.equal(render().transcript.transcript_version, '1')
  assert.equal(render().transcript.confirmed_text, null)
  assert.equal(render().feedback.status, 'stale')
  render().receiveSpeech(oldTranscript.attempt_id, '舊辨識')
  assert.equal(render().transcript.raw_text, '')
  render().receiveSpeech('new-audio-attempt', '新的回答。')
  render().finishSpeech('new-audio-attempt')
  render().confirm()
  assert.equal(render().acceptFeedback(oldFeedback), false)
  render().reset()
  assert.equal(render().transcript, null)
  assert.equal(render().feedback, null)
  assert.equal(render().analysisInput, null)
})

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...nodes(tree.props?.children)]
}

test('TranscriptEditor shows a read-only original, disables premature confirmation and displays stale feedback', () => {
  const jsx = (type, props) => ({ type, props })
  const { TranscriptEditor } = evaluate('src/features/interview/components/TranscriptEditor.tsx', {
    'react/jsx-runtime': { jsx, jsxs: jsx },
  })
  const { render } = editor()
  render().begin('attempt', 'azure_speech')
  render().receiveSpeech('attempt', 'Azure 原始稿。')
  render().finishSpeech('attempt')
  render().edit('使用者校正稿。')
  const changed = [], confirmed = []
  const props = {
    transcript: render().transcript, disabled: false, feedbackStatus: 'stale',
    onChange: value => changed.push(value), onConfirm: () => confirmed.push(true),
  }
  let view = nodes(TranscriptEditor(props))
  assert.equal(view.find(node => node.type === 'textarea').props.value, '使用者校正稿。')
  assert.equal(view.find(node => node.type === 'pre').props.children, 'Azure 原始稿。')
  assert.equal(view.filter(node => node.type === 'textarea').length, 1)
  assert.ok(view.some(node => node.props.role === 'status' && String(node.props.children).includes('待更新')))
  view.find(node => node.type === 'textarea').props.onChange({ target: { value: '再次校正。' } })
  view.find(node => node.type === 'button').props.onClick()
  assert.deepEqual(changed, ['再次校正。'])
  assert.equal(confirmed.length, 1)
  view = nodes(TranscriptEditor({ ...props, disabled: true }))
  assert.equal(view.find(node => node.type === 'textarea').props.disabled, true)
  assert.equal(view.find(node => node.type === 'button').props.disabled, true)
  view = nodes(TranscriptEditor({ ...props, transcript: null }))
  assert.equal(view.find(node => node.type === 'button').props.disabled, true)
  render().confirm()
  view = nodes(TranscriptEditor({ ...props, transcript: render().transcript }))
  assert.equal(view.find(node => node.type === 'button').props.children, '已確認回答內容')
  assert.equal(view.find(node => node.type === 'button').props.disabled, true)
})
