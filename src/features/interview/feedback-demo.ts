import type {
  InterviewFeedback, InterviewQuestion, InterviewRubric, InterviewTranscript,
} from '../../../backend/src/features/interview/interview-types'

/** 固定預寫範例，與使用者回答隔離；不是模型實測或語音量測。 */
export const demoQuestion: InterviewQuestion = {
  question_id: 'question-031', question_version: '1', type_id: 'behavior',
  text: '請分享一次團隊遇到瓶頸時，你如何協助推進任務。',
  rubric_id: 'R-STAR', rubric_version: '1.0.0',
}

export const demoRubric: InterviewRubric = {
  rubric_id: 'R-STAR', rubric_version: '1.0.0', type_ids: ['behavior'], star_applicable: true,
  criteria: [
    {
      criterion_id: 'situation', name: '情境',
      description: '檢視是否交代實際經驗的背景、問題或困難，讓讀者理解事件脈絡。',
      levels: {
        0: '未交代可辨識的事件背景或問題。',
        1: '提及事件或場景，但背景與困難仍模糊。',
        2: '交代事件背景與主要問題，足以理解後續行動發生的情境。',
        3: '具體說明背景、主要困難及與事件相關的限制或重要性，事件脈絡清楚。',
      },
    },
    {
      criterion_id: 'task', name: '任務',
      description: '檢視是否說明使用者本人的責任、目標及工作範圍，不把團隊任務自動視為本人貢獻。',
      levels: {
        0: '未交代本人責任或目標。',
        1: '只提到團隊目標或泛稱參與，無法辨識本人負責的部分。',
        2: '清楚說明本人負責的工作及主要目標。',
        3: '具體說明本人的責任、工作範圍與目標，並交代相關限制或如何判斷任務完成。',
      },
    },
    {
      criterion_id: 'action', name: '行動',
      description: '檢視使用者本人實際採取的步驟、溝通或選擇及其理由。',
      levels: {
        0: '未呈現本人採取的行動。',
        1: '只有籠統做法或團隊行動，無法辨識本人具體如何處理。',
        2: '具體說明本人採取的主要步驟或溝通做法，與任務有關聯。',
        3: '清楚說明本人行動的步驟與理由，呈現選擇、調整或協作方式，並能區分本人與團隊的貢獻。',
      },
    },
    {
      criterion_id: 'result', name: '結果',
      description: '檢視是否交代實際結果、具體產出或有依據的反思，不要求成功結局、數字或虛構成果。',
      levels: {
        0: '未交代事件結果、產出或反思。',
        1: '只有「很成功」或「學到很多」等概括結論，缺少具體說明。',
        2: '說明實際結果、產出、未達成之處或具體反思，可以理解事件帶來的影響。',
        3: '具體說明結果或反思與本人行動的關聯，並指出學習、限制或後續改善；不要求量化成果或一定成功。',
      },
    },
  ],
}

const answer = '在課堂專題中，我們的訪談資料格式不一致，整理進度卡住了。我負責整合訪談資料，目標是讓團隊能開始分析。我先和組員確認欄位定義，再整理成共用表格，因為想先解決資料無法比較的問題。最後很順利，也學到很多。'

export const demoTranscript: InterviewTranscript = {
  transcript_id: 'demo-transcript', attempt_id: 'demo-attempt', transcript_version: '1',
  source: 'manual', raw_text: null, draft_text: answer, confirmed_text: answer,
  status: 'confirmed', confirmed_at: '2026-12-02T00:00:00Z',
}

export const demoFeedback: InterviewFeedback = {
  feedback_id: 'demo-feedback', attempt_id: 'demo-attempt', transcript_version: '1',
  question_id: demoQuestion.question_id, question_version: demoQuestion.question_version,
  rubric_id: demoRubric.rubric_id, rubric_version: demoRubric.rubric_version,
  status: 'valid', source: 'prewritten_demo', model_version: null, prompt_version: null,
  created_at: '2026-12-02T00:00:00Z',
  items: [
    {
      criterion_id: 'situation', applicable: true, level: 2,
      evidence_quote: '我們的訪談資料格式不一致，整理進度卡住了。',
      reason: '交代資料格式不一致造成的瓶頸，能理解團隊遇到的問題；尚未說明當時的限制。',
      next_action: '在開頭補充這次資料整理面臨的實際限制，例如時間或資料來源；只使用真實經驗中的資訊。',
    },
    {
      criterion_id: 'task', applicable: true, level: 2,
      evidence_quote: '我負責整合訪談資料，目標是讓團隊能開始分析。',
      reason: '清楚區分本人負責的工作，並說明資料整合的目標。',
      next_action: '接著說明你負責整合的範圍，以及當時如何確認資料已可供分析。',
    },
    {
      criterion_id: 'action', applicable: true, level: 3,
      evidence_quote: '我先和組員確認欄位定義，再整理成共用表格，因為想先解決資料無法比較的問題。',
      reason: '具體說明本人的協作步驟與選擇理由，能連結行動和團隊瓶頸。',
      next_action: '保留「步驟＋理由」的說法，練習用相同方式介紹另一個真實的協作經驗。',
    },
    {
      criterion_id: 'result', applicable: true, level: 1,
      evidence_quote: '最後很順利，也學到很多。',
      reason: '結果仍是概括結論，尚未說明共用表格如何推進分析，或具體學到了什麼。',
      next_action: '將「很順利」換成實際後續情況：團隊如何使用共用表格？若未如預期，說明遇到的限制與下一次會調整的做法，不必補造數字。',
    },
  ],
}
