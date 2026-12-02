import { z } from 'zod'
import { getAzureOpenAI } from '../../azure/openai.js'

export class ExploreAnalysisError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly status = 502,
    readonly retryable = true,
  ) {
    super(message)
    this.name = 'ExploreAnalysisError'
  }
}

const dimensionIdSchema = z.enum([
  'passion',
  'skills',
  'resilience',
  'teamwork',
  'values',
])

const questionAnswerItemSchema = z
  .object({
    questionId: z.string().trim().min(1).max(64),
    dimensionId: dimensionIdSchema,
    dimensionTitle: z.string().trim().min(1).max(64),
    prompt: z.string().trim().min(1).max(500),
    purpose: z.string().trim().min(1).max(500),
    choice: z.string().trim().max(300).optional(),
    text: z.string().max(1000),
  })
  .strict()

const exploreRequestSchema = z
  .object({
    items: z.array(questionAnswerItemSchema).min(1).max(50),
  })
  .strict()

export type ExploreQuestionAnswerItem = z.infer<typeof questionAnswerItemSchema>
export type ExploreAnalyzeRequest = z.infer<typeof exploreRequestSchema>

export interface ExploreAnalysisResult {
  headline: string
  recommendedRoles: string[]
  hardSkills: string[]
  softSkills: string[]
  resumeBullets: string[]
  preferences: {
    primaryGoal: string
    workStyle: string
    dealBreakers: string[]
  }
  analysisMode: 'live_ai'
}

export const EXPLORE_SYSTEM_PROMPT = `
你是一位專精於台灣大學生（特別是資訊管理、商管、理工背景）實習招募的職涯顧問。
請仔細分析學生在各個情境題中所選的「選項（choice）」以及選填的「補充文字（text）」，綜合統計其行為傾向，輸出嚴格符合 JSON 結構的繁體中文分析報告：
- headline：一句話精準概括該學生的核心特質與職場定位（25字內，需反映其選擇組合）
- recommendedRoles：最適合的 3 個具體實習職稱，必須嚴格對應其選擇傾向（例如：後端工程實習生、數據分析實習生、產品企劃(PM)實習生、資訊安全實習生、UI/UX設計實習生等）
- hardSkills：從選項與補充文字中萃取的硬實力、工具或領域關鍵字（3~6個）
- softSkills：從團隊與逆境選項中展現的軟實力亮點（3~5個）
- resumeBullets：2~3 句可直接放進履歷的戰績句型，必須具體呼應學生在題目中選擇的解決問題方式
- preferences：
  - primaryGoal：依據價值觀題目萃取的首要實習目標
  - workStyle：依據團隊與環境題目萃取的偏好工作節奏
  - dealBreakers：依據排雷題目萃取的絕對不想碰工作內容陣列

重要分析原則（務必遵守）：
1. 嚴禁在沒有明確視覺/介面設計選項支撐的情況下，預設推薦 UI/UX 或設計類職缺！請依據多數題目的導向（如偏重系統開發、數據分析、專案企劃或資安維運）給予精準且具差異化的職稱推薦。
2. 若學生在「補充文字（text）」中有提到具體工具或專題（如 Python、SQL、資安、社團經驗等），請務必優先將其納入 hardSkills 與 resumeBullets 中。
3. 語氣專業、具體且具鼓勵性，避免空泛的套話。
`.trim()

const EXPLORE_RESPONSE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'headline',
    'recommendedRoles',
    'hardSkills',
    'softSkills',
    'resumeBullets',
    'preferences',
  ],
  properties: {
    headline: { type: 'string' },
    recommendedRoles: { type: 'array', items: { type: 'string' } },
    hardSkills: { type: 'array', items: { type: 'string' } },
    softSkills: { type: 'array', items: { type: 'string' } },
    resumeBullets: { type: 'array', items: { type: 'string' } },
    preferences: {
      type: 'object',
      additionalProperties: false,
      required: ['primaryGoal', 'workStyle', 'dealBreakers'],
      properties: {
        primaryGoal: { type: 'string' },
        workStyle: { type: 'string' },
        dealBreakers: { type: 'array', items: { type: 'string' } },
      },
    },
  },
} as const

const rawOutputSchema = z.object({
  headline: z.string().optional(),
  recommendedRoles: z.array(z.string()).optional(),
  hardSkills: z.array(z.string()).optional(),
  softSkills: z.array(z.string()).optional(),
  resumeBullets: z.array(z.string()).optional(),
  preferences: z
    .object({
      primaryGoal: z.string().optional(),
      workStyle: z.string().optional(),
      dealBreakers: z.array(z.string()).optional(),
    })
    .optional(),
})

export function parseExploreRequest(value: unknown): ExploreAnalyzeRequest {
  const parsed = exploreRequestSchema.safeParse(value)
  if (!parsed.success) {
    throw new ExploreAnalysisError(
      'EXPLORE_INVALID_REQUEST',
      '請提供有效的探索問答資料（至少 1 題、最多 50 題）。',
      400,
      false,
    )
  }
  return parsed.data
}

function cleanStringList(values: string[] | undefined, fallback: string[]): string[] {
  if (!Array.isArray(values)) return fallback
  const cleaned = [...new Set(values.map(item => item.trim()).filter(Boolean))]
  return cleaned.length > 0 ? cleaned : fallback
}

export function normalizeExploreResult(value: unknown): ExploreAnalysisResult {
  const parsed = rawOutputSchema.safeParse(value)
  if (!parsed.success) {
    throw new ExploreAnalysisError(
      'EXPLORE_INVALID_RESPONSE',
      'AI 回傳的探索分析格式不正確，請重試一次。',
      502,
      true,
    )
  }

  const raw = parsed.data
  const prefs = raw.preferences ?? {}
  const dealBreakers = Array.isArray(prefs.dealBreakers)
    ? [...new Set(prefs.dealBreakers.map(item => item.trim()).filter(Boolean))]
    : []

  return {
    headline: raw.headline?.trim() || '具備主動學習與問題解決潛力的實習候選人',
    recommendedRoles: cleanStringList(raw.recommendedRoles, [
      '軟體與系統開發實習生',
      '產品專案 (PM) 實習生',
    ]),
    hardSkills: cleanStringList(raw.hardSkills, ['問題拆解與整理', '跨工具學習應用']),
    softSkills: cleanStringList(raw.softSkills, ['團隊溝通協作', '臨場應變能力']),
    resumeBullets: cleanStringList(raw.resumeBullets, [
      '能依據專案需求快速學習工具並完成指派任務。',
    ]),
    preferences: {
      primaryGoal: prefs.primaryGoal?.trim() ?? '',
      workStyle: prefs.workStyle?.trim() ?? '',
      dealBreakers,
    },
    analysisMode: 'live_ai',
  }
}

export async function analyzeExploreItems(
  input: ExploreAnalyzeRequest,
  getConnection: typeof getAzureOpenAI = getAzureOpenAI,
): Promise<ExploreAnalysisResult> {
  let connection: ReturnType<typeof getAzureOpenAI>
  try {
    connection = getConnection()
  } catch {
    throw new ExploreAnalysisError(
      'EXPLORE_AI_NOT_CONFIGURED',
      '探索分析模型的後端設定缺少或格式不正確，請檢查 Azure OpenAI 設定。',
      503,
      false,
    )
  }

  let response: Awaited<ReturnType<typeof connection.client.responses.create>>
  try {
    response = await connection.client.responses.create({
      model: connection.deployment,
      instructions: EXPLORE_SYSTEM_PROMPT,
      input: JSON.stringify(input.items),
      text: {
        format: {
          type: 'json_schema',
          name: 'explore_analysis',
          strict: true,
          schema: EXPLORE_RESPONSE_SCHEMA,
        },
      },
      max_output_tokens: 6000,
      store: false,
    })
  } catch {
    throw new ExploreAnalysisError(
      'EXPLORE_AI_UNAVAILABLE',
      '目前無法取得 AI 探索分析，請稍後重試。',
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
    throw new ExploreAnalysisError(
      'EXPLORE_AI_INCOMPLETE',
      'AI 尚未產生完整報告，請重試一次；你的作答仍保留。',
      502,
      true,
    )
  }

  let parsedJson: unknown
  try {
    parsedJson = JSON.parse(response.output_text)
  } catch {
    throw new ExploreAnalysisError(
      'EXPLORE_INVALID_RESPONSE',
      'AI 回傳的探索分析格式不正確，請重試一次。',
      502,
      true,
    )
  }

  return normalizeExploreResult(parsedJson)
}
