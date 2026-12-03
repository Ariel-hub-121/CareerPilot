const test = require('node:test')
const assert = require('node:assert/strict')

const {
  analyzeExploreItems,
  normalizeExploreResult,
  parseExploreRequest,
} = require('../dist/features/explore/explore.js')
const {
  authenticateExploreRequest,
  createExploreAnalyzeHandler,
} = require('../dist/features/explore/api.js')

const SAMPLE_ITEMS = [
  {
    questionId: 'passion-1',
    dimensionId: 'passion',
    dimensionTitle: '心流與熱情',
    prompt: '回想過去做專題或課堂報告時，哪一個環節最容易讓你投入到「忘記時間」？',
    purpose: '從心流體驗判斷核心職能偏好（工程、數據、PM 或設計）',
    choice: '寫程式把功能串通、解決系統 Bug 的瞬間',
    text: '用 TypeScript 寫 Azure Functions 後端',
  },
]

function makeRequest({ headers = {}, body = JSON.stringify({ items: SAMPLE_ITEMS }) } = {}) {
  const normalized = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v)]),
  )
  return {
    headers: {
      get(name) {
        return normalized.get(name.toLowerCase()) ?? null
      },
    },
    async text() {
      return body
    },
  }
}

function makeContext() {
  const errors = []
  return {
    errors,
    error(message) {
      errors.push(message)
    },
  }
}

test('allows missing Authorization header as guest and rejects invalid Authorization header with 401 AUTH_REQUIRED', async () => {
  assert.equal(
    await authenticateExploreRequest(
      makeRequest({ headers: { 'content-type': 'application/json' } }),
    ),
    'guest',
  )

  const handler = createExploreAnalyzeHandler()
  const res = await handler(
    makeRequest({
      headers: {
        authorization: 'Basic abc123',
        'content-type': 'application/json',
      },
    }),
    makeContext(),
  )
  assert.equal(res.status, 401)
  assert.equal(res.jsonBody.code, 'AUTH_REQUIRED')
  assert.equal(res.headers['Cache-Control'], 'no-store')
})

test('rejects non-Bearer Authorization header with 401 AUTH_REQUIRED', async () => {
  const res = await authenticateExploreRequest(
    makeRequest({ headers: { authorization: 'Basic abc123' } }),
  )
  assert.equal(res, null)
})

test('returns 503 when Bearer token is provided but FIREBASE_PROJECT_ID is unconfigured', async () => {
  const prev = process.env.FIREBASE_PROJECT_ID
  delete process.env.FIREBASE_PROJECT_ID
  try {
    const context = makeContext()
    const handler = createExploreAnalyzeHandler()
    const res = await handler(
      makeRequest({
        headers: {
          authorization: 'Bearer fake-token',
          'content-type': 'application/json',
        },
      }),
      context,
    )
    assert.equal(res.status, 503)
    assert.equal(res.jsonBody.code, 'EXPLORE_AUTH_UNAVAILABLE')
    assert.equal(context.errors.length, 1)
  } finally {
    if (prev !== undefined) process.env.FIREBASE_PROJECT_ID = prev
  }
})

test('rejects non-JSON content-type with 415', async () => {
  const handler = createExploreAnalyzeHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({ headers: { 'content-type': 'text/plain' } }),
    makeContext(),
  )
  assert.equal(res.status, 415)
  assert.equal(res.jsonBody.code, 'EXPLORE_UNSUPPORTED_MEDIA_TYPE')
})

test('rejects oversized payload with 413', async () => {
  const handler = createExploreAnalyzeHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({
      headers: { 'content-type': 'application/json' },
      body: 'a'.repeat(70_000),
    }),
    makeContext(),
  )
  assert.equal(res.status, 413)
  assert.equal(res.jsonBody.code, 'EXPLORE_PAYLOAD_TOO_LARGE')
})

test('rejects invalid JSON body with 400', async () => {
  const handler = createExploreAnalyzeHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({
      headers: { 'content-type': 'application/json' },
      body: '{not-json',
    }),
    makeContext(),
  )
  assert.equal(res.status, 400)
  assert.equal(res.jsonBody.code, 'EXPLORE_INVALID_JSON')
})

test('rejects empty items array with 400 EXPLORE_INVALID_REQUEST', async () => {
  const handler = createExploreAnalyzeHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ items: [] }),
    }),
    makeContext(),
  )
  assert.equal(res.status, 400)
  assert.equal(res.jsonBody.code, 'EXPLORE_INVALID_REQUEST')
})

test('returns 200 with live_ai payload when authenticated and valid', async () => {
  let receivedInput = null
  const mockResult = normalizeExploreResult({
    headline: '熱愛系統除錯的後端開發潛力股',
    recommendedRoles: ['後端工程實習生', '系統開發實習生', '雲端工程實習生'],
    hardSkills: ['TypeScript', 'Azure Functions', '系統除錯'],
    softSkills: ['問題拆解', '主動學習'],
    resumeBullets: ['獨立以 TypeScript 建立 Azure Functions 後端 API 並完成驗證流程。'],
    preferences: {
      primaryGoal: '累積紮實的技術作品集',
      workStyle: '目標明確的工程團隊',
      dealBreakers: ['純行政打雜'],
    },
  })

  const handler = createExploreAnalyzeHandler({
    authenticate: async () => 'uid-123',
    analyze: async (input) => {
      receivedInput = input
      return mockResult
    },
  })

  const res = await handler(
    makeRequest({ headers: { 'content-type': 'application/json' } }),
    makeContext(),
  )
  assert.equal(res.status, 200)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.equal(res.jsonBody.analysisMode, 'live_ai')
  assert.equal(res.jsonBody.headline, '熱愛系統除錯的後端開發潛力股')
  assert.equal(receivedInput.items.length, 1)
})

test('analyzeExploreItems calls Responses API and normalizes structured output', async () => {
  const parsed = parseExploreRequest({ items: SAMPLE_ITEMS })
  const fakeConnection = {
    deployment: 'gpt-5-mini',
    client: {
      responses: {
        async create(params) {
          assert.equal(params.model, 'gpt-5-mini')
          assert.equal(params.store, false)
          assert.equal(params.text.format.type, 'json_schema')
          return {
            status: 'completed',
            output_text: JSON.stringify({
              headline: '具系統思維的後端工程實習候選人',
              recommendedRoles: ['後端工程實習生', '雲端系統實習生', '數據工程實習生'],
              hardSkills: ['TypeScript', 'Azure Functions'],
              softSkills: ['問題解決'],
              resumeBullets: ['運用 TypeScript 建置無伺服器後端 API。'],
              preferences: {
                primaryGoal: '技術成長',
                workStyle: '工程導向',
                dealBreakers: ['純行政'],
              },
            }),
          }
        },
      },
    },
  }

  const result = await analyzeExploreItems(parsed, () => fakeConnection)
  assert.equal(result.analysisMode, 'live_ai')
  assert.deepEqual(result.hardSkills, ['TypeScript', 'Azure Functions'])
})
