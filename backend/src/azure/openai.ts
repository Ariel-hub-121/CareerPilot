import OpenAI from 'openai'
import { z } from 'zod'

const configSchema = z.object({
  AZURE_OPENAI_API_KEY: z.string().trim().min(1),
  AZURE_OPENAI_BASE_URL: z.string().trim().url().refine(value => {
    const url = new URL(value)
    return url.protocol === 'https:'
      && /\/openai\/v1\/?$/.test(url.pathname)
      && !url.search && !url.hash && !url.username && !url.password
  }),
  AZURE_OPENAI_DEPLOYMENT: z.string().trim().min(1),
})

interface AzureOpenAIConnection {
  client: OpenAI
  deployment: string
}

let connection: AzureOpenAIConnection | undefined

// 延後到實際呼叫時初始化，並在同一個後端程序內共用 Client。
export function getAzureOpenAI(): AzureOpenAIConnection {
  if (connection) return connection

  const result = configSchema.safeParse({
    AZURE_OPENAI_API_KEY: process.env.AZURE_OPENAI_API_KEY,
    AZURE_OPENAI_BASE_URL: process.env.AZURE_OPENAI_BASE_URL,
    AZURE_OPENAI_DEPLOYMENT: process.env.AZURE_OPENAI_DEPLOYMENT,
  })

  if (!result.success) {
    const fields = [...new Set(result.error.issues.map(issue => issue.path.join('.')))]
    // 只顯示欄位名稱，避免把金鑰或設定內容寫入錯誤訊息。
    throw new Error(`Azure OpenAI 設定缺少或格式不正確：${fields.join('、')}`)
  }

  const config = result.data
  connection = {
    client: new OpenAI({
      apiKey: config.AZURE_OPENAI_API_KEY,
      baseURL: `${config.AZURE_OPENAI_BASE_URL.replace(/\/+$/, '')}/`,
      timeout: 60_000,
      maxRetries: 0,
    }),
    deployment: config.AZURE_OPENAI_DEPLOYMENT,
  }
  return connection
}

// 只負責模型呼叫；各功能自行提供文字及指令。
export async function generateText(input: string, instructions?: string): Promise<string> {
  if (!input.trim()) throw new Error('模型輸入文字不可為空白。')

  const { client, deployment } = getAzureOpenAI()
  const response = await client.responses.create({
    model: deployment,
    input,
    instructions,
    max_output_tokens: 1024,
    store: false,
  })

  if (response.status !== 'completed') {
    throw new Error('Azure OpenAI 尚未產生完整回應，請檢查輸出限制或稍後重試。')
  }

  const text = response.output_text.trim()
  if (!text) throw new Error('Azure OpenAI 沒有回傳文字內容。')
  return text
}
