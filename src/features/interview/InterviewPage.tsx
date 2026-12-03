import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Check,
  Clock3,
  Dice5,
  LogIn,
  RotateCcw,
  Save,
  Sparkles,
  Upload,
} from 'lucide-react'
import { PageHeading } from '../../shared/PageHeading'
import type { InterviewDuration } from '../../types/domain'
import { useAuth } from '../auth/AuthProvider'
import {
  describeInterviewError,
  drawInterviewQuestion,
  fetchInterviewTypes,
} from './interview.api'
import {
  AUDIO_CONSENT_VERSION,
  saveInterviewHistory,
  uploadInterviewAudio,
} from './interviewHistory.api'
import type {
  DrawQuestionRequest,
  DrawQuestionResponse,
  InterviewType,
  InterviewTypeId,
  InterviewUiError,
} from './interview.api'
import { AudioRecorder } from './components/AudioRecorder'
import { TranscriptEditor } from './components/TranscriptEditor'
import { FeedbackPanel } from './components/FeedbackPanel'
import { demoFeedback, demoQuestion, demoRubric, demoTranscript } from './feedback-demo'
import { useCountdown } from './hooks/useCountdown'
import { useRecorder } from './hooks/useRecorder'
import { useSpeechRecognition } from './hooks/useSpeechRecognition'
import { useTranscriptEditor } from './hooks/useTranscriptEditor'
import { useInterviewEvaluation } from './hooks/useInterviewEvaluation'

export function InterviewPage() {
  const [types, setTypes] = useState<readonly InterviewType[]>([])
  const [typesLoading, setTypesLoading] = useState(true)
  const [typesError, setTypesError] =
    useState<InterviewUiError | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  const [selectedType, setSelectedType] =
    useState<InterviewTypeId | ''>('')
  const [duration, setDuration] =
    useState<InterviewDuration>(120)

  const { user, requestSignIn } = useAuth()
  const [result, setResult] =
    useState<DrawQuestionResponse | null>(null)
  const [drawMode, setDrawMode] =
    useState<'type' | 'random' | null>(null)
  const [lastSelectionMode, setLastSelectionMode] =
    useState<'manual' | 'random'>('manual')
  const [drawError, setDrawError] =
    useState<InterviewUiError | null>(null)

  const editor = useTranscriptEditor()
  const draft = editor.transcript?.draft_text ?? ''
  const [answerMode, setAnswerMode] = useState<'audio' | 'text'>('audio')
  const [answeredIds, setAnsweredIds] = useState<string[]>([])
  const [speechEnabled, setSpeechEnabled] = useState(true)
  // 錄音保存預設關閉，僅於使用者明確勾選同意後才上傳至私有 Blob Storage。
  const [saveAudioConsent, setSaveAudioConsent] = useState(false)
  const [saveState, setSaveState] = useState<
    | { status: 'idle' }
    | { status: 'saving_text' }
    | { status: 'uploading_audio'; attemptId: string }
    | { status: 'saved'; attemptId: string; audioStatus: 'not_saved' | 'saved'; expiresAt: string | null }
    | { status: 'audio_failed'; attemptId: string; message: string }
    | { status: 'error'; message: string; needAuth?: boolean }
  >({ status: 'idle' })
  const stopRecording = useRef<() => void>(() => undefined)
  const countdown = useCountdown(duration, () => stopRecording.current())
  const speech = useSpeechRecognition(() => stopRecording.current())
  const recorder = useRecorder({
    prepare: async (stream, signal) => {
      speech.reset()
      if (speechEnabled) await speech.prepare(stream, signal)
    },
    onStart: info => {
      editor.begin(info.attemptId, speechEnabled ? 'azure_speech' : 'manual')
      if (result) setAnsweredIds(current => current.filter(id => id !== result.question.question_id))
      countdown.start(info.startedAt)
    },
    onStop: () => { countdown.stop(); void speech.stop() },
    onCancel: () => { countdown.stop(); speech.reset() },
  })
  stopRecording.current = recorder.stop
  const mediaBusy = recorder.isBusy || speech.isBusy
  const evaluation = useInterviewEvaluation({
    answer: editor.analysisInput, question: result?.question ?? null, rubric: result?.rubric ?? null,
    onFeedback: editor.acceptFeedback,
  })

  useEffect(() => {
    if (!recorder.attemptId) return
    editor.receiveSpeech(recorder.attemptId, speech.text)
    if (!mediaBusy) editor.finishSpeech(recorder.attemptId)
  }, [recorder.attemptId, speech.text, mediaBusy, editor.receiveSpeech, editor.finishSpeech])

  useEffect(() => {
    if (!mediaBusy) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [mediaBusy])

  const drawing = useRef(false)
  const drawController = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setTypesLoading(true)
    setTypesError(null)

    void fetchInterviewTypes(controller.signal)
      .then(items => {
        if (!active) return

        setTypes(items)
        setSelectedType(current =>
          items.some(item => item.type_id === current)
            ? current
            : items[0]?.type_id ?? '',
        )
      })
      .catch(error => {
        if (active) {
          setTypesError(describeInterviewError(error))
        }
      })
      .finally(() => {
        if (active) setTypesLoading(false)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [reloadKey])

  useEffect(() => {
    setSaveState({ status: 'idle' })
  }, [user?.uid])

  useEffect(() => {
    return () => {
      drawController.current?.abort()
    }
  }, [])

  const isDrawing = drawMode !== null

  const canDraw =
    !typesLoading &&
    !typesError &&
    types.length > 0 &&
    !isDrawing && !mediaBusy

  const isAnswered =
    result !== null &&
    answeredIds.includes(result.question.question_id)

  function canLeaveAnswer(): boolean {
    return (
      (!draft.trim() && !recorder.recording) ||
      isAnswered ||
      window.confirm(
        '目前回答尚未標記完成，繼續會清除這份文字與錄音，確定繼續嗎？',
      )
    )
  }

  async function handleDraw(mode: 'type' | 'random') {
    if (drawing.current || !canDraw || recorder.isActive()) return

    let input: DrawQuestionRequest

    if (mode === 'random') {
      input = {
        mode: 'random',
        answered_question_ids: answeredIds,
      }
    } else {
      if (!selectedType) return

      input = {
        mode: 'type',
        type_id: selectedType,
        answered_question_ids: answeredIds,
      }
    }

    if (!canLeaveAnswer()) return

    const controller = new AbortController()
    drawController.current = controller
    drawing.current = true

    setDrawMode(mode)
    setDrawError(null)

    try {
      const next = await drawInterviewQuestion(
        input,
        controller.signal,
      )

      if (controller.signal.aborted) return

      setResult(next)
      setSelectedType(next.type.type_id)
      setLastSelectionMode(mode === 'random' ? 'random' : 'manual')
      recorder.reset()
      speech.reset()
      countdown.reset()
      editor.reset()
      setSaveAudioConsent(false)
      setSaveState({ status: 'idle' })
    } catch (error) {
      if (!controller.signal.aborted) {
        setDrawError(describeInterviewError(error))
      }
    } finally {
      drawing.current = false

      if (!controller.signal.aborted) {
        setDrawMode(null)
      }
    }
  }

  function completeQuestion() {
    if (!result || !editor.analysisInput || drawing.current || mediaBusy) return

    const id = result.question.question_id

    setAnsweredIds(current =>
      current.includes(id) ? current : [...current, id],
    )
  }

  function startNewRound() {
    if (drawing.current || recorder.isActive() || mediaBusy || !canLeaveAnswer()) return

    recorder.reset()
    speech.reset()
    countdown.reset()
    setAnsweredIds([])
    setResult(null)
    editor.reset()
    setDrawError(null)
    setSaveAudioConsent(false)
    setSaveState({ status: 'idle' })
  }

  function startRecording() {
    if (!result || answerMode !== 'audio' || drawing.current || mediaBusy || recorder.isActive()) return
    if ((recorder.recording || draft.trim()) && !window.confirm('開始錄音會清除本題先前的錄音與文字，確定繼續嗎？')) return
    countdown.reset()
    setSaveState({ status: 'idle' })
    void recorder.start()
  }

  const currentAttemptId = editor.analysisInput?.attempt_id ?? null
  const matchingRecording =
    recorder.recording && currentAttemptId && recorder.recording.attemptId === currentAttemptId
      ? recorder.recording
      : null
  const isSavingHistory =
    saveState.status === 'saving_text' || saveState.status === 'uploading_audio'

  async function handleSaveToHistory() {
    if (!result || !editor.analysisInput || !editor.transcript || isSavingHistory || mediaBusy || isDrawing) {
      return
    }
    if (!user) {
      setSaveState({
        status: 'error',
        message: '請先登入 Google 帳號，再將本次練習保存至我的歷程（目前逐字稿與錄音會保留）。',
        needAuth: true,
      })
      return
    }

    const attemptId = editor.analysisInput.attempt_id
    const willUploadAudio = saveAudioConsent && matchingRecording !== null
    setSaveState({ status: 'saving_text' })

    try {
      await saveInterviewHistory({
        attempt_id: attemptId,
        selection_mode: lastSelectionMode,
        selected_seconds: duration,
        input_source:
          editor.transcript.source === 'azure_speech' || matchingRecording !== null
            ? 'speech'
            : 'typed',
        recording_duration_seconds: matchingRecording ? matchingRecording.durationSeconds : null,
        question_snapshot: {
          ...result.question,
          type_name: result.type.name,
          rubric: result.rubric,
        },
        transcript: {
          raw_text: editor.transcript.raw_text,
          confirmed_text: editor.analysisInput.confirmed_text,
          version: editor.analysisInput.transcript_version,
        },
        feedback: editor.feedback?.status === 'valid' ? editor.feedback : null,
        audio_consent_version: willUploadAudio ? AUDIO_CONSENT_VERSION : null,
      })
    } catch (error) {
      const uiError = describeInterviewError(error)
      setSaveState({
        status: 'error',
        message: uiError.message,
        needAuth: uiError.code === 'AUTH_REQUIRED',
      })
      return
    }

    if (!willUploadAudio || !matchingRecording) {
      setSaveState({
        status: 'saved',
        attemptId,
        audioStatus: 'not_saved',
        expiresAt: null,
      })
      return
    }

    setSaveState({ status: 'uploading_audio', attemptId })
    try {
      const uploaded = await uploadInterviewAudio(
        attemptId,
        matchingRecording.blob,
        AUDIO_CONSENT_VERSION,
      )
      setSaveState({
        status: 'saved',
        attemptId,
        audioStatus: 'saved',
        expiresAt: uploaded.expires_at,
      })
    } catch (error) {
      const uiError = describeInterviewError(error)
      setSaveState({
        status: 'audio_failed',
        attemptId,
        message: `文字紀錄與回饋已保存，但錄音上傳失敗：${uiError.message}`,
      })
    }
  }

  async function handleRetryAudioUpload() {
    if (
      saveState.status !== 'audio_failed' ||
      !matchingRecording ||
      matchingRecording.attemptId !== saveState.attemptId
    ) {
      return
    }
    const attemptId = saveState.attemptId
    setSaveState({ status: 'uploading_audio', attemptId })
    try {
      const uploaded = await uploadInterviewAudio(
        attemptId,
        matchingRecording.blob,
        AUDIO_CONSENT_VERSION,
      )
      setSaveState({
        status: 'saved',
        attemptId,
        audioStatus: 'saved',
        expiresAt: uploaded.expires_at,
      })
    } catch (error) {
      const uiError = describeInterviewError(error)
      setSaveState({
        status: 'audio_failed',
        attemptId,
        message: `文字紀錄與回饋已保存，但錄音上傳失敗：${uiError.message}`,
      })
    }
  }

  return (
    <>
      <PageHeading
        eyebrow="PRACTICE YOUR STORY"
        title="模擬面試"
        description="選擇題目與回答時間，練習把自己的經驗說清楚。"
      />

      <div className="interview-grid">
        <section className="panel interview-settings">
          <span className="pill subtle">選題與時間設定</span>
          <h2>準備一回合練習</h2>

          {typesLoading && (
            <p role="status">正在載入題型…</p>
          )}

          {typesError && (
            <div role="alert">
              <p>{typesError.message}</p>
              <button
                type="button"
                className="button login-button"
                disabled={typesLoading}
                onClick={() => setReloadKey(value => value + 1)}
              >
                重新載入題型
              </button>
            </div>
          )}

          {!typesLoading && !typesError && types.length === 0 && (
            <p role="status">目前沒有可用的題型。</p>
          )}

          <fieldset
            className="duration-field"
            disabled={!canDraw}
          >
            <legend>下一題題型</legend>

            <select
              aria-label="選擇下一題題型"
              value={selectedType}
              style={{
                width: '100%',
                padding: 12,
                border: '1px solid var(--line)',
                borderRadius: 8,
                background: 'white',
              }}
              onChange={event => {
                const next = types.find(
                  item => item.type_id === event.target.value,
                )
                if (next) setSelectedType(next.type_id)
              }}
            >
              <option value="" disabled>
                請選擇題型
              </option>

              {types.map(type => (
                <option key={type.type_id} value={type.type_id}>
                  {type.name}
                </option>
              ))}
            </select>
          </fieldset>

          <div
            style={{
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            <button
              type="button"
              className="button primary"
              disabled={!canDraw || !selectedType}
              onClick={() => {
                void handleDraw('type')
              }}
            >
              {drawMode === 'type'
                ? '抽題中…'
                : '指定題型抽題'}
            </button>

            <button
              type="button"
              className="button login-button"
              disabled={!canDraw}
              onClick={() => {
                void handleDraw('random')
              }}
            >
              <Dice5 size={18} />
              {drawMode === 'random' ? '抽題中…' : '隨機抽題'}
            </button>
          </div>

          {drawError && (
            <p role="alert" style={{ marginTop: 16 }}>
              {drawError.message}
            </p>
          )}

          <p className="small muted">
            隨機模式先從仍有題目的題型等機率抽選，再抽出一題。
          </p>

          <fieldset className="duration-field" disabled={isDrawing || mediaBusy}>
            <legend>作答方式</legend>
            <div className="segmented answer-mode">
              <button type="button" aria-pressed={answerMode === 'audio'}
                className={answerMode === 'audio' ? 'selected' : ''} onClick={() => setAnswerMode('audio')}>
                錄音作答
              </button>
              <button type="button" aria-pressed={answerMode === 'text'}
                className={answerMode === 'text' ? 'selected' : ''} onClick={() => setAnswerMode('text')}>
                文字作答
              </button>
            </div>
          </fieldset>

          {answerMode === 'audio' ? <>
          <fieldset
            className="duration-field"
            disabled={isDrawing || mediaBusy}
          >
            <legend>
              <Clock3 size={17} />
              回答時間
            </legend>

            <div className="segmented">
              {([60, 120] as const).map(seconds => (
                <button
                  key={seconds}
                  type="button"
                  aria-pressed={duration === seconds}
                  className={
                    duration === seconds ? 'selected' : ''
                  }
                  onClick={() => setDuration(seconds)}
                >
                  {seconds} 秒
                </button>
              ))}
            </div>
          </fieldset>

          <label className="speech-toggle">
            <input type="checkbox" checked={speechEnabled} disabled={isDrawing || mediaBusy}
              onChange={event => setSpeechEnabled(event.target.checked)} />
            同步產生逐字稿（Azure Speech）
          </label>
          <p className="small muted">
            {speechEnabled ? '開始錄音後會將語音傳送至 Azure Speech 轉為逐字稿（免登入即可使用，受使用頻率限制）。' : '目前只在瀏覽器錄音，不會呼叫 AI 服務或上傳音檔。'}
          </p>
          <AudioRecorder recorder={recorder} secondsLeft={countdown.secondsLeft}
            disabled={!result || isDrawing || speech.isBusy} onStart={startRecording} />
          {speech.status === 'stopping' && <p role="status">錄音已停止，正在等待最後的辨識文字…</p>}
          {speech.error && <p role="alert">{speech.error}</p>}
          {recorder.status === 'error' && <button type="button" className="button login-button"
            onClick={() => setAnswerMode('text')}>
            改用文字作答
          </button>}
          </> : <p className="small muted">不需要麥克風權限。請在回答區輸入文字，再確認內容。</p>}

          <p className="small muted" role="status">
            本輪已完成 {answeredIds.length} 題
          </p>

          <button
            type="button"
            className="button login-button"
            disabled={
              isDrawing || mediaBusy ||
              (!result && answeredIds.length === 0)
            }
            onClick={startNewRound}
          >
            <RotateCcw size={16} />
            重新開始一輪
          </button>
        </section>

        <section
          className="panel interview-settings"
          aria-busy={isDrawing}
        >
          <h2>目前題目</h2>

          <div
            className="question-preview"
            aria-live="polite"
          >
            <h3>
              {result?.question.text ??
                '選好題型，或按骰子隨機抽一題。'}
            </h3>

            {result && (
              <p>
                題型：{result.type.name}
                {isAnswered ? ' · 本題已完成' : ''}
              </p>
            )}
          </div>

          {result && (
            <details style={{ marginBottom: 20 }}>
              <summary>查看本題評估重點</summary>
              <ul>
                {result.rubric.criteria.map(item => (
                  <li key={item.criterion_id}>
                    <strong>{item.name}</strong>
                    ：{item.description}
                  </li>
                ))}
              </ul>
            </details>
          )}

          <TranscriptEditor transcript={editor.transcript}
            disabled={!result || isDrawing || mediaBusy} feedbackStatus={editor.feedback?.status}
            onChange={value => {
              if (!result || drawing.current || mediaBusy || value === draft) return
              editor.edit(value)
              if (result) {
                setAnsweredIds(current =>
                  current.filter(
                    id => id !== result.question.question_id,
                  ),
                )
              }
            }}
            onConfirm={() => {
              if (result && !drawing.current && !mediaBusy) editor.confirm()
            }}
          />
          {speech.partial && <p className="small muted" role="status">正在辨識：{speech.partial}</p>}
          {speech.status === 'done' && editor.transcript?.status !== 'confirmed' && <p role="status">
            {speech.text ? '辨識已結束，請確認並修正逐字稿。' : '這次沒有辨識到文字；可以試聽錄音、手動輸入或重新錄音。'}
          </p>}

          <div className="transcript-actions">
            <button type="button" className="button primary"
              disabled={!editor.analysisInput || !result || isDrawing || mediaBusy || evaluation.loading || editor.feedback?.status === 'valid'}
              onClick={() => { void evaluation.analyze() }}>
              <Sparkles size={17} aria-hidden="true" />
              {evaluation.loading ? 'AI 分析中…' : editor.feedback?.status === 'valid' ? '已取得 AI 回饋' : '取得 AI 回饋'}
            </button>
          </div>
          <p className="small muted">確認逐字稿後，按「取得 AI 回饋」送出本次文字至模型分析（免登入即可使用，不會傳送錄音檔）。</p>

          <button
            type="button"
            className="button primary"
            disabled={
              !result ||
              !editor.analysisInput ||
              isDrawing || mediaBusy ||
              isAnswered
            }
            onClick={completeQuestion}
          >
            <Check size={17} />
            {isAnswered ? '本題已完成' : '標記本題已練習'}
          </button>

          <p className="small muted">
            確認回答內容後才能標記完成；後續抽題會排除本題，這不會送出 AI 分析。
          </p>
        </section>
      </div>

      <FeedbackPanel feedback={editor.feedback} question={result?.question ?? null}
        rubric={result?.rubric ?? null} transcript={editor.transcript}
        loading={evaluation.loading} error={evaluation.error}
        onRetry={editor.analysisInput && !mediaBusy && !isDrawing ? () => { void evaluation.analyze() } : undefined}
        speechMetrics={recorder.recording ? {
          attempt_id: recorder.recording.attemptId,
          duration_seconds: recorder.recording.durationSeconds,
          speech_rate_chars_per_minute: speech.speechRateCharsPerMinute,
        } : null} />

      {result && editor.analysisInput && (
        <section className="panel interview-save-panel" aria-live="polite">
          <span className="pill subtle">個人紀錄保存</span>
          <h2>儲存本次練習至我的歷程</h2>
          <p className="small muted">
            會依你登入的 Firebase 帳號隔離保存：題目快照、回合資訊、逐字稿、實際錄音時長與 AI 回饋。
            {editor.feedback?.status !== 'valid' && '（你也可以先取得 AI 回饋後再儲存。）'}
          </p>

          {matchingRecording ? (
            <div className="interview-consent-box">
              <label className="speech-toggle">
                <input
                  type="checkbox"
                  checked={saveAudioConsent}
                  disabled={isSavingHistory}
                  onChange={event => setSaveAudioConsent(event.target.checked)}
                />
                儲存錄音檔至我的歷程（私有保存，最長 30 天後自動刪除）
              </label>
              <p className="small muted">
                {saveAudioConsent
                  ? '已勾選同意：錄音檔將以私有方式保存於雲端儲存體，僅本人登入後可播放，最長保留 30 天。'
                  : '預設不保存錄音檔：僅保存文字逐字稿、錄音時長與 AI 回饋。'}
              </p>
            </div>
          ) : (
            <p className="small muted">本次為文字作答或無錄音檔，僅保存文字紀錄與回饋。</p>
          )}

          <div className="interview-save-actions">
            <button
              type="button"
              className="button primary"
              disabled={isSavingHistory || mediaBusy || isDrawing}
              onClick={() => { void handleSaveToHistory() }}
            >
              <Save size={17} aria-hidden="true" />
              {saveState.status === 'saving_text'
                ? '正在保存文字紀錄…'
                : saveState.status === 'uploading_audio'
                  ? '正在上傳錄音檔…'
                  : saveState.status === 'saved' && saveState.attemptId === currentAttemptId
                    ? '更新我的歷程'
                    : '儲存至我的歷程'}
            </button>

            {saveState.status === 'audio_failed' && matchingRecording?.attemptId === saveState.attemptId && (
              <button
                type="button"
                className="button login-button"
                disabled={isSavingHistory}
                onClick={() => { void handleRetryAudioUpload() }}
              >
                <Upload size={17} aria-hidden="true" />
                單獨重傳錄音檔
              </button>
            )}

            {saveState.status === 'error' && saveState.needAuth && !user && (
              <button
                type="button"
                className="button login-button"
                onClick={requestSignIn}
              >
                <LogIn size={17} aria-hidden="true" />
                Google 登入
              </button>
            )}

            {saveState.status === 'saved' && saveState.attemptId === currentAttemptId && (
              <Link className="button login-button" to="/history?tab=interviews">
                前往我的歷程查看
              </Link>
            )}
          </div>

          {saveState.status === 'saved' && saveState.attemptId === currentAttemptId && (
            <p role="status" className="interview-save-status is-success">
              {saveState.audioStatus === 'saved'
                ? '已保存文字紀錄、AI 回饋與私有錄音檔（最長保留 30 天）。'
                : '已保存文字紀錄與回饋（未保存錄音檔）。'}
            </p>
          )}

          {saveState.status === 'audio_failed' && (
            <p role="alert" className="interview-save-status is-warning">
              {saveState.message}
            </p>
          )}

          {saveState.status === 'error' && (
            <p role="alert" className="interview-save-status is-error">
              {saveState.message}
            </p>
          )}
        </section>
      )}

      <details className="feedback-demo">
        <summary>查看 AI 回饋呈現範例（預寫示範）</summary>
        <div className="feedback-demo-context">
          <span className="feedback-source is-demo">固定範例 · 非本次回答的分析</span>
          <h3>範例題目</h3><p>{demoQuestion.text}</p>
          <h3>範例確認稿</h3><p className="feedback-demo-answer">{demoTranscript.confirmed_text}</p>
          <p className="feedback-copy">以下為人工預寫的回饋範例，展示原句與改善建議的連結；沒有語音量測資料。</p>
        </div>
        <FeedbackPanel feedback={demoFeedback} question={demoQuestion} rubric={demoRubric}
          transcript={demoTranscript} />
      </details>
    </>
  )
}
