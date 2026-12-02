import { appConfig } from '../../../config/app-config'
import { ApiError, apiRequest } from '../../../services/api'
import { loadSavedAnalysis } from '../../explore/services/exploreStorage'
import {
  CURATED_INTERNSHIP_JOBS,
  DEFAULT_EXPLORE_PROFILE,
} from '../data/jobs'
import type {
  CustomJdAnalysisResult,
  InternshipJob,
  JobMatchBatchResult,
  JobMatchEvaluation,
  UserExploreProfile,
} from '../types'

export interface LoadedProfileState {
  profile: UserExploreProfile
  isFromExplore: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function toStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  return value
    .filter((item): item is string => typeof item === 'string')
    .map((s) => s.trim())
    .filter(Boolean)
}

function isDemoFallbackAllowed(): boolean {
  return appConfig.modes.analysis_mode === 'prewritten_demo'
}

function hasFirebaseWebConfig(): boolean {
  return [
    import.meta.env.VITE_FIREBASE_API_KEY,
    import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    import.meta.env.VITE_FIREBASE_PROJECT_ID,
    import.meta.env.VITE_FIREBASE_APP_ID,
  ].every((value) => typeof value === 'string' && value.trim().length > 0)
}

async function resolveIdToken(explicitToken?: string): Promise<string> {
  if (explicitToken?.trim()) return explicitToken.trim()

  if (!hasFirebaseWebConfig()) {
    throw new ApiError(
      {
        code: 'AUTH_REQUIRED',
        message: '登入服務尚未設定，請先完成 Firebase 設定並登入後再進行 AI 職缺分析。',
        retryable: false,
      },
      401,
    )
  }

  const { auth, getIdToken } = await import('../../auth/auth')
  if (!auth.currentUser) {
    throw new ApiError(
      {
        code: 'AUTH_REQUIRED',
        message: '請先完成 Google 登入，再進行 AI 職缺媒合與健檢。',
        retryable: false,
      },
      401,
    )
  }

  try {
    return await getIdToken()
  } catch {
    throw new ApiError(
      {
        code: 'AUTH_REQUIRED',
        message: '無法取得登入憑證，請重新登入後再試。',
        retryable: false,
      },
      401,
    )
  }
}

function scoreToLevel(score: number): 'high' | 'medium' | 'low' {
  if (score >= 75) return 'high'
  if (score >= 50) return 'medium'
  return 'low'
}

function normalizeEvaluation(
  raw: unknown,
  fallback: { jobId: string; jobTitle: string; companyName: string },
): JobMatchEvaluation | null {
  if (!isRecord(raw)) return null
  const rawScore = Number(raw.matchScore)
  const matchScore = Number.isFinite(rawScore)
    ? Math.max(0, Math.min(100, Math.round(rawScore)))
    : 60

  const matchLevel =
    raw.matchLevel === 'high' ||
    raw.matchLevel === 'medium' ||
    raw.matchLevel === 'low'
      ? raw.matchLevel
      : scoreToLevel(matchScore)

  const matchReasons = toStringArray(raw.matchReasons)
  const skillGaps = toStringArray(raw.skillGaps)
  const dealBreakerAlerts = toStringArray(raw.dealBreakerAlerts)

  return {
    jobId:
      typeof raw.jobId === 'string' && raw.jobId.trim()
        ? raw.jobId.trim()
        : fallback.jobId,
    jobTitle:
      typeof raw.jobTitle === 'string' && raw.jobTitle.trim()
        ? raw.jobTitle.trim()
        : fallback.jobTitle,
    companyName:
      typeof raw.companyName === 'string' && raw.companyName.trim()
        ? raw.companyName.trim()
        : fallback.companyName,
    matchScore,
    matchLevel,
    matchReasons:
      matchReasons.length > 0
        ? matchReasons
        : ['具備基礎學習潛力，可透過實作專案快速銜接團隊任務。'],
    skillGaps,
    dealBreakerAlerts,
    resumeTip:
      typeof raw.resumeTip === 'string' && raw.resumeTip.trim()
        ? raw.resumeTip.trim()
        : '建議在履歷中具體量化過往專題成果，呼應職缺所需工具。',
  }
}

/**
 * 透過 F1 的 exploreStorage 讀取指定帳號（或訪客）已完成的探索報告；若尚未填寫則退回預設畫像確保畫面可正常展示
 */
export function loadUserExploreProfile(
  uid?: string | null,
): LoadedProfileState {
  const saved = loadSavedAnalysis(uid)
  if (!saved) {
    return { profile: DEFAULT_EXPLORE_PROFILE, isFromExplore: false }
  }

  return {
    isFromExplore: true,
    profile: {
      headline: saved.headline,
      recommendedRoles: saved.recommendedRoles,
      hardSkills: saved.hardSkills,
      softSkills: saved.softSkills,
      resumeBullets: saved.resumeBullets,
      preferences: {
        primaryGoal: saved.preferences.primaryGoal,
        workStyle: saved.preferences.workStyle,
        dealBreakers: saved.preferences.dealBreakers,
      },
    },
  }
}

/**
 * 軌道 A：批次評估精選實習職缺與使用者 F1 畫像的適配度
 */
export async function matchCuratedJobs(
  profile: UserExploreProfile,
  jobs: InternshipJob[] = CURATED_INTERNSHIP_JOBS,
  token?: string,
  signal?: AbortSignal,
): Promise<JobMatchBatchResult> {
  signal?.throwIfAborted()

  if (!appConfig.apiBaseUrl) {
    if (isDemoFallbackAllowed()) {
      return generateFallbackBatchMatch(profile, jobs, signal)
    }
    throw new ApiError({
      code: 'NOT_CONFIGURED',
      message: 'API 尚未串接。',
      retryable: false,
    })
  }

  const idToken = await resolveIdToken(token)
  signal?.throwIfAborted()

  // 配合團隊約定：VITE_API_BASE_URL 已包含 /api（例如 http://localhost:7071/api）
  const data = await apiRequest<unknown>(
    'jobs/match',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, jobs }),
      signal,
    },
    idToken,
  )

  if (!isRecord(data) || !Array.isArray(data.evaluations)) {
    throw new ApiError({
      code: 'INVALID_JOBS_MATCH_RESPONSE',
      message: 'AI 回傳的職缺媒合格式不正確，請重試一次。',
      retryable: true,
    })
  }

  const jobMap = new Map(jobs.map((j) => [j.id, j]))
  const evaluations = data.evaluations
    .map((item) => {
      const id = isRecord(item) && typeof item.jobId === 'string' ? item.jobId : ''
      const ref = jobMap.get(id)
      return normalizeEvaluation(item, {
        jobId: id || 'unknown',
        jobTitle: ref?.title ?? '實習職缺',
        companyName: ref?.company ?? '企業招募',
      })
    })
    .filter((e): e is JobMatchEvaluation => Boolean(e))
    .sort((a, b) => b.matchScore - a.matchScore)

  if (evaluations.length === 0) {
    throw new ApiError({
      code: 'EMPTY_JOBS_MATCH_RESPONSE',
      message: 'AI 未回傳任何職缺媒合結果，請重試一次。',
      retryable: true,
    })
  }

  return {
    evaluations,
    analysisMode:
      data.analysisMode === 'live_ai' ? 'live_ai' : 'prewritten_demo',
  }
}

/**
 * 軌道 B：貼上任意 104 / Cake 職缺內文進行即時適配度與排雷健檢
 */
export async function analyzeCustomJd(
  profile: UserExploreProfile,
  rawJdText: string,
  token?: string,
  signal?: AbortSignal,
): Promise<CustomJdAnalysisResult> {
  signal?.throwIfAborted()

  if (!appConfig.apiBaseUrl) {
    if (isDemoFallbackAllowed()) {
      return generateFallbackCustomJd(profile, rawJdText, signal)
    }
    throw new ApiError({
      code: 'NOT_CONFIGURED',
      message: 'API 尚未串接。',
      retryable: false,
    })
  }

  const idToken = await resolveIdToken(token)
  signal?.throwIfAborted()

  // 配合團隊約定：VITE_API_BASE_URL 已包含 /api（例如 http://localhost:7071/api）
  const data = await apiRequest<unknown>(
    'jobs/analyze-jd',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, rawJdText }),
      signal,
    },
    idToken,
  )

  if (!isRecord(data) || !isRecord(data.evaluation)) {
    throw new ApiError({
      code: 'INVALID_CUSTOM_JD_RESPONSE',
      message: 'AI 回傳的職缺健檢格式不正確，請重試一次。',
      retryable: true,
    })
  }

  const evaluation = normalizeEvaluation(data.evaluation, {
    jobId: 'custom-jd',
    jobTitle: '自訂貼上職缺分析',
    companyName: '外部求職平台職缺',
  })

  if (!evaluation) {
    throw new ApiError({
      code: 'INVALID_CUSTOM_JD_EVALUATION',
      message: 'AI 回傳的職缺健檢格式不正確，請重試一次。',
      retryable: true,
    })
  }

  return {
    evaluation,
    extractedSkills: toStringArray(data.extractedSkills),
    analysisMode:
      data.analysisMode === 'live_ai' ? 'live_ai' : 'prewritten_demo',
  }
}

// ── 本地離線模擬推導（僅在未設定 VITE_API_BASE_URL 時啟用） ──────────────────

const TRAP_KEYWORDS: Array<{ pattern: RegExp; warning: string }> = [
  {
    pattern: /行政|影印|歸檔|打雜|寄送|環境整理/,
    warning: '日常工作包含較多行政庶務與歸檔雜事，可能與你的「拒絕純行政打雜」條件衝突。',
  },
  {
    pattern: /陌生開發|電話行銷|電銷|推銷|應酬/,
    warning: '包含大量陌生電話開發或業務推廣要求，與你排斥的業務推銷條件高度重疊。',
  },
  {
    pattern: /複製貼上|制式報表|無須跨部門|無需參與.*討論/,
    warning: '工作型態偏向高度重複性單機作業且缺乏團隊互動，建議面試時確認成長空間。',
  },
]

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return Promise.reject(
      signal.reason ?? new DOMException('請求已取消。', 'AbortError'),
    )
  }
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(signal?.reason ?? new DOMException('請求已取消。', 'AbortError'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function generateFallbackBatchMatch(
  profile: UserExploreProfile,
  jobs: InternshipJob[],
  signal?: AbortSignal,
): Promise<JobMatchBatchResult> {
  await waitWithAbort(600, signal)

  const userSkillsLower = profile.hardSkills.map((s) => s.toLowerCase())
  const userRolesLower = profile.recommendedRoles.map((r) => r.toLowerCase())
  const dealBreakerText = profile.preferences.dealBreakers.join(' ')

  const evaluations: JobMatchEvaluation[] = jobs
    .map((job) => {
      const fullJobText = `${job.title} ${job.description} ${job.dailyTasks.join(' ')} ${job.workStyleTags.join(' ')}`
      const fullJobLower = fullJobText.toLowerCase()

      const matchedSkills = job.requiredSkills.filter((req) =>
        userSkillsLower.some(
          (us) => req.toLowerCase().includes(us) || us.includes(req.toLowerCase()),
        ),
      )
      const missingSkills = job.requiredSkills.filter(
        (req) => !matchedSkills.includes(req),
      )

      const roleHit = userRolesLower.some(
        (role) =>
          (role.includes('工程') || role.includes('開發')) && job.category === 'engineering' ||
          (role.includes('數據') || role.includes('ai')) && job.category === 'data' ||
          (role.includes('pm') || role.includes('企劃')) && job.category === 'pm' ||
          role.includes('資安') && job.category === 'security' ||
          (role.includes('設計') || role.includes('ui')) && job.category === 'design',
      )

      const alerts: string[] = []
      TRAP_KEYWORDS.forEach(({ pattern, warning }) => {
        if (pattern.test(fullJobText) && (dealBreakerText.length > 0 || pattern.test(fullJobLower))) {
          alerts.push(warning)
        }
      })

      let score = 52 + matchedSkills.length * 10 + (roleHit ? 18 : 0) - alerts.length * 25
      score = Math.max(25, Math.min(96, score))

      const matchReasons: string[] = []
      if (roleHit) {
        matchReasons.push(`職務方向與你在 F1 測出的「${profile.recommendedRoles[0]}」定位高度吻合。`)
      }
      if (matchedSkills.length > 0) {
        matchReasons.push(`你具備的 ${matchedSkills.join('、')} 能力可直接應用於日常任務。`)
      }
      if (matchReasons.length === 0) {
        matchReasons.push(`具備「${profile.softSkills[0] ?? '主動學習'}」特質，可作為跨領域嘗試選項。`)
      }

      return {
        jobId: job.id,
        jobTitle: job.title,
        companyName: job.company,
        matchScore: score,
        matchLevel: scoreToLevel(score),
        matchReasons,
        skillGaps: missingSkills.slice(0, 3),
        dealBreakerAlerts: alerts,
        resumeTip: `建議將履歷中的「${profile.resumeBullets[0]?.slice(0, 28) ?? '專題實作經驗'}...」置頂，並強調 ${job.requiredSkills[0] ?? '專案協作'} 成果。`,
      }
    })
    .sort((a, b) => b.matchScore - a.matchScore)

  return {
    evaluations,
    analysisMode: 'prewritten_demo',
  }
}

async function generateFallbackCustomJd(
  profile: UserExploreProfile,
  rawJdText: string,
  signal?: AbortSignal,
): Promise<CustomJdAnalysisResult> {
  await waitWithAbort(900, signal)

  const knownKeywords = [
    'Python',
    'SQL',
    'React',
    'TypeScript',
    'JavaScript',
    'Git',
    'Figma',
    'Excel',
    'Power BI',
    'FastAPI',
    'API',
    'LLM',
    'Linux',
    '簡報',
    '企劃',
  ]
  const extractedSkills = knownKeywords.filter((kw) =>
    rawJdText.toLowerCase().includes(kw.toLowerCase()),
  )

  const userSkillsLower = profile.hardSkills.map((s) => s.toLowerCase())
  const matched = extractedSkills.filter((kw) =>
    userSkillsLower.some((us) => us.includes(kw.toLowerCase())),
  )
  const missing = extractedSkills.filter((kw) => !matched.includes(kw))

  const alerts: string[] = []
  TRAP_KEYWORDS.forEach(({ pattern, warning }) => {
    if (pattern.test(rawJdText)) {
      alerts.push(warning)
    }
  })

  let score = 60 + matched.length * 8 - alerts.length * 22
  score = Math.max(25, Math.min(95, score))

  const firstLine = rawJdText.split('\n').map((l) => l.trim()).find(Boolean) ?? '貼上之實習職缺'

  return {
    evaluation: {
      jobId: 'custom-jd',
      jobTitle: firstLine.slice(0, 32),
      companyName: '外部求職平台職缺（離線試算）',
      matchScore: score,
      matchLevel: scoreToLevel(score),
      matchReasons:
        matched.length > 0
          ? [`職缺要求之 ${matched.join('、')} 與你的 F1 核心技能相符。`]
          : ['整體任務方向符合你的學習動機，建議面試時主動展現自學作品。'],
      skillGaps: missing.slice(0, 4),
      dealBreakerAlerts: alerts,
      resumeTip: `針對此職缺，建議在自我介紹中強調「${profile.headline}」並補齊 ${missing[0] ?? '相關作品集'} 案例。`,
    },
    extractedSkills: extractedSkills.length > 0 ? extractedSkills : ['專案執行', '團隊溝通'],
    analysisMode: 'prewritten_demo',
  }
}