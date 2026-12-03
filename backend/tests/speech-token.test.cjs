const { test } = require('node:test')
const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const { createRequire } = require('node:module')
const { join } = require('node:path')
const vm = require('node:vm')

// Load compiled backend code with isolated settings and mocked network/SDK boundaries.
function load(name, dependencies = {}, globals = {}) {
  const filename = join(__dirname, '../dist/azure', name + '.js')
  const module = { exports: {} }
  const nativeRequire = createRequire(filename)
  vm.runInNewContext(readFileSync(filename, 'utf8'), {
    module, exports: module.exports,
    require: id => id in dependencies ? dependencies[id] : nativeRequire(id),
    process: { env: {} }, Date, AbortSignal, ...globals,
  }, { filename })
  return module.exports
}

const settings = { AZURE_SPEECH_KEY: 'synthetic-speech-key', AZURE_SPEECH_REGION: 'eastasia' }
const now = Date.parse('2026-12-02T00:00:10Z')
class FixedDate extends Date { static now() { return now } }

test('exchanges the backend key for a token with a conservative ten-minute expiry', async () => {
  let calls = 0
  const { issueSpeechToken } = load('speech', {}, {
    process: { env: settings }, Date: FixedDate,
    fetch: async (url, options) => {
      calls++
      assert.equal(url, 'https://eastasia.api.cognitive.microsoft.com/sts/v1.0/issueToken')
      assert.equal(options.method, 'POST')
      assert.equal(options.headers['Ocp-Apim-Subscription-Key'], settings.AZURE_SPEECH_KEY)
      assert.equal(options.body, '')
      assert.equal(options.redirect, 'error')
      assert.ok(options.signal instanceof AbortSignal)
      return new Response('  synthetic-short-lived-token\n')
    },
  })
  const result = await issueSpeechToken()
  assert.equal(calls, 1)
  assert.equal(JSON.stringify(result), JSON.stringify({
    token: 'synthetic-short-lived-token', region: 'eastasia',
    expires_at: new Date(now + 600_000).toISOString(),
  }))
  assert.ok(!JSON.stringify(result).includes(settings.AZURE_SPEECH_KEY))
})

test('missing key/region and malformed regions fail before making a network request', async () => {
  for (const env of [{}, { ...settings, AZURE_SPEECH_KEY: ' ' },
    { ...settings, AZURE_SPEECH_REGION: '' }, { ...settings, AZURE_SPEECH_REGION: 'eastasia.example/path' }]) {
    const { issueSpeechToken, SpeechServiceError } = load('speech', {}, {
      process: { env }, fetch: () => assert.fail('configuration must be checked first'),
    })
    await assert.rejects(issueSpeechToken, error => error instanceof SpeechServiceError && error.code === 'SPEECH_NOT_CONFIGURED')
  }
})

test('upstream errors, empty tokens and response-body timeouts expose only safe errors', async () => {
  const cases = [
    [async () => new Response('sensitive upstream details', { status: 401 }), 'SPEECH_TOKEN_FAILED'],
    [async () => new Response('  '), 'SPEECH_TOKEN_FAILED'],
    [async () => { throw new Error('sensitive transport details') }, 'SPEECH_UNAVAILABLE'],
    [async () => ({ ok: true, text: async () => { throw new Error('sensitive body details') } }), 'SPEECH_UNAVAILABLE'],
  ]
  for (const [fetch, code] of cases) {
    const { issueSpeechToken } = load('speech', {}, { process: { env: settings }, fetch })
    await assert.rejects(issueSpeechToken, error => error.code === code && !error.message.includes('sensitive'))
  }
})

function api(options = {}) {
  const events = [], logs = [], routes = []
  const speech = load('speech')
  const limiter = load('speechRateLimit')
  const env = { FIREBASE_PROJECT_ID: 'synthetic-project', ...options.env }
  const { speechTokenHandler } = load('speechToken.api', {
    '@azure/functions': { app: { http: (...args) => routes.push(args) } },
    'firebase-admin/app': {
      getApps: () => [],
      initializeApp: (config, name) => {
        assert.equal(config.projectId, env.FIREBASE_PROJECT_ID)
        assert.equal(name, 'speech-token')
        return {}
      },
    },
    'firebase-admin/auth': { getAuth: () => ({ verifyIdToken: async token => {
      events.push('authenticate')
      assert.equal(token, 'synthetic-id-token')
      if (options.authError) throw options.authError
      return { uid: 'verified-user' }
    } }) },
    './speech.js': { ...speech, issueSpeechToken: async () => {
      events.push('issue')
      if (options.speechError) throw options.speechError(speech)
      return { token: 'short-token', region: 'eastasia', expires_at: '2026-12-02T00:10:00Z' }
    } },
    './speechRateLimit.js': { ...limiter, checkSpeechRateLimit: async uid => {
      events.push('limit')
      assert.equal(uid, options.expectedUid ?? 'verified-user')
      if (options.limitError) throw options.limitError(limiter)
    } },
  }, { process: { env } })
  return { events, logs, routes, request: authorization => speechTokenHandler({
    headers: new Headers(authorization ? { authorization } : {}),
  }, { error: (...args) => logs.push(args) }) }
}

test('registers POST /speech/token and authenticates before limiting and issuing', async () => {
  const service = api()
  assert.equal(service.routes[0][1].route, 'speech/token')
  assert.equal(service.routes[0][1].methods.join(','), 'POST')
  const response = await service.request('Bearer synthetic-id-token')
  assert.equal(response.status, 200)
  assert.equal(response.headers['Cache-Control'], 'no-store')
  assert.equal(response.jsonBody.token, 'short-token')
  assert.deepEqual(service.events, ['authenticate', 'limit', 'issue'])
})

test('guest requests without Authorization are rate-limited and issued; malformed or invalid auth returns 401 without consuming quota', async () => {
  const guestService = api({ expectedUid: 'guest:anonymous' })
  const guestRes = await guestService.request(undefined)
  assert.equal(guestRes.status, 200)
  assert.deepEqual(guestService.events, ['limit', 'issue'])

  for (const header of ['Basic credentials', 'Bearer one two', 'Bearer ' + 'x'.repeat(8193)]) {
    const service = api()
    assert.equal((await service.request(header)).status, 401)
    assert.deepEqual(service.events, [])
  }
  for (const code of ['auth/argument-error', 'auth/invalid-id-token', 'auth/id-token-expired']) {
    const service = api({ authError: { code } })
    assert.equal((await service.request('Bearer synthetic-id-token')).status, 401)
    assert.deepEqual(service.events, ['authenticate'])
  }
})

test('missing Firebase config, emulator tokens and verification outages fail closed', async () => {
  for (const options of [{ env: { FIREBASE_PROJECT_ID: '' } },
    { env: { FIREBASE_AUTH_EMULATOR_HOST: 'localhost:9099' } },
    { authError: new Error('sensitive SDK credentials') }]) {
    const service = api(options)
    const response = await service.request('Bearer synthetic-id-token')
    assert.equal(response.status, 503)
    assert.ok(!service.events.includes('limit'))
    assert.ok(!JSON.stringify([response, service.logs]).includes('sensitive'))
    assert.equal(response.headers['Cache-Control'], 'no-store')
  }
})

test('quota and storage failures do not issue tokens; 429 includes Retry-After', async () => {
  for (const limited of [true, false]) {
    const service = api({ limitError: ({ SpeechRateLimitError }) => limited
      ? new SpeechRateLimitError(42) : new Error('sensitive storage credentials') })
    const response = await service.request('Bearer synthetic-id-token')
    assert.equal(response.status, limited ? 429 : 503)
    if (limited) assert.equal(response.headers['Retry-After'], '42')
    assert.deepEqual(service.events, ['authenticate', 'limit'])
    assert.ok(!JSON.stringify([response, service.logs]).includes('sensitive'))
  }
})

test('Speech service errors return a safe 503 and mark missing configuration as nonretryable', async () => {
  for (const code of ['SPEECH_NOT_CONFIGURED', 'SPEECH_TOKEN_FAILED', 'SPEECH_UNAVAILABLE']) {
    const service = api({ speechError: ({ SpeechServiceError }) => new SpeechServiceError(code, 'Safe message') })
    const response = await service.request('Bearer synthetic-id-token')
    assert.equal(response.status, 503)
    assert.equal(response.jsonBody.code, code)
    assert.equal(response.jsonBody.retryable, code !== 'SPEECH_NOT_CONFIGURED')
    assert.equal(response.headers['Cache-Control'], 'no-store')
  }
})

function rateLimit(options = {}) {
  const rows = new Map()
  let now = Date.parse('2026-12-02T00:00:10Z'), version = 0, conflicts = options.conflicts ?? 0
  const table = {
    createTable: async () => { if (options.storageError) throw options.storageError },
    getEntity: async (_partition, key) => {
      if (!rows.has(key)) throw { statusCode: 404 }
      return { ...rows.get(key) }
    },
    createEntity: async entity => {
      if (rows.has(entity.rowKey)) throw { statusCode: 409 }
      rows.set(entity.rowKey, { ...entity, etag: String(++version) })
    },
    updateEntity: async (entity, mode, { etag }) => {
      assert.equal(mode, 'Replace')
      if (conflicts-- > 0 || rows.get(entity.rowKey).etag !== etag) throw { statusCode: 412 }
      rows.set(entity.rowKey, { ...entity, etag: String(++version) })
    },
  }
  const service = load('speechRateLimit', {
    '@azure/data-tables': { TableClient: { fromConnectionString: () => table } },
  }, {
    process: { env: { AzureWebJobsStorage: 'synthetic-storage' } },
    Date: class extends Date { static now() { return now } },
  })
  return { ...service, rows, advance: ms => { now += ms } }
}

test('per-user minute and daily quotas reset at the next UTC window and hash user IDs', async () => {
  const service = rateLimit()
  for (let i = 0; i < 50; i++) {
    if (i && i % 3 === 0) service.advance(60_000)
    await service.checkSpeechRateLimit('private-user-id')
    if (i === 2) {
      await assert.rejects(() => service.checkSpeechRateLimit('private-user-id'), error => error.retryAfter === 50)
      await service.checkSpeechRateLimit('another-user')
    }
  }
  service.advance(60_000)
  await assert.rejects(() => service.checkSpeechRateLimit('private-user-id'), service.SpeechRateLimitError)
  assert.ok(![...service.rows.keys()].some(key => key.includes('private-user-id')))
  service.advance(86_400_000)
  await service.checkSpeechRateLimit('private-user-id')
})

test('global quota applies across users and concurrent callers cannot bypass the user quota', async () => {
  const service = rateLimit()
  for (let i = 0; i < 100; i++) await service.checkSpeechRateLimit('user-' + i)
  await assert.rejects(() => service.checkSpeechRateLimit('user-101'), service.SpeechRateLimitError)
  const concurrent = rateLimit()
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => concurrent.checkSpeechRateLimit('same-user')))
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 3)
  assert.ok(results.find(result => result.status === 'rejected').reason instanceof concurrent.SpeechRateLimitError)
})

test('ETag conflicts retry, persistent conflicts throttle, and storage outages fail closed', async () => {
  const retrying = rateLimit({ conflicts: 1 })
  await retrying.checkSpeechRateLimit('user')
  await retrying.checkSpeechRateLimit('user')
  const contended = rateLimit({ conflicts: 5 })
  await contended.checkSpeechRateLimit('user')
  await assert.rejects(() => contended.checkSpeechRateLimit('user'), error => error.retryAfter === 2)
  const unavailable = rateLimit({ storageError: new Error('storage unavailable') })
  await assert.rejects(() => unavailable.checkSpeechRateLimit('user'), /storage unavailable/)
  assert.equal(unavailable.rows.size, 0)
})
