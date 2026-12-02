import type { JobPosting, PostingStatus } from '../types'

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * 把公告上的日期字串轉成 'YYYY-MM-DD'；認不出來就回傳 null（不要猜）。
 * 支援：2026-12-01、2026/12/1、2026.12.01、115/12/01、115.12.1、115年12月1日
 * 小於 1911 的年份一律視為民國年（NCU 公告常用民國年，例如 113.07.01）。
 */
export function normalizeDate(raw: string): string | null {
  const match = raw
    .trim()
    .match(/^(\d{2,4})\s*[./\-年]\s*(\d{1,2})\s*[./\-月]\s*(\d{1,2})\s*日?$/)
  if (!match) return null

  let year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1911) year += 1911

  // 用 UTC 建立再比對，擋掉 2/30、13 月這類不存在的日期
  const date = new Date(Date.UTC(year, month - 1, day))
  const valid =
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  if (!valid) return null

  const mm = String(month).padStart(2, '0')
  const dd = String(day).padStart(2, '0')
  return `${year}-${mm}-${dd}`
}

/**
 * 判斷職缺「現在」的狀態。截止日當天整天都算有效（到台北時間 23:59:59）。
 * 不依賴使用者電腦的時區，所以在 UTC 的伺服器（Azure Functions）上結果也一樣。
 */
export function getPostingStatus(
  posting: Pick<JobPosting, 'deadlineKind' | 'applyDeadline'>,
  now: Date = new Date(),
  soonDays = 7,
): PostingStatus {
  if (posting.deadlineKind === 'rolling') return 'rolling'
  if (posting.deadlineKind === 'unknown' || !posting.applyDeadline) {
    return 'unknown'
  }

  const normalized = normalizeDate(posting.applyDeadline)
  if (!normalized) return 'unknown'

  const endOfDay = new Date(`${normalized}T23:59:59+08:00`)
  const msLeft = endOfDay.getTime() - now.getTime()
  if (msLeft < 0) return 'expired'
  return msLeft <= soonDays * DAY_MS ? 'closing_soon' : 'open'
}

/** 去掉已截止的職缺。未標示截止日的會保留，畫面上要提示「請回原網站確認」。 */
export function filterActivePostings<
  T extends Pick<JobPosting, 'deadlineKind' | 'applyDeadline'>,
>(postings: T[], now: Date = new Date()): T[] {
  return postings.filter((p) => getPostingStatus(p, now) !== 'expired')
}

/** 資料超過幾天沒有重新確認，就視為可能過期。 */
export function isStale(
  retrievedAt: string,
  now: Date = new Date(),
  maxAgeDays = 3,
): boolean {
  const time = new Date(retrievedAt).getTime()
  if (Number.isNaN(time)) return true
  return now.getTime() - time > maxAgeDays * DAY_MS
}