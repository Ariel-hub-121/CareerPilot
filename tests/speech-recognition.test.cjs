const { test } = require('node:test')
const assert = require('node:assert/strict')
const { evaluate, hooks, clock, settle } = require('./helpers/runtime.cjs')

function microphone() {
  const track = { stops: 0, stop() { this.stops++ } }
  const copies = []
  return {
    track, copies, getTracks: () => [track],
    clone() {
      const copy = microphone()
      copies.push(copy)
      return copy
    },
  }
}

function speechService(options = {}) {
  const recognizers = [], requests = [], configs = []
  const sdk = {
    ResultReason: { RecognizedSpeech: 3, NoMatch: 0 },
    CancellationReason: { Error: 0, EndOfStream: 1 },
    CancellationErrorCode: { NoError: 0, ConnectionFailure: 5 },
    Recognizer: { enableTelemetry: value => assert.equal(value, false) },
    SpeechConfig: { fromAuthorizationToken: (token, region) => {
      assert.equal(token, 'synthetic-speech-token')
      assert.equal(region, 'eastasia')
      const config = { close() {} }
      configs.push(config)
      return config
    } },
    AudioConfig: { fromStreamInput: stream => ({ stream, close() {} }) },
    SpeechRecognizer: class {
      constructor(config, audio) { this.config = config; this.audio = audio; this.stopCalls = 0; this.closes = 0; recognizers.push(this) }
      startContinuousRecognitionAsync(success, failure) {
        this.startSuccess = success; this.startFailure = failure
        if (!options.manualStart) queueMicrotask(success)
      }
      stopContinuousRecognitionAsync(success, failure) { this.stopCalls++; this.stopSuccess = success; this.stopFailure = failure }
      close() { this.closes++ }
      partial(text) { this.recognizing?.(this, { result: { text } }) }
      final(id, text, reason = sdk.ResultReason.RecognizedSpeech, offset = 0, duration = 10_000_000) {
        this.recognized?.(this, { result: { resultId: id, text, reason, offset, duration } })
      }
      endOfStream() {
        this.canceled?.(this, { reason: sdk.CancellationReason.EndOfStream, errorCode: sdk.CancellationErrorCode.NoError })
      }
      connectionFailure() {
        this.canceled?.(this, { reason: sdk.CancellationReason.Error, errorCode: sdk.CancellationErrorCode.ConnectionFailure })
      }
    },
  }
  const currentDate = options.globals?.Date ?? Date
  const service = evaluate('src/services/speech.ts', {
    './api': {
      ApiError: class extends Error {},
      apiRequest: async (path, init, token) => {
        requests.push({ path, init, token })
        if (options.tokenError) throw options.tokenError
        return { token: 'synthetic-speech-token', region: 'eastasia', expires_at: new Date(currentDate.now() + 600_000).toISOString() }
      },
    },
    '../features/auth/auth': { auth: { currentUser: options.signedOut ? null : {} }, getIdToken: async () => 'synthetic-firebase-token' },
    'microsoft-cognitiveservices-speech-sdk': sdk,
  }, options.globals)
  return { ...service, recognizers, requests, configs }
}

test('Speech SDK uses the authenticated token API, streams partial/final results and keeps source ownership', async () => {
  const service = speechService(), source = microphone(), partial = [], finals = []
  const controller = new AbortController()
  const session = await service.startSpeechRecognition(source, controller.signal, {
    onPartial: text => partial.push(text), onFinal: (id, text) => finals.push({ id, text }),
    onFailure: () => assert.fail('unexpected failure'),
  })
  assert.equal(service.requests[0].path, 'speech/token')
  assert.equal(service.requests[0].init.method, 'POST')
  assert.equal(service.requests[0].token, 'synthetic-firebase-token')
  const recognizer = service.recognizers[0]
  assert.equal(recognizer.audio.stream, source.copies[0])
  assert.equal(recognizer.config.speechRecognitionLanguage, 'zh-TW')
  recognizer.partial('我參與')
  recognizer.final('one', ' 我參與專題。 ')
  recognizer.final('silence', '', 0)
  assert.deepEqual(partial, ['我參與', ''])
  assert.deepEqual(finals, [{ id: JSON.stringify(['one', 0, 10_000_000]), text: '我參與專題。' }])
  session.dispose()
  recognizer.final('late', '不應納入')
  assert.equal(finals.length, 1)
  assert.equal(source.track.stops, 0)
  assert.equal(source.copies[0].track.stops, 1)
  assert.equal(recognizer.closes, 1)
})

test('normal EndOfStream during stop preserves the last final result and waits before disposing', async () => {
  const service = speechService(), h = hooks(), source = microphone()
  const { useSpeechRecognition } = evaluate('src/features/interview/hooks/useSpeechRecognition.ts', {
    react: h.react, '../../../services/speech': service,
  })
  const render = () => h.render(() => useSpeechRecognition(() => assert.fail('normal stop must not fail')))
  await render().prepare(source, new AbortController().signal)
  const recognizer = service.recognizers[0]
  recognizer.final('first', '第一句。')
  recognizer.partial('最後一')
  assert.equal(render().partial, '最後一')
  const stopping = render().stop()
  recognizer.endOfStream()
  assert.equal(render().status, 'stopping')
  assert.equal(recognizer.closes, 0)
  recognizer.final('last', '最後一句。')
  recognizer.sessionStopped?.()
  assert.equal(render().status, 'stopping')
  recognizer.stopSuccess()
  await stopping
  assert.equal(render().status, 'done')
  assert.equal(render().text, '第一句。\n最後一句。')
  assert.equal(render().partial, '')
  assert.equal(render().error, null)
  assert.equal(recognizer.closes, 1)
  h.unmount()
})

test('continuous phrases sharing a request ID all reach the transcript; only the same audio segment is deduplicated', async () => {
  const service = speechService(), h = hooks()
  const { useSpeechRecognition } = evaluate('src/features/interview/hooks/useSpeechRecognition.ts', {
    react: h.react, '../../../services/speech': service,
  })
  const render = () => h.render(useSpeechRecognition)
  await render().prepare(microphone(), new AbortController().signal)
  const recognizer = service.recognizers[0]
  // The SDK may reuse its requestId as resultId for several speech.phrase messages.
  recognizer.final('shared-request', '第一句。', undefined, 0)
  recognizer.partial('第二句')
  recognizer.final('shared-request', '第二句。', undefined, 20_000_000)
  assert.equal(render().text, '第一句。\n第二句。')
  assert.equal(render().partial, '')
  recognizer.final('shared-request', '第二句。', undefined, 20_000_000)
  assert.equal(render().text, '第一句。\n第二句。', 'replayed events must not duplicate text')
  recognizer.final('shared-request', '第二句。', undefined, 40_000_000)
  assert.equal(render().text, '第一句。\n第二句。\n第二句。', 'saying the same words again is a new segment')
  const stopping = render().stop()
  recognizer.endOfStream()
  recognizer.final('shared-request', '停止時的最後一句。', undefined, 60_000_000)
  recognizer.stopSuccess()
  await stopping
  assert.equal(render().text, '第一句。\n第二句。\n第二句。\n停止時的最後一句。')
  assert.equal(render().status, 'done')
  // 3 + 3 + 3 + 8 = 17 spoken chars over 4 segments * 1s = 4s -> 255 chars/min
  assert.equal(render().speechRateCharsPerMinute, 255)
  await render().prepare(microphone(), new AbortController().signal)
  assert.equal(render().speechRateCharsPerMinute, null)
  recognizer.final('shared-request', '舊回合的遲到文字。', undefined, 80_000_000)
  assert.equal(render().text, '')
  assert.equal(render().speechRateCharsPerMinute, null)
  service.recognizers[1].final('shared-request', '新回合的第一句。', undefined, 0, 20_000_000)
  assert.equal(render().text, '新回合的第一句。')
  // 7 spoken chars over 2s -> 210 chars/min
  assert.equal(render().speechRateCharsPerMinute, 210)
  await render().prepare(microphone(), new AbortController().signal)
  service.recognizers[2].final('zero-dur', '……！？', undefined, 0, 10_000_000)
  assert.equal(render().speechRateCharsPerMinute, null, 'punctuation-only segment stays unmeasured')
  service.recognizers[2].final('bad-dur', '無效時長。', undefined, 10_000_000, 0)
  assert.equal(render().speechRateCharsPerMinute, null, 'zero duration stays unmeasured')
  h.unmount()
})

test('a real connection failure during stop reports incomplete transcription and preserves received text', async () => {
  const service = speechService(), h = hooks()
  let failures = 0
  const { useSpeechRecognition } = evaluate('src/features/interview/hooks/useSpeechRecognition.ts', {
    react: h.react, '../../../services/speech': service,
  })
  const render = () => h.render(() => useSpeechRecognition(() => failures++))
  await render().prepare(microphone(), new AbortController().signal)
  const recognizer = service.recognizers[0]
  recognizer.final('first', '已收到的內容。')
  const stopping = render().stop()
  recognizer.connectionFailure()
  await stopping
  assert.equal(failures, 1)
  assert.equal(render().status, 'error')
  assert.equal(render().text, '已收到的內容。')
  assert.match(render().error, /中斷/)
  h.unmount()
})

test('stopping twice shares the same SDK operation and aborting a pending start releases the cloned microphone', async () => {
  const service = speechService(), controller = new AbortController(), source = microphone()
  const session = await service.startSpeechRecognition(source, controller.signal, {
    onPartial() {}, onFinal() {}, onFailure() {},
  })
  const first = session.stop(), second = session.stop()
  assert.equal(first, second)
  assert.equal(service.recognizers[0].stopCalls, 1)
  service.recognizers[0].stopSuccess()
  await first
  const pending = speechService({ manualStart: true }), abort = new AbortController(), pendingSource = microphone()
  const start = pending.startSpeechRecognition(pendingSource, abort.signal, { onPartial() {}, onFinal() {}, onFailure() {} })
  await settle()
  abort.abort()
  await assert.rejects(start, error => error.name === 'AbortError')
  assert.equal(pendingSource.copies[0].track.stops, 1)
  assert.equal(pendingSource.track.stops, 0)
  assert.equal(pending.recognizers[0].closes, 1)
})

test('signed-out guests can start recognition without token while failed token requests never clone the microphone', async () => {
  const guest = speechService({ signedOut: true }), guestSource = microphone()
  const session = await guest.startSpeechRecognition(guestSource, new AbortController().signal, {
    onPartial() {}, onFinal() {}, onFailure() {},
  })
  assert.equal(guestSource.copies.length, 1)
  assert.equal(guest.recognizers.length, 1)
  session.dispose()

  const failed = speechService({ tokenError: new Error('Token service unavailable') }), failedSource = microphone()
  await assert.rejects(() => failed.startSpeechRecognition(failedSource, new AbortController().signal, {
    onPartial() {}, onFinal() {}, onFailure() {},
  }))
  assert.equal(failedSource.copies.length, 0)
  assert.equal(failed.recognizers.length, 0)
})

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...nodes(typeof tree.type === 'function' ? tree.type(tree.props) : tree.props?.children)]
}

async function interviewPage(options = {}) {
    const h = hooks(), c = clock(), source = microphone(), recorders = []
    let permissionRequests = 0
    const service = speechService({ globals: c.globals, signedOut: options.signedOut })
    const { useSpeechRecognition } = evaluate('src/features/interview/hooks/useSpeechRecognition.ts', {
      react: h.react, '../../../services/speech': service,
    })
    class MediaRecorder {
      static isTypeSupported() { return true }
      constructor() { this.state = 'inactive'; this.mimeType = 'audio/webm'; recorders.push(this) }
      start() { this.state = 'recording'; queueMicrotask(() => this.onstart?.()) }
      stop() { this.state = 'inactive' }
      finish() { this.ondataavailable?.({ data: new Blob(['synthetic audio']) }); this.onstop?.() }
    }
    const { useRecorder } = evaluate('src/features/interview/hooks/useRecorder.ts', { react: h.react }, {
      ...c.globals, MediaRecorder,
      navigator: { mediaDevices: { getUserMedia: async () => {
        permissionRequests++
        if (options.denyMicrophone) throw new DOMException('denied', 'NotAllowedError')
        return source
      } } },
      crypto: { randomUUID: () => 'attempt-id' },
      URL: { createObjectURL: () => 'blob:test', revokeObjectURL() {} },
    })
    const { useCountdown } = evaluate('src/features/interview/hooks/useCountdown.ts', { react: h.react }, c.globals)
    const AudioRecorder = () => null
    const FeedbackPanel = () => null
    const jsx = (type, props) => ({ type, props })
    const { TranscriptEditor } = evaluate('src/features/interview/components/TranscriptEditor.tsx', {
      'react/jsx-runtime': { jsx, jsxs: jsx },
    })
    const { useTranscriptEditor } = evaluate('src/features/interview/hooks/useTranscriptEditor.ts', { react: h.react })
    const evaluations = []
    const evaluationApi = {
      describeInterviewError: error => ({ message: error.message }),
      evaluateInterviewAnswer: async (answer, question) => {
        evaluations.push({ answer, question })
        return {
          feedback_id: 'synthetic-live-feedback', ...answer,
          question_id: question.question_id, question_version: '1', rubric_id: 'fixture-rubric', rubric_version: '1',
          items: [], source: 'live_ai', status: 'valid', model_version: 'synthetic-model', prompt_version: '1',
          created_at: '2026-12-02T00:00:00Z',
        }
      },
    }
    const { useInterviewEvaluation } = evaluate('src/features/interview/hooks/useInterviewEvaluation.ts', {
      react: h.react, '../interview.api': evaluationApi,
    })
    const type = { type_id: 'personal', name: '個人背景' }
    const { InterviewPage } = evaluate('src/features/interview/InterviewPage.tsx', {
      react: h.react,
      'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
      'react-router-dom': { Link: 'Link' },
      'lucide-react': {
        Check: 'Check', Clock3: 'Clock3', Dice5: 'Dice5', LogIn: 'LogIn',
        RotateCcw: 'RotateCcw', Save: 'Save', Sparkles: 'Sparkles', Upload: 'Upload',
      },
      '../../shared/PageHeading': { PageHeading: 'PageHeading' },
      '../auth/AuthProvider': {
        useAuth: () => ({ status: 'authenticated', user: { uid: 'test-uid', displayName: 'Test', photoURL: null }, pendingAction: null, requestSignIn: () => undefined, requestSignOut: () => undefined }),
      },
      './interview.api': {
        fetchInterviewTypes: async () => [type],
        drawInterviewQuestion: async () => ({ type, question: { question_id: 'q1', text: '請自我介紹。' }, rubric: { criteria: [] } }),
        describeInterviewError: error => ({ message: error.message }),
      },
      './interviewHistory.api': {
        AUDIO_CONSENT_VERSION: 'v1',
        saveInterviewHistory: async () => ({ ok: true, attempt_id: 'a1' }),
        uploadInterviewAudio: async () => ({ ok: true, attempt_id: 'a1', audio_status: 'saved', expires_at: '2027-01-01T00:00:00Z' }),
      },
      './components/AudioRecorder': { AudioRecorder },
      './components/TranscriptEditor': { TranscriptEditor },
      './components/FeedbackPanel': { FeedbackPanel },
      './feedback-demo': evaluate('src/features/interview/feedback-demo.ts', {}),
      './hooks/useRecorder': { useRecorder }, './hooks/useCountdown': { useCountdown },
      './hooks/useSpeechRecognition': { useSpeechRecognition },
      './hooks/useTranscriptEditor': { useTranscriptEditor },
      './hooks/useInterviewEvaluation': { useInterviewEvaluation },
    }, c.globals)
    const render = () => nodes(h.render(InterviewPage))
    render(); await settle()
    return { h, c, source, recorders, service, render, AudioRecorder, TranscriptEditor, FeedbackPanel, evaluations,
      get permissionRequests() { return permissionRequests } }
}

test('interview page defaults to live transcription and displays the complete editable transcript after manual or timed stop', async () => {
  for (const timed of [false, true]) {
    const { h, c, recorders, service, render, AudioRecorder, TranscriptEditor, FeedbackPanel } = await interviewPage()
    let view = render()
    assert.equal(view.find(node => node.type === 'input' && node.props.type === 'checkbox').props.checked, true)
    view.find(node => node.type === 'button' && node.props.children === '指定題型抽題').props.onClick()
    await settle(); view = render()
    view.find(node => node.type === AudioRecorder).props.onStart()
    await settle(); view = render()
    assert.equal(view.find(node => node.type === AudioRecorder).props.recorder.status, 'recording')
    const recognizer = service.recognizers[0]
    recognizer.partial('我正在')
    view = render()
    assert.ok(view.some(node => node.props.role === 'status' && node.props.children?.includes('我正在')))
    recognizer.final('continuous-request', '我正在做專題。', undefined, 0)
    view = render()
    assert.equal(view.find(node => node.type === 'textarea').props.value, '我正在做專題。')
    if (timed) { c.jump(120_000); c.tick() }
    else view.find(node => node.type === AudioRecorder).props.recorder.stop()
    recorders[0].finish()
    view = render()
    assert.equal(view.find(node => node.type === 'textarea').props.disabled, true, 'editing waits for the final result')
    assert.equal(view.find(node => node.type === 'button' && node.props.children === '確認回答內容').props.disabled, true)
    assert.ok(view.some(node => node.props.role === 'status' && String(node.props.children).includes('等待最後')))
    recognizer.endOfStream()
    recognizer.final('continuous-request', '這是最後一句。', undefined, 20_000_000)
    recognizer.stopSuccess()
    await settle(); view = render()
    const textarea = view.find(node => node.type === 'textarea')
    assert.equal(textarea.props.value, '我正在做專題。\n這是最後一句。')
    assert.equal(textarea.props.disabled, false)
    assert.ok(view.some(node => node.props.role === 'status' && String(node.props.children).includes('辨識已結束')))
    assert.ok(view.find(node => node.type === AudioRecorder).props.recorder.recording.blob.size > 0)
    const original = view.find(node => node.type === TranscriptEditor).props.transcript.raw_text
    textarea.props.onChange({ target: { value: '校正後的完整逐字稿。' } })
    view = render()
    assert.equal(view.find(node => node.type === 'textarea').props.value, '校正後的完整逐字稿。')
    assert.equal(view.find(node => node.type === TranscriptEditor).props.transcript.raw_text, original)
    assert.equal(view.find(node => node.type === TranscriptEditor).props.transcript.confirmed_text, null)
    assert.equal(view.find(node => node.type === 'button' && node.props.children?.includes('標記本題已練習')).props.disabled, true)
    view.find(node => node.type === 'button' && node.props.children === '確認回答內容').props.onClick()
    view = render()
    assert.equal(view.find(node => node.type === TranscriptEditor).props.transcript.status, 'confirmed')
    assert.equal(view.find(node => node.type === TranscriptEditor).props.transcript.confirmed_text, '校正後的完整逐字稿。')
    const actualFeedback = view.filter(node => node.type === FeedbackPanel)[0].props
    assert.equal(actualFeedback.transcript.confirmed_text, '校正後的完整逐字稿。')
    assert.equal(actualFeedback.feedback, null, 'demo feedback must not be attached to the real answer')
    assert.equal(actualFeedback.speechMetrics.attempt_id, actualFeedback.transcript.attempt_id)
    assert.equal(actualFeedback.speechMetrics.duration_seconds, timed ? 120 : 0)
    // 6 + 6 spoken chars across two 1s segments -> 360 chars/min (unaffected by later manual edits)
    assert.equal(actualFeedback.speechMetrics.speech_rate_chars_per_minute, 360)
    h.unmount()
  }
})

test('text mode completes an answer without microphone permission, Firebase token requests or recording', async () => {
  const page = await interviewPage({ signedOut: true })
  let view = page.render()
  view.find(node => node.type === 'button' && node.props.children === '文字作答').props.onClick()
  view = page.render()
  assert.ok(!view.some(node => node.type === page.AudioRecorder))
  view.find(node => node.type === 'button' && node.props.children === '指定題型抽題').props.onClick()
  await settle(); view = page.render()
  view.find(node => node.type === 'textarea').props.onChange({ target: { value: '我用文字介紹我的專題經驗。' } })
  view = page.render()
  assert.equal(view.find(node => node.type === page.TranscriptEditor).props.transcript.raw_text, null)
  assert.equal(view.find(node => node.type === 'button' && node.props.children?.includes('標記本題已練習')).props.disabled, true)
  view.find(node => node.type === 'button' && node.props.children === '確認回答內容').props.onClick()
  view = page.render()
  const confirmed = view.find(node => node.type === page.TranscriptEditor).props.transcript
  assert.equal(confirmed.status, 'confirmed')
  assert.equal(confirmed.confirmed_text, '我用文字介紹我的專題經驗。')
  const panels = view.filter(node => node.type === page.FeedbackPanel)
  assert.equal(panels[0].props.speechMetrics, null)
  assert.equal(panels[0].props.feedback, null)
  assert.equal(panels[1].props.feedback.source, 'prewritten_demo')
  assert.notEqual(panels[1].props.transcript.confirmed_text, confirmed.confirmed_text)
  const complete = view.find(node => node.type === 'button' && node.props.children?.includes('標記本題已練習'))
  assert.equal(complete.props.disabled, false)
  complete.props.onClick()
  view = page.render()
  assert.ok(view.some(node => node.type === 'button' && node.props.children?.includes('本題已完成')))
  view.find(node => node.type === 'textarea').props.onChange({ target: { value: '修改後需重新確認。' } })
  view = page.render()
  assert.equal(view.find(node => node.type === page.TranscriptEditor).props.transcript.status, 'draft')
  assert.equal(view.find(node => node.type === 'button' && node.props.children?.includes('標記本題已練習')).props.disabled, true)
  assert.equal(page.permissionRequests, 0)
  assert.equal(page.service.requests.length, 0)
  assert.equal(page.recorders.length, 0)
  page.h.unmount()
})

test('denied microphone access preserves an existing answer and offers a working text fallback', async () => {
  const page = await interviewPage({ denyMicrophone: true })
  let view = page.render()
  view.find(node => node.type === 'button' && node.props.children === '指定題型抽題').props.onClick()
  await settle(); view = page.render()
  view.find(node => node.type === 'textarea').props.onChange({ target: { value: '先前輸入的內容。' } })
  view = page.render()
  view.find(node => node.type === page.AudioRecorder).props.onStart()
  await settle(); view = page.render()
  assert.equal(view.find(node => node.type === page.AudioRecorder).props.recorder.status, 'error')
  view.find(node => node.type === 'button' && node.props.children === '改用文字作答').props.onClick()
  view = page.render()
  assert.equal(view.find(node => node.type === 'textarea').props.value, '先前輸入的內容。')
  view.find(node => node.type === 'textarea').props.onChange({ target: { value: '拒絕麥克風仍能完成文字回答。' } })
  view = page.render()
  view.find(node => node.type === 'button' && node.props.children === '確認回答內容').props.onClick()
  view = page.render()
  assert.equal(view.find(node => node.type === page.TranscriptEditor).props.transcript.confirmed_text, '拒絕麥克風仍能完成文字回答。')
  assert.equal(page.permissionRequests, 1)
  assert.equal(page.service.requests.length, 0)
  assert.equal(page.recorders.length, 0)
  page.h.unmount()
})
