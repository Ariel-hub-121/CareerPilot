/** F2 職缺媒合專用型別（僅 jobs 功能使用；要跨功能共用時再經 PR 移到 src/types/domain.ts） */

/** 資料來源。新增來源時在這裡加一個 id，並寫一個對應的 adapter。 */
export type JobSourceId =
  | 'ncu-internship' // NCU 專案校外實習網
  | 'ncu-career-announcement' // 職涯發展中心徵才與實習公告
  | 'ncu-mis' // 資管系網公告
  | 'microsoft-student-program' // 台灣微軟未來生涯體驗計畫
  | 'company-official' // 企業官網的實習生計畫

/**
 * 截止日期的種類：
 * - fixed：有明確截止日，applyDeadline 必填
 * - rolling：額滿為止、隨時收件等，沒有截止日
 * - unknown：公告沒寫或解析不出來，要請使用者回原網站確認
 */
export type DeadlineKind = 'fixed' | 'rolling' | 'unknown'

export interface JobPosting {
  /** `${source}:${來源網站上的穩定編號或網址雜湊}`，同一筆職缺重複抓取時 id 要相同 */
  id: string
  source: JobSourceId
  /** 原始公告網址，必填：讓使用者能回去確認，也是「可解釋」的依據 */
  sourceUrl: string
  company: string
  title: string
  location?: string
  description: string
  requirements: string[]
  deadlineKind: DeadlineKind
  /** 'YYYY-MM-DD'，台北時間；當天 23:59:59 前都算有效。非 fixed 時為 null */
  applyDeadline: string | null
  /** 最後一次從來源確認這筆資料的時間（ISO 8601），用來判斷資料是否過舊 */
  retrievedAt: string
}

/**
 * 職缺目前的狀態，由 getPostingStatus 在「查詢當下」算出來，不要存進資料庫：
 * 存下來的狀態會隨時間過期，是最常見的「顯示已截止職缺」的原因。
 */
export type PostingStatus =
  | 'open'
  | 'closing_soon'
  | 'rolling'
  | 'unknown'
  | 'expired'