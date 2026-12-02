const { test } = require('node:test')
const assert = require('node:assert/strict')
const { evaluate, hooks, clock, deferred, settle } = require('./helpers/runtime.cjs')

function media() {
  const requests = []
  const recorders = []
  const revoked = []
  let serial = 0
  class Recorder {
    static isTypeSupported(type) { return type === 'audio/webm;codecs=opus' }
    constructor(stream, options) { this.stream = stream; this.mimeType = options.mimeType; this.state = 'inactive'; recorders.push(this) }
    start() { this.state = 'recording' }
    started() { this.onstart?.() }
    stop() { this.state = 'inactive' }
    finish() {
      this.ondataavailable?.({ data: new Blob(['recorded audio']) })
      this.onstop?.()
    }
  }
  function stream() {
    const tracks = [{ stops: 0, stop() { this.stops++ } }]
    return { getTracks: () => tracks }
  }
  return {
    requests, recorders, revoked, stream,
    globals: {
      navigator: { mediaDevices: { getUserMedia() { const r = deferred(); requests.push(r); return r.promise } } },
      MediaRecorder: Recorder,
      crypto: { randomUUID: () => `attempt-${++serial}` },
      URL: { createObjectURL: () => `blob:test-${serial}`, revokeObjectURL: url => revoked.push(url) },
    },
  }
}

test('60/120 second timers use elapsed time after delayed ticks and expire only once', () => {
  for (const duration of [60, 120]) {
    const h = hooks(), c = clock()
    let expired = 0
    const { useCountdown } = evaluate('src/features/interview/hooks/useCountdown.ts', { react: h.react }, c.globals)
    const render = () => h.render(() => useCountdown(duration, () => expired++))
    let state = render()
    c.jump(20_000); c.tick()
    assert.equal(render().secondsLeft, duration, 'permission wait must not count down')
    state.start(c.globals.Date.now())
    c.jump(12_400); c.tick()
    assert.equal(render().secondsLeft, duration - 12)
    c.jump(duration * 1000)
    c.globals.document.dispatchEvent(new Event('visibilitychange'))
    state = render()
    assert.equal(state.secondsLeft, 0)
    assert.equal(state.isRunning, false)
    assert.equal(expired, 1)
    c.tick(); c.globals.window.dispatchEvent(new Event('focus'))
    assert.equal(expired, 1)
    state.reset()
    assert.equal(render().secondsLeft, duration)
    h.unmount()
    assert.equal(c.timers.size, 0)
  }
})

test('countdown freezes immediately on manual stop', () => {
  const h = hooks(), c = clock()
  const { useCountdown } = evaluate('src/features/interview/hooks/useCountdown.ts', { react: h.react }, c.globals)
  const render = () => h.render(() => useCountdown(60, () => assert.fail('stopped timer expired')))
  let state = render()
  state.start(c.globals.Date.now()); c.jump(5000); state.stop()
  state = render()
  assert.equal(state.secondsLeft, 55)
  c.jump(90_000); c.tick()
  assert.equal(render().secondsLeft, 55)
  h.unmount()
})

test('recording waits for onstart, prevents duplicate starts, plays a Blob and renews attempt ID', async () => {
  const h = hooks(), m = media(), c = clock()
  const starts = [], stops = []
  const { useRecorder } = evaluate('src/features/interview/hooks/useRecorder.ts', { react: h.react }, { ...c.globals, ...m.globals })
  const render = () => h.render(() => useRecorder({ onStart: value => starts.push(value), onStop: () => stops.push(true) }))
  let state = render()
  const first = state.start()
  await state.start()
  assert.equal(m.requests.length, 1)
  assert.equal(render().status, 'requesting')
  m.requests[0].resolve(m.stream()); await settle()
  assert.equal(starts.length, 0)
  m.recorders[0].started()
  assert.equal(await first, true)
  state = render()
  assert.equal(state.status, 'recording')
  c.jump(5100); state.stop()
  assert.equal(stops.length, 1)
  assert.equal(render().status, 'stopping')
  assert.equal(m.recorders[0].stream.getTracks()[0].stops, 1)
  c.jump(1000); m.recorders[0].finish()
  state = render()
  assert.equal(state.recording.durationSeconds, 5.1)
  assert.ok(state.recording.blob.size > 0)
  assert.equal(state.recording.mimeType, 'audio/webm;codecs=opus')
  const oldId = state.recording.attemptId
  const next = state.start()
  m.requests[1].resolve(m.stream()); await settle(); m.recorders[1].started(); await next
  state = render()
  assert.notEqual(state.attemptId, oldId)
  assert.equal(state.recording, null)
  assert.equal(m.revoked.length, 1)
  h.unmount()
  assert.equal(m.recorders[1].stream.getTracks()[0].stops, 1)
  assert.equal(m.recorders[1].state, 'inactive')
})

test('canceled or unmounted permission requests release microphone when permission resolves late', async () => {
  for (const action of ['cancel', 'unmount']) {
    const h = hooks(), m = media()
    const { useRecorder } = evaluate('src/features/interview/hooks/useRecorder.ts', { react: h.react }, m.globals)
    const state = h.render(() => useRecorder())
    const pending = state.start()
    if (action === 'cancel') state.cancel(); else h.unmount()
    const source = m.stream()
    m.requests[0].resolve(source)
    assert.equal(await pending, false)
    assert.equal(source.getTracks()[0].stops, 1)
    assert.equal(m.recorders.length, 0)
  }
})

test('permission denial and Speech preparation failure never start recording', async () => {
  for (const denied of [true, false]) {
    const h = hooks(), m = media()
    let started = false
    const { useRecorder } = evaluate('src/features/interview/hooks/useRecorder.ts', { react: h.react }, m.globals)
    const render = () => h.render(() => useRecorder({
      prepare: async () => { throw new Error('Speech unavailable') }, onStart: () => { started = true },
    }))
    const promise = render().start()
    const source = m.stream()
    if (denied) m.requests[0].reject(new DOMException('denied', 'NotAllowedError'))
    else m.requests[0].resolve(source)
    assert.equal(await promise, false)
    assert.equal(started, false)
    assert.equal(render().status, 'error')
    assert.ok(render().error)
    if (!denied) assert.equal(source.getTracks()[0].stops, 1)
    h.unmount()
  }
})

test('Speech accumulates only final segments, deduplicates, preserves final stop output and ignores old runs', async () => {
  const h = hooks(), runs = []
  const service = {
    speechErrorMessage: error => error.message,
    async startSpeechRecognition(_stream, signal, callbacks) {
      const finished = deferred()
      const session = { dispose() {}, stop: () => finished.promise }
      runs.push({ signal, callbacks, finished, session })
      return session
    },
  }
  const { useSpeechRecognition } = evaluate('src/features/interview/hooks/useSpeechRecognition.ts', { react: h.react, '../../../services/speech': service })
  const render = () => h.render(() => useSpeechRecognition())
  await render().prepare({}, new AbortController().signal)
  runs[0].callbacks.onPartial('還沒完成')
  assert.equal(render().text, '')
  runs[0].callbacks.onFinal('first', '第一句。')
  runs[0].callbacks.onFinal('first', '重複。')
  assert.equal(render().text, '第一句。')
  const stopping = render().stop()
  assert.equal(render().status, 'stopping')
  runs[0].callbacks.onFinal('last', '最後一句。')
  runs[0].finished.resolve(); await stopping
  assert.equal(render().text, '第一句。\n最後一句。')
  assert.equal(render().status, 'done')
  await render().prepare({}, new AbortController().signal)
  runs[0].callbacks.onFinal('stale', '舊回合不得混入。')
  assert.equal(render().text, '')
  runs[1].callbacks.onFinal('new', '新回合。')
  assert.equal(render().text, '新回合。')
  h.unmount()
  assert.equal(runs[1].signal.aborted, true)
})

test('Speech failure preserves received text and notifies recorder to stop', async () => {
  const h = hooks()
  let callbacks, stopped = 0, disposed = 0
  const service = {
    speechErrorMessage: error => error.message,
    async startSpeechRecognition(_source, _signal, cb) {
      callbacks = cb
      return { dispose: () => disposed++, stop: async () => {} }
    },
  }
  const { useSpeechRecognition } = evaluate('src/features/interview/hooks/useSpeechRecognition.ts', { react: h.react, '../../../services/speech': service })
  const render = () => h.render(() => useSpeechRecognition(() => stopped++))
  await render().prepare({}, new AbortController().signal)
  callbacks.onFinal('one', '已收到的文字。')
  callbacks.onFailure('網路中斷')
  assert.equal(render().text, '已收到的文字。')
  assert.equal(render().status, 'error')
  assert.equal(stopped, 1)
  assert.equal(disposed, 1)
  h.unmount()
})
