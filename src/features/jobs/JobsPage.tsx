import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  ClipboardPaste,
  Compass,
  FileSearch,
  Loader2,
  LogIn,
  LogOut,
  RefreshCw,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { appConfig } from '../../config/app-config'
import { ApiError } from '../../services/api'
import { PageHeading } from '../../shared/PageHeading'
import type { AnalysisMode } from '../../types/domain'
import { useAuth } from '../auth/AuthProvider'
import { fetchExplorationHistory } from '../history/services/historyApi'
import { JobMatchCard } from './components/JobMatchCard'
import { CURATED_INTERNSHIP_JOBS, JOB_CATEGORIES } from './data/jobs'
import {
  analyzeCustomJd,
  loadUserExploreProfile,
  matchCuratedJobs,
} from './services/jobsApi'
import type {
  CustomJdAnalysisResult,
  JobCategory,
  JobMatchEvaluation,
} from './types'
import { filterActivePostings } from './utils/deadline'
import './JobsPage.css'

type ActiveTab = 'curated' | 'custom'

const SAMPLE_104_JD = `【職缺名稱】AI 產品與數據分析實習生
【公司名稱】雲智數位科技股份有限公司
【工作內容】
1. 協助產品經理整理用戶訪談回饋與使用行為數據，使用 Python 或 SQL 產出每週功能優化分析報表。
2. 參與生成式 AI 客服機器人專案，協助設計 Prompt 測試案例並追蹤模型回答準確率。
3. 與前後端工程師協作進行新功能驗收測試（UAT），撰寫清晰的問題回報文件。
【條件要求】
- 資訊管理、資訊工程或商管相關科系大三以上學生，每週可配合進班 3 天。
- 具備基礎 Python 或 SQL 資料處理經驗，對 AI 應用與產品規劃有熱情。
- 良好的跨團隊溝通與邏輯拆解能力（無需陌生電話開發或純行政打雜）。`

export function JobsPage() {
  const {
    status: authStatus,
    user,
    pendingAction,
    requestSignIn,
    requestSignOut,
  } = useAuth()
  const needsAuth = Boolean(appConfig.apiBaseUrl)
  const isSignedIn = Boolean(user)
  const isSigningIn = pendingAction === 'sign-in'
  const isSigningOut = pendingAction === 'sign-out'
  const batchRequestIdRef = useRef(0)
  const customRequestIdRef = useRef(0)
  const batchAbortRef = useRef<AbortController | null>(null)
  const customAbortRef = useRef<AbortController | null>(null)

  const [profileState, setProfileState] = useState(() =>
    loadUserExploreProfile(user?.uid),
  )
  const [activeTab, setActiveTab] = useState<ActiveTab>('curated')
  const [selectedCategory, setSelectedCategory] = useState<JobCategory>('all')

  // 軌道 A：精選實習批次媒合狀態
  const [evaluations, setEvaluations] = useState<JobMatchEvaluation[]>([])
  const [batchMode, setBatchMode] = useState<AnalysisMode | null>(null)
  const [isLoadingBatch, setIsLoadingBatch] = useState<boolean>(true)
  const [batchError, setBatchError] = useState<string | null>(null)
  const [batchNeedsSignIn, setBatchNeedsSignIn] = useState<boolean>(false)

  // 軌道 B：貼上外部 104 / Cake 職缺健檢狀態
  const [customJdText, setCustomJdText] = useState<string>('')
  const [customJdUrl, setCustomJdUrl] = useState<string>('')
  const [isAnalyzingJd, setIsAnalyzingJd] = useState<boolean>(false)
  const [customJdError, setCustomJdError] = useState<string | null>(null)
  const [customJdNeedsSignIn, setCustomJdNeedsSignIn] = useState<boolean>(false)
  const [customJdResult, setCustomJdResult] =
    useState<CustomJdAnalysisResult | null>(null)

  const activeCuratedJobs = useMemo(
    () => filterActivePostings(CURATED_INTERNSHIP_JOBS),
    [],
  )

  const resolveLatestProfile = useCallback(
    async (signal?: AbortSignal) => {
      const local = loadUserExploreProfile(user?.uid)
      if (local.isFromExplore || !user?.uid || !appConfig.apiBaseUrl) {
        return local
      }

      // 本機無該帳號 F1 暫存時（例如換裝置或清快取後登入），嘗試從雲端歷程補讀最新一筆探索報告
      try {
        const cloudItems = await fetchExplorationHistory(user.uid, signal)
        const newest = cloudItems[0]?.result
        if (!newest) return local
        return {
          isFromExplore: true,
          profile: {
            headline: newest.headline,
            recommendedRoles: Array.isArray(newest.recommendedRoles)
              ? newest.recommendedRoles
              : [],
            hardSkills: Array.isArray(newest.hardSkills)
              ? newest.hardSkills
              : [],
            softSkills: Array.isArray(newest.softSkills)
              ? newest.softSkills
              : [],
            resumeBullets: Array.isArray(newest.resumeBullets)
              ? newest.resumeBullets
              : [],
            preferences: {
              primaryGoal: newest.preferences?.primaryGoal ?? '',
              workStyle: newest.preferences?.workStyle ?? '',
              dealBreakers: Array.isArray(newest.preferences?.dealBreakers)
                ? newest.preferences.dealBreakers
                : [],
            },
          },
        }
      } catch (cloudError) {
        if (
          signal?.aborted ||
          (cloudError instanceof DOMException &&
            cloudError.name === 'AbortError')
        ) {
          throw cloudError
        }
        // 雲端探索歷程暫不可用時，不阻斷媒合，維持預設測試畫像
        return local
      }
    },
    [user?.uid],
  )

  const runBatchMatch = useCallback(async () => {
    batchAbortRef.current?.abort()
    const controller = new AbortController()
    batchAbortRef.current = controller

    const requestId = ++batchRequestIdRef.current
    setIsLoadingBatch(true)
    setBatchError(null)
    setBatchNeedsSignIn(false)

    try {
      const latest = await resolveLatestProfile(controller.signal)
      if (batchRequestIdRef.current !== requestId || controller.signal.aborted) {
        return
      }
      setProfileState(latest)

      const result = await matchCuratedJobs(
        latest.profile,
        activeCuratedJobs,
        undefined,
        controller.signal,
      )
      if (batchRequestIdRef.current !== requestId) return
      setEvaluations(result.evaluations)
      setBatchMode(result.analysisMode)
    } catch (error) {
      if (
        batchRequestIdRef.current !== requestId ||
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (error instanceof ApiError && error.code === 'AUTH_REQUIRED') {
        setBatchNeedsSignIn(true)
        setBatchError(
          isSignedIn
            ? '登入憑證未能通過後端驗證，請先登出後再重新登入，或確認前後端 Firebase 專案設定一致。'
            : error.message,
        )
      } else if (
        error instanceof ApiError &&
        error.code === 'JOBS_AUTH_UNAVAILABLE'
      ) {
        setBatchError(
          '後端登入驗證服務暫時無法使用，請聯絡系統管理者確認 Firebase 設定後再試。',
        )
      } else {
        setBatchError(
          error instanceof Error
            ? `職缺媒合連線失敗（${error.message}），請稍後再試。`
            : '職缺媒合連線失敗，請稍後再試。',
        )
      }
    } finally {
      if (batchRequestIdRef.current === requestId) {
        setIsLoadingBatch(false)
      }
    }
  }, [activeCuratedJobs, isSignedIn, resolveLatestProfile])

  // 登入狀態或帳號變更時清理上一位使用者的私人分析快取，並中止過期請求
  useEffect(() => {
    batchAbortRef.current?.abort()
    customAbortRef.current?.abort()
    batchRequestIdRef.current += 1
    customRequestIdRef.current += 1
    setCustomJdResult(null)
    setCustomJdError(null)
    setCustomJdNeedsSignIn(false)
    setIsAnalyzingJd(false)

    if (needsAuth) {
      if (authStatus === 'loading') {
        setIsLoadingBatch(true)
        return
      }
      if (authStatus !== 'authenticated') {
        setProfileState(loadUserExploreProfile(null))
        setEvaluations([])
        setBatchMode(null)
        setIsLoadingBatch(false)
        setBatchError(null)
        setBatchNeedsSignIn(false)
        return
      }
    }
    void runBatchMatch()

    return () => {
      batchAbortRef.current?.abort()
      customAbortRef.current?.abort()
      batchRequestIdRef.current += 1
      customRequestIdRef.current += 1
    }
  }, [authStatus, user?.uid, needsAuth, runBatchMatch])

  const jobMap = useMemo(
    () => new Map(activeCuratedJobs.map((job) => [job.id, job])),
    [activeCuratedJobs],
  )

  const filteredEvaluations = useMemo(() => {
    if (selectedCategory === 'all') return evaluations
    return evaluations.filter((ev) => {
      const job = jobMap.get(ev.jobId)
      return job?.category === selectedCategory
    })
  }, [evaluations, jobMap, selectedCategory])

  const handleAnalyzeCustomJd = async () => {
    const trimmed = customJdText.trim()
    if (!trimmed) return

    if (needsAuth && authStatus === 'unauthenticated') {
      requestSignIn()
      return
    }

    customAbortRef.current?.abort()
    const controller = new AbortController()
    customAbortRef.current = controller

    const requestId = ++customRequestIdRef.current
    setIsAnalyzingJd(true)
    setCustomJdError(null)
    setCustomJdNeedsSignIn(false)
    try {
      const activeProfileState = profileState.isFromExplore
        ? profileState
        : await resolveLatestProfile(controller.signal)
      if (customRequestIdRef.current !== requestId || controller.signal.aborted) {
        return
      }
      if (activeProfileState.isFromExplore && !profileState.isFromExplore) {
        setProfileState(activeProfileState)
      }
      const result = await analyzeCustomJd(
        activeProfileState.profile,
        trimmed,
        undefined,
        controller.signal,
      )
      if (customRequestIdRef.current !== requestId) return
      setCustomJdResult(result)
    } catch (error) {
      if (
        customRequestIdRef.current !== requestId ||
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (error instanceof ApiError && error.code === 'AUTH_REQUIRED') {
        setCustomJdNeedsSignIn(true)
        setCustomJdError(
          user
            ? '登入憑證未能通過後端驗證，請先登出後再重新登入，或確認前後端 Firebase 專案設定一致。'
            : error.message,
        )
      } else if (
        error instanceof ApiError &&
        error.code === 'JOBS_AUTH_UNAVAILABLE'
      ) {
        setCustomJdError(
          '後端登入驗證服務暫時無法使用，請聯絡系統管理者確認 Firebase 設定後再試。',
        )
      } else {
        setCustomJdError(
          error instanceof Error
            ? `職缺健檢失敗（${error.message}），請稍後再試。`
            : '職缺健檢失敗，請稍後再試。',
        )
      }
    } finally {
      if (customRequestIdRef.current === requestId) {
        setIsAnalyzingJd(false)
      }
    }
  }

  const { profile, isFromExplore } = profileState
  const isWaitingForAuth = needsAuth && authStatus === 'loading'
  const isAuthBlocked = needsAuth && authStatus === 'unauthenticated'
  const isAuthUnconfigured = needsAuth && authStatus === 'unconfigured'

  return (
    <div className="jobs-page">
      <PageHeading
        eyebrow="EXPLAINABLE JOB MATCHING"
        title="可解釋職缺媒合"
        description="結合你的探索報告與排雷條件，自動評估實習契合度、技能缺口與潛在踩雷風險。"
      />

      {/* 頂部：F1 探索畫像摘要列 */}
      <section className="jobs-profile-bar" aria-label="目前使用的個人探索畫像">
        <div className="jobs-profile-bar__top">
          <div>
            <span className="jobs-profile-bar__source">
              <Sparkles size={14} aria-hidden="true" />
              {isFromExplore
                ? '已自動載入你的「探索自己」AI 報告'
                : '尚未完成探索問答（目前使用預設測試畫像）'}
            </span>
            <h2 className="jobs-profile-bar__headline">{profile.headline}</h2>
          </div>

          <div className="jobs-profile-bar__actions">
            <Link to="/explore" className="jobs-btn jobs-btn--ghost">
              {isFromExplore ? '修改探索回答' : '前往完成探索問答'}
            </Link>
            <button
              type="button"
              className="jobs-btn jobs-btn--ghost"
              disabled={isLoadingBatch || isWaitingForAuth || isAuthBlocked || isAuthUnconfigured}
              onClick={() => void runBatchMatch()}
            >
              <RefreshCw
                size={15}
                className={isLoadingBatch ? 'jobs-spin' : ''}
              />
              重新計算媒合
            </button>
          </div>
        </div>

        <div className="jobs-profile-bar__details">
          <div className="jobs-profile-bar__group">
            <span className="jobs-profile-bar__label">鎖定方向：</span>
            {profile.recommendedRoles.map((role) => (
              <span key={role} className="jobs-pill jobs-pill--role">
                {role}
              </span>
            ))}
          </div>

          <div className="jobs-profile-bar__group">
            <span className="jobs-profile-bar__label">核心技能：</span>
            {profile.hardSkills.map((skill) => (
              <span key={skill} className="jobs-pill">
                {skill}
              </span>
            ))}
          </div>

          {profile.preferences.dealBreakers.length > 0 && (
            <div className="jobs-profile-bar__group">
              <span className="jobs-profile-bar__label jobs-profile-bar__label--alert">
                <ShieldAlert size={14} aria-hidden="true" />
                自動排雷條件：
              </span>
              {profile.preferences.dealBreakers.map((item) => (
                <span key={item} className="jobs-pill jobs-pill--alert">
                  {item}
                </span>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* 雙軌模式切換頁籤 */}
      <div className="jobs-tabs" role="tablist" aria-label="職缺媒合模式">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'curated'}
          className={`jobs-tab ${
            activeTab === 'curated' ? 'jobs-tab--active' : ''
          }`}
          onClick={() => setActiveTab('curated')}
        >
          <Compass size={18} aria-hidden="true" />
          <span>精選實習庫自動媒合（{activeCuratedJobs.length} 筆）</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'custom'}
          className={`jobs-tab ${
            activeTab === 'custom' ? 'jobs-tab--active' : ''
          }`}
          onClick={() => setActiveTab('custom')}
        >
          <ClipboardPaste size={18} aria-hidden="true" />
          <span>貼上 104 / Cake 職缺即時健檢</span>
        </button>
      </div>

      {/* 軌道 A：精選實習庫媒合 */}
      {activeTab === 'curated' && (
        <section className="jobs-curated" aria-label="精選實習媒合清單">
          <div className="jobs-toolbar">
            <div className="jobs-filters" role="group" aria-label="職務領域篩選">
              {JOB_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`jobs-filter-btn ${
                    selectedCategory === cat.id ? 'jobs-filter-btn--active' : ''
                  }`}
                  onClick={() => setSelectedCategory(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            {batchMode && (
              <span className="jobs-mode-tag">
                {batchMode === 'live_ai'
                  ? 'Azure OpenAI 即時可解釋分析'
                  : '本機關鍵字規則試算模式'}
              </span>
            )}
          </div>

          {isWaitingForAuth && (
            <div className="jobs-state-box" aria-live="polite">
              <Loader2 size={32} className="jobs-spin" />
              <h3>正在確認登入狀態...</h3>
              <p>確認完成後將自動載入你的專屬職缺媒合結果。</p>
            </div>
          )}

          {isAuthUnconfigured && (
            <div className="jobs-state-box jobs-state-box--error" role="alert">
              <AlertCircle size={32} />
              <h3>登入服務尚未設定</h3>
              <p>
                登入服務尚未完成設定，目前無法進行 AI 職缺媒合；請聯絡專案管理者完成 Firebase 設定後再試。
              </p>
            </div>
          )}

          {isAuthBlocked && (
            <div className="jobs-state-box">
              <LogIn size={32} />
              <h3>請先登入後查看 AI 職缺媒合分析</h3>
              <p>
                登入 Google 帳號後，系統會依據你的探索畫像與排雷條件自動評估每份實習的適配度。
              </p>
              <button
                type="button"
                className="jobs-btn jobs-btn--primary"
                disabled={isSigningIn}
                onClick={requestSignIn}
              >
                <LogIn size={16} />
                {isSigningIn ? '登入視窗開啟中...' : '使用 Google 帳號登入'}
              </button>
            </div>
          )}

          {!isWaitingForAuth && !isAuthUnconfigured && !isAuthBlocked && isLoadingBatch && (
            <div className="jobs-state-box" aria-live="polite">
              <Loader2 size={32} className="jobs-spin" />
              <h3>AI 正在比對精選實習與你的排雷條件...</h3>
              <p>正在計算技能契合度並掃描是否隱藏純行政打雜任務。</p>
            </div>
          )}

          {!isWaitingForAuth &&
            !isAuthUnconfigured &&
            !isAuthBlocked &&
            !isLoadingBatch &&
            batchError && (
              <div className="jobs-state-box jobs-state-box--error" role="alert">
                <AlertCircle size={32} />
                <h3>媒合分析暫時無法完成</h3>
                <p>{batchError}</p>
                {batchNeedsSignIn ? (
                  user ? (
                    <button
                      type="button"
                      className="jobs-btn jobs-btn--primary"
                      disabled={isSigningOut}
                      onClick={requestSignOut}
                    >
                      <LogOut size={16} />
                      {isSigningOut ? '登出中...' : '先登出再重新登入'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="jobs-btn jobs-btn--primary"
                      disabled={isSigningIn}
                      onClick={requestSignIn}
                    >
                      <LogIn size={16} />
                      {isSigningIn ? '登入視窗開啟中...' : '重新登入 Google'}
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    className="jobs-btn jobs-btn--primary"
                    onClick={() => void runBatchMatch()}
                  >
                    重新嘗試
                  </button>
                )}
              </div>
            )}

          {!isWaitingForAuth &&
            !isAuthUnconfigured &&
            !isAuthBlocked &&
            !isLoadingBatch &&
            !batchError && (
              <div className="jobs-list">
                {filteredEvaluations.length === 0 ? (
                  <p className="jobs-empty">此領域目前沒有符合的實習職缺。</p>
                ) : (
                  filteredEvaluations.map((ev) => (
                    <JobMatchCard
                      key={ev.jobId}
                      evaluation={ev}
                      job={jobMap.get(ev.jobId)}
                    />
                  ))
                )}
              </div>
            )}
        </section>
      )}

      {/* 軌道 B：貼上任意 104 / Cake 職缺即時健檢 */}
      {activeTab === 'custom' && (
        <section className="jobs-custom" aria-label="貼上外部職缺即時健檢">
          <div className="jobs-custom__box">
            <div className="jobs-custom__head">
              <div>
                <h3>貼上你從 104、Cake 或企業官網看到的實習職缺描述</h3>
                <p>
                  AI 會自動比對你的 F1 核心技能、找出需要補強的能力缺口，並幫你偵測內文是否暗藏打雜或地雷條件。
                </p>
              </div>
              <button
                type="button"
                className="jobs-btn jobs-btn--ghost"
                onClick={() => {
                  setCustomJdText(SAMPLE_104_JD)
                  setCustomJdUrl('')
                }}
              >
                填入範例職缺測試
              </button>
            </div>

            <input
              type="url"
              className="jobs-custom__url-input"
              value={customJdUrl}
              onChange={(e) => setCustomJdUrl(e.target.value)}
              placeholder="（選填）貼上 104 或 Cake 單一職缺網址，例如 https://www.104.com.tw/job/..."
            />

            <textarea
              className="jobs-custom__textarea"
              rows={8}
              value={customJdText}
              onChange={(e) => setCustomJdText(e.target.value)}
              placeholder="請在此貼上完整的「工作內容」與「條件要求」文字..."
            />

            <div className="jobs-custom__actions">
              <span className="jobs-custom__hint">
                已輸入 {customJdText.trim().length} 字
              </span>
              {isAuthBlocked ? (
                <button
                  type="button"
                  className="jobs-btn jobs-btn--primary"
                  disabled={isSigningIn}
                  onClick={requestSignIn}
                >
                  <LogIn size={18} />
                  {isSigningIn ? '登入視窗開啟中...' : '先登入 Google 以啟用 AI 健檢'}
                </button>
              ) : (
                <button
                  type="button"
                  className="jobs-btn jobs-btn--primary"
                  disabled={
                    isAnalyzingJd ||
                    isWaitingForAuth ||
                    isAuthUnconfigured ||
                    customJdText.trim().length < 15
                  }
                  onClick={() => void handleAnalyzeCustomJd()}
                >
                  {isAnalyzingJd ? (
                    <>
                      <Loader2 size={18} className="jobs-spin" />
                      AI 正在進行職缺健檢...
                    </>
                  ) : (
                    <>
                      <FileSearch size={18} />
                      開始 AI 適配度與排雷健檢
                    </>
                  )}
                </button>
              )}
            </div>
          </div>

          {isAuthUnconfigured && (
            <div className="jobs-state-box jobs-state-box--error" role="alert">
              <AlertCircle size={28} />
              <p>
                登入服務尚未完成設定，目前無法進行 AI 職缺健檢；請聯絡專案管理者完成 Firebase 設定後再試。
              </p>
            </div>
          )}

          {customJdError && (
            <div className="jobs-state-box jobs-state-box--error" role="alert">
              <AlertCircle size={28} />
              <p>{customJdError}</p>
              {customJdNeedsSignIn && (
                user ? (
                  <button
                    type="button"
                    className="jobs-btn jobs-btn--primary"
                    disabled={isSigningOut}
                    onClick={requestSignOut}
                  >
                    <LogOut size={16} />
                    {isSigningOut ? '登出中...' : '先登出再重新登入'}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="jobs-btn jobs-btn--primary"
                    disabled={isSigningIn}
                    onClick={requestSignIn}
                  >
                    <LogIn size={16} />
                    {isSigningIn ? '登入視窗開啟中...' : '重新登入 Google'}
                  </button>
                )
              )}
            </div>
          )}

          {!isAuthBlocked && !isAuthUnconfigured && customJdResult && !isAnalyzingJd && (
            <div className="jobs-custom__result">
              <div className="jobs-custom__result-head">
                <h3>職缺健檢診斷報告</h3>
                <span className="jobs-mode-tag">
                  {customJdResult.analysisMode === 'live_ai'
                    ? 'Azure OpenAI 即時健檢'
                    : '本機規則試算'}
                </span>
              </div>
              <JobMatchCard
                evaluation={customJdResult.evaluation}
                extractedSkills={customJdResult.extractedSkills}
                customSourceUrl={customJdUrl}
              />
            </div>
          )}
        </section>
      )}
    </div>
  )
}

export default JobsPage