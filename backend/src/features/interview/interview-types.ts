/** 題型 ID：對應現有六大題型。 */
export type InterviewTypeId =
  | 'personal'
  | 'motivation'
  | 'behavior'
  | 'situational'
  | 'technical'
  | 'career_planning'

/** 正式評估等級；N/A 會在回饋型別中另外處理。 */
export type RubricLevel = 0 | 1 | 2 | 3

/** 題型定義，以及該題型使用的固定版本規準。 */
export interface InterviewType {
  type_id: InterviewTypeId
  name: string
  description: string
  rubric_id: string
  rubric_version: string
}

/** 一道正式面試題目。 */
export interface InterviewQuestion {
  question_id: string
  question_version: string
  type_id: InterviewTypeId
  text: string
  rubric_id: string
  rubric_version: string

  /** 個別題目的補充觀察重點，不是獨立評分項目。 */
  evaluation_focus?: readonly {
    id: string
    description: string
  }[]
}

/** 正式規準中的單一評分項目。 */
export interface RubricCriterion {
  criterion_id: string
  name: string
  description: string

  /** 分別描述 0、1、2、3 級的具體判準。 */
  levels: Record<'0' | '1' | '2' | '3', string>
}

/** 一套固定版本的評分規準。 */
export interface InterviewRubric {
  rubric_id: string
  rubric_version: string
  type_ids: readonly InterviewTypeId[]
  star_applicable: boolean

  /** 項目順序也是契約的一部分，回饋須使用相同順序。 */
  criteria: readonly RubricCriterion[]
}

/** 一次面試作答；重新錄音或重新作答時建立新紀錄。 */
export interface InterviewAttempt {
  attempt_id: string

  /** 後端從登入憑證取得，不接受前端自行指定擁有者。 */
  uid: string

  /** 保留作答當下的題目與規準版本。 */
  question_snapshot: InterviewQuestion
  rubric_snapshot: InterviewRubric

  answer_mode: 'audio' | 'text'
  duration_limit_seconds: 60 | 120

  /** API 使用 ISO 8601 日期字串。 */
  created_at: string
}

/** 一份特定版本的逐字稿。 */
export interface InterviewTranscript {
  transcript_id: string
  attempt_id: string

  /** 從 '1' 開始的十進位正整數字串；修改內容時建立新版本。 */
  transcript_version: string

  source: 'azure_speech' | 'manual'

  /** Speech 原始辨識內容；文字作答可為 null。 */
  raw_text: string | null

  /** 使用者目前編輯的內容，與原始辨識稿分開保存。 */
  draft_text: string

  status: 'draft' | 'confirmed'

  /** 只有使用者確認後才有內容，AI 只能使用這份文字。 */
  confirmed_text: string | null

  /** 尚未確認時為 null。 */
  confirmed_at: string | null
}

/** 錄音資訊及保存狀態，不包含音檔本體。 */
export interface AudioAsset {
  asset_id: string
  attempt_id: string

  mime_type: string

  /** 無法量測時使用 null，不能以 0 冒充量測結果。 */
  duration_seconds: number | null
  size_bytes: number | null

  /** 預設 false；同意後才能持久保存音檔。 */
  save_consent: boolean

  storage_status: 'not_saved' | 'saved' | 'deleted'

  /** 私人儲存位置識別；未保存或已刪除時為 null。 */
  storage_path: string | null
}

/** 單一評分面向的回饋。 */
export interface FeedbackItem {
  criterion_id: string
  applicable: boolean
  level: RubricLevel | null
  evidence_quote: string | null
  reason: string
  next_action: string
}

/** AI Structured Output 的根物件，只包含 items。 */
export interface InterviewEvaluationOutput {
  items: readonly FeedbackItem[]
}

/** 後端驗證並附加紀錄資訊後，回傳給前端的完整回饋。 */
export interface InterviewFeedback extends InterviewEvaluationOutput {
  feedback_id: string
  attempt_id: string
  transcript_version: InterviewTranscript['transcript_version']

  question_id: string
  question_version: string
  rubric_id: string
  rubric_version: string

  /** 修改逐字稿後，原版本回饋改為 stale。 */
  status: 'valid' | 'stale'

  /** 區分實際模型評估與人工預寫示範。 */
  source: 'live_ai' | 'prewritten_demo'

  /** 沒有實際模型或 Prompt 執行紀錄時使用 null。 */
  model_version: string | null
  prompt_version: string | null

  /** ISO 8601 日期字串。 */
  created_at: string
}

/** 取得可使用的題型、題目與規準；GET 沒有 request body。 */
export interface GetInterviewCatalogResponse {
  types: readonly InterviewType[]
  questions: readonly InterviewQuestion[]
  rubrics: readonly InterviewRubric[]
}

/** 建立一次作答；題目與規準快照由後端查詢。 */
export interface CreateInterviewAttemptRequest {
  question_id: string
  question_version: string
  answer_mode: InterviewAttempt['answer_mode']
  duration_limit_seconds: InterviewAttempt['duration_limit_seconds']
}

export interface CreateInterviewAttemptResponse {
  attempt: InterviewAttempt
}

/** 保存編輯稿；不接受前端覆寫 Speech 原始稿。 */
export interface SaveInterviewTranscriptRequest {
  attempt_id: string

  /**
   * 建立第一版文字作答時為 null。
   * 修改已有逐字稿時，傳入目前版本以避免覆蓋新資料。
   */
  expected_transcript_version: InterviewTranscript['transcript_version'] | null

  draft_text: string
}

export interface SaveInterviewTranscriptResponse {
  transcript: InterviewTranscript
}

/** 確認已保存的特定版本，由後端將編輯稿建立為確認稿。 */
export interface ConfirmInterviewTranscriptRequest {
  attempt_id: string
  transcript_version: InterviewTranscript['transcript_version']
}

export type ConfirmInterviewTranscriptResponse =
  SaveInterviewTranscriptResponse

/** 分析已確認的逐字稿；後端依 ID 取得內容與固定規準。 */
export interface EvaluateInterviewRequest {
  attempt_id: string
  transcript_version: InterviewTranscript['transcript_version']
}

/**
 * 目前頁面尚未保存伺服器端逐字稿，確認後以此契約提交本次文字。
 * attempt_id 與 transcript_version 只用來關聯本次回應，不代表伺服器紀錄或存取權限。
 * 題目及規準由後端查詢，使用者身分從 Firebase 憑證取得；不保存音檔或逐字稿。
 */
export interface EvaluateConfirmedInterviewRequest extends EvaluateInterviewRequest {
  question_id: string
  question_version: string
  confirmed_text: string
}

export interface EvaluateInterviewResponse {
  feedback: InterviewFeedback
}

/** 與前端 apiRequest 使用的錯誤格式一致。 */
export interface InterviewApiErrorResponse {
  code: string
  message: string
  retryable: boolean
}

/** GET /api/interview/types 的回應。 */
export interface GetInterviewTypesResponse {
  types: readonly InterviewType[]
}

/** POST /api/interview/questions/draw 的請求。 */
export type DrawQuestionRequest =
  | {
      mode: 'type'
      type_id: InterviewTypeId

      /** 本輪已回答的題目，省略時視為空清單。 */
      answered_question_ids?: readonly string[]
    }
  | {
      mode: 'random'

      /** 隨機模式不指定題型。 */
      type_id?: never

      answered_question_ids?: readonly string[]
    }

/** 抽題成功時，一起回傳題目、題型與固定版本規準。 */
export interface DrawQuestionResponse {
  question: InterviewQuestion
  type: InterviewType
  rubric: InterviewRubric
}
