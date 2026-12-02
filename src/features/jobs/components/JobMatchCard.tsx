import { useEffect, useState } from 'react'
import {
  AlertOctagon,
  AlertTriangle,
  Bookmark,
  Briefcase,
  CalendarClock,
  CheckCircle2,
  Clock,
  DollarSign,
  ExternalLink,
  MapPin,
  Sparkles,
} from 'lucide-react'
import { useAuth } from '../../auth/AuthProvider'
import {
  fetchFavoriteJobs,
  HISTORY_UPDATED_EVENT,
  isFavoriteJobCached,
  toggleFavoriteJob,
} from '../../history/services/historyApi'
import type { InternshipJob, JobMatchEvaluation } from '../types'
import { getPostingStatus } from '../utils/deadline'
import './JobMatchCard.css'

interface JobMatchCardProps {
  evaluation: JobMatchEvaluation
  /** 精選職缺會傳入完整職缺資訊；自訂貼上 JD 則為 undefined */
  job?: InternshipJob
  /** 自訂貼上 JD 時由 AI 萃取出的關鍵技能 */
  extractedSkills?: string[]
  /** 自訂貼上 JD 時使用者填寫的 104 / Cake 單一職缺網址 */
  customSourceUrl?: string
}

const LEVEL_META: Record<
  JobMatchEvaluation['matchLevel'],
  { label: string; className: string }
> = {
  high: { label: '高度契合', className: 'job-card__badge--high' },
  medium: { label: '尚可考慮', className: 'job-card__badge--medium' },
  low: { label: '需留意條件', className: 'job-card__badge--low' },
}

function formatDeadlineLabel(job: InternshipJob): {
  text: string
  isUrgent: boolean
} {
  const status = getPostingStatus(job)
  if (job.deadlineKind === 'fixed' && job.applyDeadline) {
    return {
      text:
        status === 'closing_soon'
          ? `申請截止：${job.applyDeadline}（即將截止）`
          : `申請截止：${job.applyDeadline}`,
      isUrgent: status === 'closing_soon',
    }
  }
  if (job.deadlineKind === 'rolling') {
    return { text: '隨到隨審（額滿為止）', isUrgent: false }
  }
  return { text: '請回原網站確認截止日', isUrgent: false }
}

function resolvePlatformMeta(
  explicitPlatform?: InternshipJob['sourcePlatform'],
  url?: string,
): { badgeLabel: string | null; badgeVariant: string; buttonLabel: string } {
  const lowerUrl = (url ?? '').toLowerCase()

  if (explicitPlatform === '104 人力銀行' || lowerUrl.includes('104.com.tw')) {
    return {
      badgeLabel: '104 人力銀行',
      badgeVariant: 'job-card__source-badge--104',
      buttonLabel: '前往 104 查看此職缺',
    }
  }
  if (explicitPlatform === 'Cake' || lowerUrl.includes('cake.me')) {
    return {
      badgeLabel: 'Cake',
      badgeVariant: 'job-card__source-badge--cake',
      buttonLabel: '前往 Cake 查看此職缺',
    }
  }
  if (explicitPlatform) {
    return {
      badgeLabel: explicitPlatform,
      badgeVariant: '',
      buttonLabel: '前往官方招募頁面',
    }
  }
  return {
    badgeLabel: url ? '外部職缺連結' : null,
    badgeVariant: '',
    buttonLabel: '開啟原始職缺頁面',
  }
}

export function JobMatchCard({
  evaluation,
  job,
  extractedSkills,
  customSourceUrl,
}: JobMatchCardProps) {
  const { user, requestSignIn } = useAuth()
  const levelInfo = LEVEL_META[evaluation.matchLevel]
  const skillsToShow = job ? job.requiredSkills : (extractedSkills ?? [])
  const deadlineInfo = job ? formatDeadlineLabel(job) : null

  const rawUrl = (job?.sourceUrl ?? customSourceUrl ?? '').trim()
  const targetUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : undefined
  const platformMeta = resolvePlatformMeta(job?.sourcePlatform, targetUrl)

  const favoriteJobId =
    job?.id ?? `custom_${evaluation.companyName}_${evaluation.jobTitle}`

  const [isFavorited, setIsFavorited] = useState<boolean>(() =>
    isFavoriteJobCached(user?.uid, favoriteJobId),
  )
  const [isTogglingFavorite, setIsTogglingFavorite] = useState<boolean>(false)

  useEffect(() => {
    const uid = user?.uid
    setIsFavorited(isFavoriteJobCached(uid, favoriteJobId))
    if (!uid) return

    let active = true
    void fetchFavoriteJobs(uid)
      .then((items) => {
        if (active) {
          setIsFavorited(items.some((item) => item.jobId === favoriteJobId))
        }
      })
      .catch(() => {
        // 讀取收藏清單失敗時保留現有狀態，點擊時會再重試
      })

    const handleHistoryUpdate = (event: Event) => {
      const detail = (event as CustomEvent<{ uid?: string }>).detail
      if (!detail?.uid || detail.uid === uid) {
        setIsFavorited(isFavoriteJobCached(uid, favoriteJobId))
      }
    }

    window.addEventListener(HISTORY_UPDATED_EVENT, handleHistoryUpdate)
    return () => {
      active = false
      window.removeEventListener(HISTORY_UPDATED_EVENT, handleHistoryUpdate)
    }
  }, [user?.uid, favoriteJobId])

  const handleToggleFavorite = async () => {
    if (!user?.uid) {
      requestSignIn()
      return
    }
    if (isTogglingFavorite) return
    setIsTogglingFavorite(true)
    try {
      const nextState = await toggleFavoriteJob(user.uid, {
        jobId: favoriteJobId,
        evaluation: { ...evaluation, jobId: favoriteJobId },
        job,
        extractedSkills,
        customSourceUrl: targetUrl,
      })
      setIsFavorited(nextState)
    } catch {
      // 雲端儲存失敗時維持原狀態，不顯示假成功
    } finally {
      setIsTogglingFavorite(false)
    }
  }

  return (
    <article
      className={`job-card ${
        evaluation.dealBreakerAlerts.length > 0 ? 'job-card--has-alert' : ''
      }`}
    >
      {/* 卡片頂部：來源標籤、公司、職稱、收藏按鈕與適配分數 */}
      <header className="job-card__header">
        <div className="job-card__title-group">
          <div className="job-card__company-row">
            {platformMeta.badgeLabel && (
              <span
                className={`job-card__source-badge ${platformMeta.badgeVariant}`}
              >
                {platformMeta.badgeLabel}
              </span>
            )}
            <p className="job-card__company">
              <Briefcase size={15} aria-hidden="true" />
              <span>{evaluation.companyName}</span>
              {job?.department && (
                <span className="job-card__dept">・{job.department}</span>
              )}
            </p>
          </div>
          <h3 className="job-card__title">{evaluation.jobTitle}</h3>
        </div>

        <div className="job-card__header-right">
          <button
            type="button"
            className={`job-card__fav-btn ${
              isFavorited ? 'job-card__fav-btn--active' : ''
            }`}
            disabled={isTogglingFavorite}
            onClick={() => { void handleToggleFavorite() }}
            aria-pressed={isFavorited}
            title={isFavorited ? '取消收藏此職缺' : '收藏此職缺到我的歷程'}
          >
            <Bookmark
              size={15}
              fill={isFavorited ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            <span>{isTogglingFavorite ? '同步中...' : isFavorited ? '已收藏' : '收藏'}</span>
          </button>

          <div className={`job-card__badge ${levelInfo.className}`}>
            <span className="job-card__score">{evaluation.matchScore}%</span>
            <span className="job-card__level">{levelInfo.label}</span>
          </div>
        </div>
      </header>

      {/* 職缺基本條件與申請期限 */}
      {job && (
        <div className="job-card__meta">
          <span>
            <MapPin size={14} aria-hidden="true" />
            {job.location}（{job.workMode}）
          </span>
          <span>
            <DollarSign size={14} aria-hidden="true" />
            {job.salary}
          </span>
          <span>
            <Clock size={14} aria-hidden="true" />
            {job.duration}
          </span>
          {deadlineInfo && (
            <span
              className={
                deadlineInfo.isUrgent
                  ? 'job-card__deadline--urgent'
                  : 'job-card__deadline'
              }
            >
              <CalendarClock size={14} aria-hidden="true" />
              {deadlineInfo.text}
            </span>
          )}
        </div>
      )}

      {/* 職缺描述與日常任務（方便檢視 AI 排雷依據） */}
      {job && (
        <div className="job-card__desc-box">
          <p className="job-card__desc">{job.description}</p>
          {job.dailyTasks.length > 0 && (
            <details className="job-card__tasks">
              <summary>查看實際日常工作內容（AI 排雷檢核依據）</summary>
              <ul>
                {job.dailyTasks.map((task) => (
                  <li key={task}>{task}</li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {/* 技能與文化標籤 */}
      {(skillsToShow.length > 0 || (job && job.workStyleTags.length > 0)) && (
        <div className="job-card__tags">
          {skillsToShow.map((skill) => (
            <span key={skill} className="job-card__tag job-card__tag--skill">
              {skill}
            </span>
          ))}
          {job?.workStyleTags.map((tag) => (
            <span key={tag} className="job-card__tag">
              #{tag}
            </span>
          ))}
        </div>
      )}

      {/* 可解釋 AI 媒合診斷區 */}
      <div className="job-card__diagnosis">
        {/* 紅燈：排雷警告（若觸犯 F1 dealBreakers 優先置頂顯示） */}
        {evaluation.dealBreakerAlerts.length > 0 && (
          <div
            className="job-card__section job-card__section--alert"
            role="alert"
          >
            <h4>
              <AlertOctagon size={16} aria-hidden="true" />
              排雷警示（與你的 F1 排除條件衝突）
            </h4>
            <ul>
              {evaluation.dealBreakerAlerts.map((alert) => (
                <li key={alert}>{alert}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 綠燈：推薦亮點 */}
        <div className="job-card__section job-card__section--match">
          <h4>
            <CheckCircle2 size={16} aria-hidden="true" />
            為什麼推薦這份實習
          </h4>
          <ul>
            {evaluation.matchReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>

        {/* 黃燈：技能缺口 */}
        {evaluation.skillGaps.length > 0 && (
          <div className="job-card__section job-card__section--gap">
            <h4>
              <AlertTriangle size={16} aria-hidden="true" />
              建議面試前補強的能力缺口
            </h4>
            <ul>
              {evaluation.skillGaps.map((gap) => (
                <li key={gap}>{gap}</li>
              ))}
            </ul>
          </div>
        )}

        {/* 履歷微調建議 ＋ 單一職缺直達連結 */}
        <div className="job-card__footer">
          <div className="job-card__tip">
            <Sparkles size={15} aria-hidden="true" />
            <span>
              <strong>履歷與面試切入點：</strong>
              {evaluation.resumeTip}
            </span>
          </div>

          {targetUrl && (
            <a
              href={targetUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="job-card__link-btn"
            >
              <span>{platformMeta.buttonLabel}</span>
              <ExternalLink size={15} aria-hidden="true" />
            </a>
          )}
        </div>
      </div>
    </article>
  )
}