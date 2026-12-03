const { test } = require('node:test')
const assert = require('node:assert/strict')
const { evaluate, hooks, deferred, settle } = require('./helpers/runtime.cjs')
const helpers = evaluate('src/features/interview/feedback.ts', {})
const demo = evaluate('src/features/interview/feedback-demo.ts', {})

function context() {
  return structuredClone({
    answer: { attempt_id: demo.demoTranscript.attempt_id, transcript_id: demo.demoTranscript.transcript_id,
      transcript_version: '1', confirmed_text: demo.demoTranscript.confirmed_text },
    question: demo.demoQuestion, rubric: demo.demoRubric,
  })
}
function validFeedback() {
  return { ...structuredClone(demo.demoFeedback), source: 'live_ai', model_version: 'synthetic-model', prompt_version: '1.0.0' }
}
function api(options = {}) {
  const requests = []
  class ApiError extends Error { constructor(body) { super(body.message); Object.assign(this, body) } }
  const service = evaluate('src/features/interview/interview.api.ts', {
    '../../services/api': { ApiError, apiRequest: async (...args) => {
      requests.push(args)
      return { feedback: options.feedback ?? validFeedback() }
    } },
    './feedback': helpers,
    '../auth/auth': { auth: { currentUser: options.signedOut ? null : {} }, getIdToken: async () => 'synthetic-firebase-token' },
  })
  return { ...service, requests }
}

test('analysis API sends only confirmed text and correlation IDs with Firebase authentication', async () => {
  const service = api(), c = context()
  c.answer.confirmed_text = `  ${c.answer.confirmed_text}  `
  const feedback = await service.evaluateInterviewAnswer(c.answer, c.question, c.rubric)
  assert.equal(feedback.source, 'live_ai')
  const [path, init, token] = service.requests[0]
  assert.equal(path, 'interview/evaluate')
  assert.equal(init.method, 'POST')
  assert.equal(token, 'synthetic-firebase-token')
  const body = JSON.parse(init.body)
  assert.deepEqual(Object.keys(body).sort(), ['attempt_id', 'confirmed_text', 'question_id', 'question_version', 'transcript_version'])
  assert.equal(body.confirmed_text, c.answer.confirmed_text, 'confirmed whitespace must be preserved')
})

test('signed-out guests can submit confirmed answers without token while blank and oversized answers are rejected', async () => {
  const c = context(), signedOut = api({ signedOut: true })
  const feedback = await signedOut.evaluateInterviewAnswer(c.answer, c.question, c.rubric)
  assert.equal(feedback.source, 'live_ai')
  assert.equal(signedOut.requests.length, 1)
  assert.equal(signedOut.requests[0][2], undefined)
  for (const confirmed_text of [' ', 'a'.repeat(10001)]) {
    const service = api()
    await assert.rejects(() => service.evaluateInterviewAnswer({ ...c.answer, confirmed_text }, c.question, c.rubric), /10,000/)
    assert.equal(service.requests.length, 0)
  }
})

test('demo, wrong-version and fabricated evidence responses cannot become real feedback', async () => {
  const c = context()
  for (const change of [
    f => { f.source = 'prewritten_demo' }, f => { f.attempt_id = 'old' },
    f => { f.transcript_version = 'old' }, f => { f.question_id = 'old' },
    f => { f.items[0].evidence_quote = '這句話不在確認稿中。' }, f => { f.model_version = null },
  ]) {
    const feedback = validFeedback(); change(feedback)
    await assert.rejects(() => api({ feedback }).evaluateInterviewAnswer(c.answer, c.question, c.rubric), /資料格式不正確/)
  }
})

function evaluationHook() {
  const h = hooks(), requests = [], accepted = []
  let input = { ...context(), onFeedback: f => { accepted.push(f); return true } }
  const { useInterviewEvaluation } = evaluate('src/features/interview/hooks/useInterviewEvaluation.ts', {
    react: h.react,
    '../interview.api': {
      describeInterviewError: error => ({ message: error.message }),
      evaluateInterviewAnswer: (...args) => {
        const result = deferred(); requests.push({ args, ...result }); return result.promise
      },
    },
  })
  return { h, requests, accepted, render: () => h.render(() => useInterviewEvaluation(input)),
    change: values => { input = { ...input, ...values } } }
}

test('analysis prevents duplicate submissions, accepts current feedback and supports retry after failure', async () => {
  const hook = evaluationHook()
  const first = hook.render().analyze()
  void hook.render().analyze()
  assert.equal(hook.requests.length, 1)
  assert.equal(hook.render().loading, true)
  hook.requests[0].reject(new Error('暫時失敗'))
  await first
  assert.equal(hook.render().loading, false)
  assert.equal(hook.render().error, '暫時失敗')
  const second = hook.render().analyze()
  assert.equal(hook.render().error, null)
  hook.requests[1].resolve(validFeedback()); await second
  assert.equal(hook.accepted.length, 1)
  assert.equal(hook.render().loading, false)
  hook.h.unmount()
})

test('editing, changing questions and unmounting abort analysis and ignore late responses', async () => {
  for (const change of ['edit', 'question', 'unmount']) {
    const hook = evaluationHook()
    const first = hook.render().analyze()
    const signal = hook.requests[0].args[3]
    if (change === 'edit') hook.change({ answer: null })
    if (change === 'question') hook.change({ question: { ...context().question, question_id: 'another-question' } })
    if (change === 'unmount') hook.h.unmount()
    else hook.render()
    assert.equal(signal.aborted, true)
    hook.requests[0].resolve(validFeedback()); await first
    assert.equal(hook.accepted.length, 0)
    if (change !== 'unmount') {
      assert.equal(hook.render().error, null)
      assert.equal(hook.render().loading, false)
      hook.h.unmount()
    }
  }
})

test('old requests cannot clear the loading state or replace feedback from a newer answer', async () => {
  const hook = evaluationHook()
  const first = hook.render().analyze()
  hook.change({ answer: { ...context().answer, transcript_version: '2' } }); hook.render()
  const second = hook.render().analyze()
  hook.requests[0].resolve(validFeedback()); await first
  assert.equal(hook.render().loading, true)
  assert.equal(hook.accepted.length, 0)
  hook.requests[1].resolve({ ...validFeedback(), transcript_version: '2' }); await second
  assert.equal(hook.accepted[0].transcript_version, '2')
  assert.equal(hook.render().loading, false)
  hook.h.unmount(); await settle()
})
