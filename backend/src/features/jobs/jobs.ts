import { z } from 'zod'
import { getAzureOpenAI } from '../../azure/openai.js'

export class JobsAnalysisError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 502,
    readonly retryable = true,
  ) {
    super(message)
    this.name = 'JobsAnalysisError'
  }
}

const userPreferencesSchema = z.object({
  primaryGoal: z.string().trim().max(300).optional().default(''),
  workStyle: z.string().trim().max(300).optional().default(''),
  dealBreakers: z.array(z.string().trim().max(200)).max(20).optional().default([]),
})

const userExploreProfileSchema = z.object({
  headline: z.string().trim().min(1).max(300),
  recommendedRoles: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
  hardSkills: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  softSkills: z.array(z.string().trim().min(1).max(120)).max(30).default([]),
  resumeBullets: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  preferences: userPreferencesSchema.optional().default({
    primaryGoal: '',
    workStyle: '',
    dealBreakers: [],
  }),
})

const jobItemSchema = z.object({
  id: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(200),
  company: z.string().trim().min(1).max(200),
  department: z.string().trim().max(200).optional(),
  category: z.string().trim().max(64).optional(),
  location: z.string().trim().max(200).optional(),
  workMode: z.string().trim().max(64).optional(),
  salary: z.string().trim().max(200).optional(),
  duration: z.string().trim().max(200).optional(),
  workStyleTags: z.array(z.string().trim().max(120)).max(20).optional(),
  requiredSkills: z.array(z.string().trim().max(120)).max(30).optional(),
  preferredSkills: z.array(z.string().trim().max(120)).max(30).optional(),
  description: z.string().trim().max(2000).optional(),
  dailyTasks: z.array(z.string().trim().max(500)).max(20).optional(),
})

const jobMatchRequestSchema = z.object({
  profile: userExploreProfileSchema,
  jobs: z.array(jobItemSchema).min(1).max(30),
})

const customJdRequestSchema = z.object({
  profile: userExploreProfileSchema,
  rawJdText: z.string().trim().min(1).max(12_000),
})

export type JobMatchRequest = z.infer<typeof jobMatchRequestSchema>
export type CustomJdRequest = z.infer<typeof customJdRequestSchema>

export interface JobMatchEvaluation {
  jobId: string
  jobTitle: string
  companyName: string
  matchScore: number
  matchLevel: 'high' | 'medium' | 'low'
  matchReasons: string[]
  skillGaps: string[]
  dealBreakerAlerts: string[]
  resumeTip: string
}

export interface JobMatchBatchResult {
  evaluations: JobMatchEvaluation[]
  analysisMode: 'live_ai'
}

export interface CustomJdAnalysisResult {
  evaluation: JobMatchEvaluation
  extractedSkills: string[]
  analysisMode: 'live_ai'
}

export const JOBS_BATCH_SYSTEM_PROMPT = `
你是一位專精於台灣大學生實習媒合的 AI 職涯顧問。
你會收到一位學生的探索畫像（profile）以及一組實習職缺清單（jobs）。
請逐一評估每筆職缺與該學生的適配程度，並輸出嚴格符合 JSON 結構的繁體中文報告：
- evaluations：對應每筆職缺的評估結果陣列，每筆包含：
  - jobId：對應輸入職缺的 id
  - jobTitle：對應輸入職缺的 title
  - companyName：對應輸入職缺的 company
  - matchScore：0 到 100 的整數
  - matchLevel：75~100 為 high、50~74 為 medium、0~49 為 low
  - matchReasons：1~3 條具體說明，結合學生的 recommendedRoles、hardSkills 或 softSkills，解釋為什麼適合這份工作
  - skillGaps：0~3 條具體說明，職缺要求但學生目前缺乏或建議面試前補強的技能
  - dealBreakerAlerts：若該職缺的 dailyTasks 或 workStyleTags 觸犯了學生的 preferences.dealBreakers 或與 workStyle 嚴重衝突，請明確列出警告；若無衝突請回傳空陣列 []
  - resumeTip：針對這份職缺的一句話履歷微調或面試準備建議

評分與排雷規則（務必嚴格執行）：
1. matchScore 範圍為 0 到 100 的整數：75~100 為 high、50~74 為 medium、0~49 為 low。
2. 務必仔細檢查每筆職缺的 dailyTasks！如果職缺包含「純行政影印打雜」、「大量陌生電話推銷」或「全天候孤立無溝通複製貼上」，且學生在 dealBreakers 中排斥該類工作，必須大幅扣分（壓低至 45 分以下）並在 dealBreakerAlerts 具體點出衝突原因。
3. 必須為輸入清單中的每一筆職缺都產出一筆 evaluation，不可遺漏。
`.trim()

export const CUSTOM_JD_SYSTEM_PROMPT = `
你是一位專精於台灣大學生實習健檢的 AI 職涯顧問。
學生會提供他的個人探索畫像（profile），以及他從外部求職網站（如 104、Cake）複製貼上的一段原始職缺描述（rawJdText）。
請從這段雜亂文字中自動萃取職缺資訊，並與學生畫像進行深度適配度健檢，輸出嚴格符合 JSON 結構的繁體中文報告：
- extractedSkills：從職缺描述中萃取出來的關鍵硬實力或工具標籤（3~8個）
- evaluation：
  - jobId：固定填 "custom-jd"
  - jobTitle：從內文辨識出的職缺名稱（若未寫明請依內容推斷合理職稱）
  - companyName：從內文辨識出的公司名稱（若未寫明請填「外部求職平台職缺」）
  - matchScore：0~100 整數（>=75 為 high、50~74 為 medium、<50 為 low）
  - matchLevel：high / medium / low
  - matchReasons：1~3 條具體亮點，說明學生的哪些技能或經驗符合這份職缺
  - skillGaps：0~3 條差距分析，職缺要求但學生尚未具備的能力或經驗
  - dealBreakerAlerts：偵測職缺描述中是否隱藏純行政打雜、高壓業務推銷、無成長空間或與學生 dealBreakers 衝突的警訊；無衝突則回傳 []
  - resumeTip：針對這份職缺的具體履歷修改與面試切入建議

注意：若內文暗藏與學生排雷條件衝突的工作內容，請務必扣分並在 dealBreakerAlerts 提醒學生。
`.trim()

const JOB_EVALUATION_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'jobId',
    'jobTitle',
    'companyName',
    'matchScore',
    'matchLevel',
    'matchReasons',
    'skillGaps',
    'dealBreakerAlerts',
    'resumeTip',
  ],
  properties: {
    jobId: { type: 'string' },
    jobTitle: { type: 'string' },
    companyName: { type: 'string' },
    matchScore: { type: 'integer' },
    matchLevel: { type: 'string', enum: ['high', 'medium', 'low'] },
    matchReasons: { type: 'array', items: { type: 'string' } },
    skillGaps: { type: 'array', items: { type: 'string' } },
    dealBreakerAlerts: { type: 'array', items: { type: 'string' } },
    resumeTip: { type: 'string' },
  },
} as const

const JOBS_BATCH_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['evaluations'],
  properties: {
    evaluations: {
      type: 'array',
      items: JOB_EVALUATION_JSON_SCHEMA,
    },
  },
} as const

const CUSTOM_JD_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['extractedSkills', 'evaluation'],
  properties: {
    extractedSkills: { type: 'array', items: { type: 'string' } },
    evaluation: JOB_EVALUATION_JSON_SCHEMA,
  },
} as const

const rawEvaluationSchema = z.object({
  jobId: z.string().optional(),
  jobTitle: z.string().optional(),
  companyName: z.string().optional(),
  matchScore: z.union([z.number(), z.string()]).optional(),
  matchLevel: z.string().optional(),
  matchReasons: z.array(z.string()).optional(),
  skillGaps: z.array(z.string()).optional(),
  dealBreakerAlerts: z.array(z.string()).optional(),
  resumeTip: z.string().optional(),
})

const rawBatchOutputSchema = z.object({
  evaluations: z.array(rawEvaluationSchema),
})

const rawCustomJdOutputSchema = z.object({
  extractedSkills: z.array(z.string()).optional(),
  evaluation: rawEvaluationSchema,
})

function scoreToLevel(score: number): 'high' | 'medium' | 'low' {
  if (score >= 75) return 'high'
  if (score >= 50) return 'medium'
  return 'low'
}

function cleanOptionalList(values: string[] | undefined): string[] {
  if (!Array.isArray(values)) return []
  return [...new Set(values.map(item => item.trim()).filter(Boolean))]
}

function ensureStringList(values: string[] | undefined, fallback: string[]): string[] {
  const cleaned = cleanOptionalList(values)
  return cleaned.length > 0 ? cleaned : fallback
}

export function parseJobMatchRequest(value: unknown): JobMatchRequest {
  const parsed = jobMatchRequestSchema.safeParse(value)
  if (!parsed.success) {
    throw new JobsAnalysisError(
      'JOBS_INVALID_REQUEST',
      '請提供有效的個人探索畫像與至少 1 筆職缺資料（最多 30 筆）。',
      400,
      false,
    )
  }
  return parsed.data
}

export function parseCustomJdRequest(value: unknown): CustomJdRequest {
  const parsed = customJdRequestSchema.safeParse(value)
  if (!parsed.success) {
    throw new JobsAnalysisError(
      'JOBS_INVALID_REQUEST',
      '請提供個人探索畫像，並貼上有效的職缺內容（最多 12,000 字）再進行健檢。',
      400,
      false,
    )
  }
  return parsed.data
}

export function normalizeJobEvaluation(
  raw: z.infer<typeof rawEvaluationSchema>,
  fallback: {
    jobId?: string
    jobTitle?: string
    companyName?: string
  } = {},
): JobMatchEvaluation {
  const numeric = Number(raw.matchScore)
  const score = Number.isFinite(numeric)
    ? Math.max(0, Math.min(100, Math.round(numeric)))
    : 60

  const matchLevel =
    raw.matchLevel === 'high' || raw.matchLevel === 'medium' || raw.matchLevel === 'low'
      ? raw.matchLevel
      : scoreToLevel(score)

  return {
    jobId: raw.jobId?.trim() || fallback.jobId || 'unknown',
    jobTitle: raw.jobTitle?.trim() || fallback.jobTitle || '實習職缺',
    companyName: raw.companyName?.trim() || fallback.companyName || '企業招募',
    matchScore: score,
    matchLevel,
    matchReasons: ensureStringList(raw.matchReasons, [
      '具備良好的學習潛力與基礎能力，可勝任團隊交付任務。',
    ]),
    skillGaps: cleanOptionalList(raw.skillGaps),
    dealBreakerAlerts: cleanOptionalList(raw.dealBreakerAlerts),
    resumeTip:
      raw.resumeTip?.trim() ||
      '建議在履歷中具體呈現相關課程專題或實作作品集。',
  }
}

function getConfiguredConnection(getConnection: typeof getAzureOpenAI) {
  try {
    return getConnection()
  } catch {
    throw new JobsAnalysisError(
      'JOBS_AI_NOT_CONFIGURED',
      '職缺媒合模型的後端設定缺少或格式不正確，請檢查 Azure OpenAI 設定。',
      503,
      false,
    )
  }
}

export async function matchJobsWithAi(
  input: JobMatchRequest,
  getConnection: typeof getAzureOpenAI = getAzureOpenAI,
): Promise<JobMatchBatchResult> {
  const connection = getConfiguredConnection(getConnection)

  let response: Awaited<ReturnType<typeof connection.client.responses.create>>
  try {
    response = await connection.client.responses.create({
      model: connection.deployment,
      instructions: JOBS_BATCH_SYSTEM_PROMPT,
      input: JSON.stringify({ profile: input.profile, jobs: input.jobs }),
      text: {
        format: {
          type: 'json_schema',
          name: 'jobs_batch_match',
          strict: true,
          schema: JOBS_BATCH_RESPONSE_SCHEMA,
        },
      },
      max_output_tokens: 8000,
      store: false,
    })
  } catch {
    throw new JobsAnalysisError(
      'JOBS_AI_UNAVAILABLE',
      '目前無法取得 AI 職缺媒合結果，請稍後重試。',
      503,
      true,
    )
  }

  if (
    !('status' in response) ||
    response.status !== 'completed' ||
    !('output_text' in response) ||
    !response.output_text
  ) {
    throw new JobsAnalysisError(
      'JOBS_AI_INCOMPLETE',
      'AI 尚未產生完整的職缺媒合報告，請稍後重試一次。',
      502,
      true,
    )
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(response.output_text)
  } catch {
    throw new JobsAnalysisError(
      'JOBS_INVALID_RESPONSE',
      'AI 回傳的職缺媒合格式不正確，請重試一次。',
      502,
      true,
    )
  }

  const parsed = rawBatchOutputSchema.safeParse(parsedJson)
  if (!parsed.success || parsed.data.evaluations.length === 0) {
    throw new JobsAnalysisError(
      'JOBS_INVALID_RESPONSE',
      'AI 回傳的職缺媒合格式不正確，請重試一次。',
      502,
      true,
    )
  }

  const jobLookup = new Map(input.jobs.map(job => [job.id, job]))
  const evaluations = parsed.data.evaluations
    .map(item => {
      const id = item.jobId?.trim() ?? ''
      const ref = jobLookup.get(id)
      return normalizeJobEvaluation(item, {
        jobId: id || 'unknown',
        jobTitle: ref?.title ?? '實習職缺',
        companyName: ref?.company ?? '企業招募',
      })
    })
    .sort((a, b) => b.matchScore - a.matchScore)

  return {
    evaluations,
    analysisMode: 'live_ai',
  }
}

export async function analyzeCustomJdWithAi(
  input: CustomJdRequest,
  getConnection: typeof getAzureOpenAI = getAzureOpenAI,
): Promise<CustomJdAnalysisResult> {
  const connection = getConfiguredConnection(getConnection)

  let response: Awaited<ReturnType<typeof connection.client.responses.create>>
  try {
    response = await connection.client.responses.create({
      model: connection.deployment,
      instructions: CUSTOM_JD_SYSTEM_PROMPT,
      input: JSON.stringify({
        profile: input.profile,
        rawJdText: input.rawJdText,
      }),
      text: {
        format: {
          type: 'json_schema',
          name: 'custom_jd_analysis',
          strict: true,
          schema: CUSTOM_JD_RESPONSE_SCHEMA,
        },
      },
      max_output_tokens: 6000,
      store: false,
    })
  } catch {
    throw new JobsAnalysisError(
      'JOBS_AI_UNAVAILABLE',
      '目前無法取得 AI 自訂職缺健檢結果，請稍後重試。',
      503,
      true,
    )
  }

  if (
    !('status' in response) ||
    response.status !== 'completed' ||
    !('output_text' in response) ||
    !response.output_text
  ) {
    throw new JobsAnalysisError(
      'JOBS_AI_INCOMPLETE',
      'AI 尚未產生完整的職缺健檢報告，請稍後重試一次。',
      502,
      true,
    )
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(response.output_text)
  } catch {
    throw new JobsAnalysisError(
      'JOBS_INVALID_RESPONSE',
      'AI 回傳的職缺健檢格式不正確，請重試一次。',
      502,
      true,
    )
  }

  const parsed = rawCustomJdOutputSchema.safeParse(parsedJson)
  if (!parsed.success) {
    throw new JobsAnalysisError(
      'JOBS_INVALID_RESPONSE',
      'AI 回傳的職缺健檢格式不正確，請重試一次。',
      502,
      true,
    )
  }

  return {
    evaluation: normalizeJobEvaluation(parsed.data.evaluation, {
      jobId: 'custom-jd',
      jobTitle: '自訂貼上職缺',
      companyName: '外部求職平台職缺',
    }),
    extractedSkills: cleanOptionalList(parsed.data.extractedSkills),
    analysisMode: 'live_ai',
  }
}
