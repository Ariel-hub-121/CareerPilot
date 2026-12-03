const test = require('node:test')
const assert = require('node:assert/strict')

const {
  analyzeCustomJdWithAi,
  matchJobsWithAi,
  normalizeJobEvaluation,
  parseCustomJdRequest,
  parseJobMatchRequest,
} = require('../dist/features/jobs/jobs.js')
const {
  authenticateJobsRequest,
  createJobsAnalyzeJdHandler,
  createJobsMatchHandler,
} = require('../dist/features/jobs/api.js')

const SAMPLE_PROFILE = {
  headline: '具備系統開發與數據拆解潛力的資訊管理實戰型人才',
  recommendedRoles: ['軟體開發實習生', '數據分析實習生'],
  hardSkills: ['Python', 'SQL', 'TypeScript'],
  softSkills: ['問題拆解', '跨部門溝通'],
  resumeBullets: ['獨立以 TypeScript 建立 Azure Functions 後端 API。'],
  preferences: {
    primaryGoal: '累積實戰作品集',
    workStyle: '重視技術研發與團隊協作',
    dealBreakers: ['純行政影印打雜'],
  },
}

const SAMPLE_JOBS = [
  {
    id: 'job-1',
    title: '軟體開發技術實習生',
    company: '測試科技股份有限公司',
    category: 'engineering',
    requiredSkills: ['TypeScript', 'Python'],
    dailyTasks: ['協助開發後端 API 模組'],
    deadlineKind: 'fixed',
    applyDeadline: '2026-12-31',
  },
  {
    id: 'job-2',
    title: '行政支援工讀生',
    company: '範例企業',
    category: 'pm',
    requiredSkills: ['Word'],
    dailyTasks: ['純行政影印打雜與跑腿'],
    deadlineKind: 'rolling',
  },
]

function makeRequest({ headers = {}, body = '{}' } = {}) {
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

test('jobs/match allows missing Authorization header as guest and rejects invalid Authorization header with 401 AUTH_REQUIRED', async () => {
  assert.equal(
    await authenticateJobsRequest(
      makeRequest({ headers: { 'content-type': 'application/json' } }),
    ),
    'guest',
  )

  const handler = createJobsMatchHandler()
  const res = await handler(
    makeRequest({
      headers: {
        authorization: 'Basic abc123',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ profile: SAMPLE_PROFILE, jobs: SAMPLE_JOBS }),
    }),
    makeContext(),
  )
  assert.equal(res.status, 401)
  assert.equal(res.jsonBody.code, 'AUTH_REQUIRED')
  assert.equal(res.headers['Cache-Control'], 'no-store')
})

test('authenticateJobsRequest rejects non-Bearer Authorization header', async () => {
  const res = await authenticateJobsRequest(
    makeRequest({ headers: { authorization: 'Basic abc123' } }),
  )
  assert.equal(res, null)
})

test('jobs/match rejects non-JSON content-type with 415', async () => {
  const handler = createJobsMatchHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({ headers: { 'content-type': 'text/plain' } }),
    makeContext(),
  )
  assert.equal(res.status, 415)
  assert.equal(res.jsonBody.code, 'JOBS_UNSUPPORTED_MEDIA_TYPE')
})

test('jobs/match rejects empty jobs list with 400 JOBS_INVALID_REQUEST', async () => {
  const handler = createJobsMatchHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile: SAMPLE_PROFILE, jobs: [] }),
    }),
    makeContext(),
  )
  assert.equal(res.status, 400)
  assert.equal(res.jsonBody.code, 'JOBS_INVALID_REQUEST')
})

test('jobs/analyze-jd rejects blank rawJdText with 400 JOBS_INVALID_REQUEST', async () => {
  const handler = createJobsAnalyzeJdHandler({
    authenticate: async () => 'uid-123',
  })
  const res = await handler(
    makeRequest({
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile: SAMPLE_PROFILE, rawJdText: '   ' }),
    }),
    makeContext(),
  )
  assert.equal(res.status, 400)
  assert.equal(res.jsonBody.code, 'JOBS_INVALID_REQUEST')
})

test('jobs/match returns 200 with sorted live_ai evaluations', async () => {
  const handler = createJobsMatchHandler({
    authenticate: async () => 'uid-123',
    matchJobs: async (input) => ({
      evaluations: [
        normalizeJobEvaluation(
          {
            jobId: input.jobs[0].id,
            jobTitle: input.jobs[0].title,
            companyName: input.jobs[0].company,
            matchScore: 88,
            matchLevel: 'high',
            matchReasons: ['TypeScript 技能完全吻合'],
            skillGaps: [],
            dealBreakerAlerts: [],
            resumeTip: '突顯後端 API 專題經驗。',
          },
          {},
        ),
      ],
      analysisMode: 'live_ai',
    }),
  })

  const res = await handler(
    makeRequest({
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ profile: SAMPLE_PROFILE, jobs: SAMPLE_JOBS }),
    }),
    makeContext(),
  )
  assert.equal(res.status, 200)
  assert.equal(res.headers['Cache-Control'], 'no-store')
  assert.equal(res.jsonBody.analysisMode, 'live_ai')
  assert.equal(res.jsonBody.evaluations[0].matchScore, 88)
})

test('matchJobsWithAi calls Responses API, normalizes, and sorts evaluations descending', async () => {
  const parsed = parseJobMatchRequest({ profile: SAMPLE_PROFILE, jobs: SAMPLE_JOBS })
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
              evaluations: [
                {
                  jobId: 'job-2',
                  jobTitle: '',
                  companyName: '',
                  matchScore: 30,
                  matchLevel: 'low',
                  matchReasons: ['基本溝通能力可勝任'],
                  skillGaps: [],
                  dealBreakerAlerts: ['包含純行政影印打雜，觸犯排雷條件'],
                  resumeTip: '建議優先考慮技術研發職缺。',
                },
                {
                  jobId: 'job-1',
                  jobTitle: '軟體開發技術實習生',
                  companyName: '測試科技股份有限公司',
                  matchScore: 91,
                  matchLevel: 'high',
                  matchReasons: ['具備 Python 與 TypeScript 實戰能力'],
                  skillGaps: ['Azure 雲端部署經驗'],
                  dealBreakerAlerts: [],
                  resumeTip: '把後端 API 專題置頂。',
                },
              ],
            }),
          }
        },
      },
    },
  }

  const result = await matchJobsWithAi(parsed, () => fakeConnection)
  assert.equal(result.analysisMode, 'live_ai')
  assert.equal(result.evaluations.length, 2)
  assert.equal(result.evaluations[0].jobId, 'job-1')
  assert.equal(result.evaluations[0].matchScore, 91)
  assert.equal(result.evaluations[1].jobId, 'job-2')
  assert.equal(result.evaluations[1].jobTitle, '行政支援工讀生')
  assert.equal(result.evaluations[1].companyName, '範例企業')
})

test('analyzeCustomJdWithAi calls Responses API and normalizes custom JD output', async () => {
  const parsed = parseCustomJdRequest({
    profile: SAMPLE_PROFILE,
    rawJdText: '【職缺名稱】後端實習生\n需要 Python、SQL 與 API 開發經驗。',
  })
  const fakeConnection = {
    deployment: 'gpt-5-mini',
    client: {
      responses: {
        async create(params) {
          assert.equal(params.model, 'gpt-5-mini')
          assert.equal(params.store, false)
          assert.equal(params.text.format.name, 'custom_jd_analysis')
          return {
            status: 'completed',
            output_text: JSON.stringify({
              extractedSkills: ['Python', 'SQL', 'API'],
              evaluation: {
                jobId: 'custom-jd',
                jobTitle: '後端實習生',
                companyName: '外部求職平台職缺',
                matchScore: 86,
                matchLevel: 'high',
                matchReasons: ['具備 Python 與 SQL 開發經驗'],
                skillGaps: ['Docker'],
                dealBreakerAlerts: [],
                resumeTip: '面試時分享 API 設計與除錯經驗。',
              },
            }),
          }
        },
      },
    },
  }

  const result = await analyzeCustomJdWithAi(parsed, () => fakeConnection)
  assert.equal(result.analysisMode, 'live_ai')
  assert.deepEqual(result.extractedSkills, ['Python', 'SQL', 'API'])
  assert.equal(result.evaluation.jobTitle, '後端實習生')
  assert.equal(result.evaluation.matchScore, 86)
})
