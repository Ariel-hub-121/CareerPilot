import type { AnalysisMode } from '../../../types/domain'
import type { ExploreAnalysisPayload } from '../../explore/types'

/** 職缺截止日類型（供 utils/deadline.ts 使用） */
export type DeadlineKind = 'fixed' | 'rolling' | 'unknown'

/** 職缺目前開放狀態（供 utils/deadline.ts 使用） */
export type PostingStatus =
  | 'rolling'
  | 'unknown'
  | 'expired'
  | 'closing_soon'
  | 'open'

/** 外部抓取或公告職缺基礎結構（供 utils/deadline.ts 使用） */
export interface JobPosting {
  id: string
  title: string
  company: string
  deadlineKind: DeadlineKind
  applyDeadline?: string | null
  retrievedAt?: string
  sourceUrl?: string
}

export type JobCategory =
  | 'all'
  | 'engineering'
  | 'data'
  | 'pm'
  | 'security'
  | 'design'

export interface JobCategoryOption {
  id: JobCategory
  label: string
}

export type JobSourcePlatform = '104 人力銀行' | 'Cake' | '企業官網' | '排雷測試範例'

/** 精選實習職缺資料結構（繼承 JobPosting，具備截止日與來源網址） */
export interface InternshipJob extends JobPosting {
  department: string
  category: Exclude<JobCategory, 'all'>
  location: string
  workMode: '實體進班' | '混合辦公' | '遠端彈性'
  salary: string
  duration: string
  /** 來源平台標示 */
  sourcePlatform: JobSourcePlatform
  /** 團隊文化與工作節奏標籤（對應 F1 的 workStyle） */
  workStyleTags: string[]
  /** 必備技能關鍵字 */
  requiredSkills: string[]
  /** 加分技能關鍵字 */
  preferredSkills: string[]
  /** 職缺簡介 */
  description: string
  /** 實際日常工作內容（供 AI 偵測是否包含隱形打雜或地雷條件） */
  dailyTasks: string[]
}

/** 單筆職缺的可解釋 AI 媒合診斷結果（精選職缺與自訂 JD 共用） */
export interface JobMatchEvaluation {
  jobId: string
  jobTitle: string
  companyName: string
  /** 0 ~ 100 適配度分數 */
  matchScore: number
  /** 高契合 (>= 75) / 尚可考慮 (50~74) / 需留意條件 (< 50) */
  matchLevel: 'high' | 'medium' | 'low'
  /** 綠燈：具體說明 F1 哪項能力或特質符合這份職缺 */
  matchReasons: string[]
  /** 黃燈：目前缺少或建議面試前補強的技能 */
  skillGaps: string[]
  /** 紅燈：排雷警示（比對 F1 的 preferences.dealBreakers） */
  dealBreakerAlerts: string[]
  /** 針對這份職缺的履歷調整建議 */
  resumeTip: string
}

/** 批次精選職缺媒合 API 回傳格式 */
export interface JobMatchBatchResult {
  evaluations: JobMatchEvaluation[]
  analysisMode: AnalysisMode
}

/** 貼上外部 104 / Cake 職缺內文即時健檢 API 回傳格式 */
export interface CustomJdAnalysisResult {
  evaluation: JobMatchEvaluation
  extractedSkills: string[]
  analysisMode: AnalysisMode
}

/** 傳送給後端媒合引擎的使用者畫像格式 */
export type UserExploreProfile = ExploreAnalysisPayload