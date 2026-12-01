import type { AnalysisMode } from '../../../types/domain'

/** F1 探索問答專用型別（僅 explore 功能使用，不放進 src/types/domain.ts） */

export type DimensionId =
  | 'passion' // 心流與熱情
  | 'skills' // 硬實力與工具
  | 'resilience' // 逆境與問題解決
  | 'teamwork' // 團隊角色與溝通
  | 'values' // 價值觀與理想實習

export interface Dimension {
  id: DimensionId
  title: string
  description: string
}

interface QuestionBase {
  id: string
  dimensionId: DimensionId
  /** 顯示給使用者的題目 */
  prompt: string
  /** 顯示給使用者的舉例或補充說明 */
  hint?: string
  /** 點擊即可帶入輸入框的靈感標籤，降低打字門檻 */
  suggestions?: string[]
  placeholder?: string
  /**
   * 這題想挖掘什麼（內部用，不要顯示給使用者）。
   * 呼叫 Azure OpenAI 時會一併帶進 payload，讓 AI 知道每題的評估重點。
   */
  purpose: string
  /** true 代表核心必答題 */
  core: boolean
}

export interface TextQuestion extends QuestionBase {
  type: 'text'
}

export interface ChoiceQuestion extends QuestionBase {
  type: 'choice'
  options: string[]
}

export type Question = TextQuestion | ChoiceQuestion

/** 使用者對單一題目的回答 */
export interface Answer {
  questionId: string
  /** 選擇題選了哪一項 */
  choice?: string
  /** 文字回答；選擇題則是選填的補充 */
  text: string
}

/** 傳送給後端 Azure OpenAI 分析的完整單題資料 */
export interface QuestionAnswerPayload {
  questionId: string
  dimensionId: DimensionId
  dimensionTitle: string
  prompt: string
  purpose: string
  choice?: string
  text: string
}

/** 後端 Azure OpenAI 回傳的個人亮點報告內容（供畫面展示、資料庫儲存與 F2 職缺媒合） */
export interface ExploreAnalysisPayload {
  /** 一句話個人定位摘要 */
  headline: string
  /** 推薦的實習職務方向（供 F2 媒合比對） */
  recommendedRoles: string[]
  /** 萃取出的硬實力與工具標籤 */
  hardSkills: string[]
  /** 萃取出的軟實力與人格亮點 */
  softSkills: string[]
  /** 轉化後的 STAR 履歷亮點句子 */
  resumeBullets: string[]
  /** 供 F2 職缺篩選的條件與排雷清單；使用者沒填的欄位為空字串或空陣列 */
  preferences: {
    primaryGoal: string
    workStyle: string
    dealBreakers: string[]
  }
}

/**
 * 前端實際使用的分析結果 = 報告內容 + 來源標記。
 * analysisMode 沿用 src/types/domain.ts 的 AnalysisMode：
 * - 'live_ai'：後端 AI 即時產生
 * - 'prewritten_demo'：本機示範內容，畫面上必須標示，不可當成 AI 分析
 */
export interface ExploreAnalysisResult extends ExploreAnalysisPayload {
  analysisMode: AnalysisMode
}

/** 頁面所處的階段。error 與 analyzing 只存在於畫面上，重新整理後會被還原。 */
export type ExploreStage =
  | 'intro'
  | 'questions'
  | 'analyzing'
  | 'error'
  | 'summary'

/** 單題修改模式：記錄正在改哪一題，以及改之前的答案（取消時還原用） */
export interface ExploreEditingState {
  questionId: string
  /** null 代表這題修改前沒有答案 */
  backup: Answer | null
}

/** 頁面完整狀態，會存進 localStorage */
export interface ExploreState {
  stage: ExploreStage
  step: number
  activeQuestionIds: string[]
  answers: Record<string, Answer>
  analysisResult: ExploreAnalysisResult | null
  editing: ExploreEditingState | null
}