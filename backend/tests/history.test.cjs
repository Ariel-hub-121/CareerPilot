const test = require('node:test')
const assert = require('node:assert/strict')
const {
  createExplorationsHandler,
  createExplorationItemHandler,
  createFavoritesHandler,
} = require('../dist/features/history/api.js')
const {
  buildExplorationFingerprint,
  hashFavoriteRowKey,
} = require('../dist/features/history/storage.js')

function makeRequest({
  method = 'GET',
  headers = {},
  body,
  params = {},
  query = {},
} = {}) {
  const normalizedHeaders = new Map(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]),
  )
  const queryMap = new Map(Object.entries(query))
  const raw = typeof body === 'string' ? body : body ? JSON.stringify(body) : ''
  return {
    method,
    params,
    headers: {
      get: (name) => normalizedHeaders.get(name.toLowerCase()) ?? null,
    },
    query: {
      get: (name) => queryMap.get(name) ?? null,
    },
    text: async () => raw,
  }
}

const dummyContext = { error: () => {} }

function createMemoryStorage() {
  const explorations = new Map() // uid -> ExplorationHistoryRecord[]
  const favorites = new Map() // uid -> Map<rowKey, FavoriteJobRecord>

  return {
    async listExplorations(uid) {
      return [...(explorations.get(uid) ?? [])].sort((a, b) =>
        b.savedAt.localeCompare(a.savedAt),
      )
    },
    async saveExploration(uid, result) {
      const list = explorations.get(uid) ?? []
      const fp = buildExplorationFingerprint(result)
      const now = new Date().toISOString()
      const idx = list.findIndex(
        (item) => buildExplorationFingerprint(item.result) === fp,
      )
      if (idx >= 0) {
        const updated = { ...list[idx], savedAt: now, result }
        list.splice(idx, 1)
        list.unshift(updated)
        explorations.set(uid, list)
        return updated
      }
      const created = { id: `exp_${list.length + 1}`, savedAt: now, result }
      list.unshift(created)
      explorations.set(uid, list)
      return created
    },
    async deleteExploration(uid, recordId) {
      const list = explorations.get(uid) ?? []
      explorations.set(
        uid,
        list.filter((item) => item.id !== recordId),
      )
    },
    async listFavorites(uid) {
      const map = favorites.get(uid) ?? new Map()
      return [...map.values()].sort((a, b) =>
        b.savedAt.localeCompare(a.savedAt),
      )
    },
    async saveFavorite(uid, item) {
      const map = favorites.get(uid) ?? new Map()
      const saved = { ...item, savedAt: new Date().toISOString() }
      map.set(hashFavoriteRowKey(item.jobId), saved)
      favorites.set(uid, map)
      return saved
    },
    async deleteFavorite(uid, jobId) {
      const map = favorites.get(uid)
      if (map) map.delete(hashFavoriteRowKey(jobId))
    },
  }
}

const sampleResult = {
  headline: '擅長系統開發與數據整理的資管實戰人才',
  recommendedRoles: ['後端工程實習生'],
  hardSkills: ['TypeScript', 'SQL'],
  softSkills: ['問題拆解'],
  resumeBullets: ['獨立完成專案後端 API 設計與測試。'],
  preferences: {
    primaryGoal: '累積實戰作品集',
    workStyle: '重視程式碼品質與團隊合作',
    dealBreakers: ['純行政打雜'],
  },
  analysisMode: 'live_ai',
}

const sampleFavorite = {
  jobId: 'custom_雲智/科技_AI 產品實習生',
  evaluation: {
    jobId: 'custom_雲智/科技_AI 產品實習生',
    jobTitle: 'AI 產品實習生',
    companyName: '雲智/科技',
    matchScore: 86,
    matchLevel: 'high',
    matchReasons: ['具備 SQL 與資料整理經驗'],
    skillGaps: ['Power BI'],
    dealBreakerAlerts: [],
    resumeTip: '強調資料清理與 API 串接專題。',
  },
  customSourceUrl: 'https://www.104.com.tw/job/example',
}

test('history APIs reject unauthenticated requests with 401 AUTH_REQUIRED', async () => {
  const deps = {
    authenticate: async () => null,
    storage: createMemoryStorage(),
  }
  const expHandler = createExplorationsHandler(deps)
  const favHandler = createFavoritesHandler(deps)

  const res1 = await expHandler(makeRequest({ method: 'GET' }), dummyContext)
  assert.equal(res1.status, 401)
  assert.equal(res1.jsonBody.code, 'AUTH_REQUIRED')

  const res2 = await favHandler(makeRequest({ method: 'GET' }), dummyContext)
  assert.equal(res2.status, 401)
  assert.equal(res2.jsonBody.code, 'AUTH_REQUIRED')
})

test('explorations POST validates schema and isolates records by uid', async () => {
  const storage = createMemoryStorage()
  const authAs = (uid) => ({
    authenticate: async () => uid,
    storage,
  })

  const handlerA = createExplorationsHandler(authAs('uid-a'))
  const handlerB = createExplorationsHandler(authAs('uid-b'))
  const deleteA = createExplorationItemHandler(authAs('uid-a'))

  const badRes = await handlerA(
    makeRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { result: { headline: '' } },
    }),
    dummyContext,
  )
  assert.equal(badRes.status, 400)
  assert.equal(badRes.jsonBody.code, 'HISTORY_INVALID_REQUEST')

  const saveRes = await handlerA(
    makeRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: { result: sampleResult },
    }),
    dummyContext,
  )
  assert.equal(saveRes.status, 200)
  assert.equal(saveRes.jsonBody.ok, true)

  const listA = await handlerA(makeRequest({ method: 'GET' }), dummyContext)
  const listB = await handlerB(makeRequest({ method: 'GET' }), dummyContext)
  assert.equal(listA.jsonBody.items.length, 1)
  assert.equal(listB.jsonBody.items.length, 0)

  const delRes = await deleteA(
    makeRequest({
      method: 'DELETE',
      params: { recordId: saveRes.jsonBody.item.id },
    }),
    dummyContext,
  )
  assert.equal(delRes.status, 200)

  const afterDelA = await handlerA(makeRequest({ method: 'GET' }), dummyContext)
  assert.equal(afterDelA.jsonBody.items.length, 0)
})

test('favorites support special characters in jobId, deduplicate, isolate by uid, and delete', async () => {
  const storage = createMemoryStorage()
  const handlerA = createFavoritesHandler({
    authenticate: async () => 'uid-a',
    storage,
  })
  const handlerB = createFavoritesHandler({
    authenticate: async () => 'uid-b',
    storage,
  })

  const save1 = await handlerA(
    makeRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: sampleFavorite,
    }),
    dummyContext,
  )
  assert.equal(save1.status, 200)

  // 重複收藏同一 jobId 不應產生兩筆
  const save2 = await handlerA(
    makeRequest({
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: sampleFavorite,
    }),
    dummyContext,
  )
  assert.equal(save2.status, 200)

  const listA = await handlerA(makeRequest({ method: 'GET' }), dummyContext)
  const listB = await handlerB(makeRequest({ method: 'GET' }), dummyContext)
  assert.equal(listA.jsonBody.items.length, 1)
  assert.equal(listA.jsonBody.items[0].jobId, sampleFavorite.jobId)
  assert.equal(listB.jsonBody.items.length, 0)

  const delA = await handlerA(
    makeRequest({
      method: 'DELETE',
      query: { jobId: sampleFavorite.jobId },
    }),
    dummyContext,
  )
  assert.equal(delA.status, 200)

  const afterDelA = await handlerA(makeRequest({ method: 'GET' }), dummyContext)
  assert.equal(afterDelA.jsonBody.items.length, 0)
})
