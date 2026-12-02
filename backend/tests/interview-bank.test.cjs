const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, readFileSync, writeFileSync, unlinkSync, rmdirSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const {
  DEFAULT_INTERVIEW_BANK_PATH,
  InterviewBankError,
  getPublishedInterviewCatalog,
  loadInterviewBank,
  validateInterviewBank,
} = require('../dist/features/interview/interview-bank.js')

// Synthetic fixtures only: these are not reviewed or published project data.
function fixture(status = 'draft') {
  return {
    release: {
      schema_version: 1,
      bank_version: '1.0.0',
      status,
      question_versions: { 'question-001': '1' },
      rubric_versions: { 'R-PROFILE': '1.0.0' },
      reviewed_by: status === 'published' ? 'Synthetic fixture reviewer' : null,
      reviewed_at: status === 'published' ? '2026-11-30T00:00:00.000Z' : null,
    },
    sources: [{
      source_id: 'fixture-source',
      title: 'Synthetic fixture, not a real source',
      url: null,
      verification: 'synthetic_fixture',
      scope: 'Unit tests only',
      checked_on: '2026-11-30',
      reuse_permission: 'not_applicable',
      question_ids: ['question-001'],
    }],
    types: [{
      type_id: 'personal',
      name: '個人背景',
      description: '測試用題型',
      rubric_id: 'R-PROFILE',
      rubric_version: '1.0.0',
    }],
    rubrics: [{
      rubric_id: 'R-PROFILE',
      rubric_version: '1.0.0',
      type_ids: ['personal'],
      star_applicable: false,
      criteria: ['relevance', 'specificity', 'clarity'].map(id => ({
        criterion_id: id,
        name: id,
        description: '測試用面向定義',
        levels: { '0': '未呈現', '1': '待補強', '2': '基本完整', '3': '表達充分' },
      })),
    }],
    questions: [{
      question_id: 'question-001',
      question_version: '1',
      type_id: 'personal',
      text: '請介紹你的學習背景。',
      rubric_id: 'R-PROFILE',
      rubric_version: '1.0.0',
      evaluation_focus: [{ id: 'background', description: '測試用觀察重點' }],
    }],
  }
}

function hasCode(code) {
  return error => error instanceof InterviewBankError && error.code === code
}

test('accepts a draft for validation but blocks formal catalog access', () => {
  const bank = validateInterviewBank(fixture())
  assert.equal(bank.questions.length, 1)
  assert.equal(bank.release.status, 'draft')
  assert.throws(() => getPublishedInterviewCatalog(bank), hasCode('INTERVIEW_BANK_NOT_PUBLISHED'))
})

test('published catalog preserves criterion order and omits internal metadata', () => {
  const catalog = getPublishedInterviewCatalog(validateInterviewBank(fixture('published')))
  assert.deepEqual(Object.keys(catalog).sort(), ['questions', 'rubrics', 'types'])
  assert.deepEqual(catalog.rubrics[0].criteria.map(item => item.criterion_id), ['relevance', 'specificity', 'clarity'])
  assert.equal(catalog.questions[0].evaluation_focus[0].id, 'background')
  assert.equal(catalog.sources, undefined)
})

test('validated results cannot be changed through input or output mutations', () => {
  const input = fixture()
  const bank = validateInterviewBank(input)
  input.questions[0].text = 'mutated input'
  input.rubrics[0].criteria[0].levels['0'] = 'mutated levels'
  assert.equal(bank.questions[0].text, '請介紹你的學習背景。')
  assert.equal(bank.rubrics[0].criteria[0].levels['0'], '未呈現')
  assert.ok(Object.isFrozen(bank))
  assert.ok(Object.isFrozen(bank.questions[0]))
  assert.ok(Object.isFrozen(bank.rubrics[0].criteria[0].levels))
  assert.throws(() => bank.questions.push(bank.questions[0]), TypeError)
})

const invalidCases = [
  ['missing field', bank => { delete bank.questions[0].text }],
  ['empty question', bank => { bank.questions[0].text = '  ' }],
  ['wrong field type', bank => { bank.rubrics[0].star_applicable = 'false' }],
  ['unexpected field', bank => { bank.questions[0].content = 'legacy field' }],
  ['unsupported schema version', bank => { bank.release.schema_version = 2 }],
  ['unknown type ID', bank => { bank.questions[0].type_id = 'invented' }],
  ['empty question list', bank => { bank.questions = [] }],
  ['empty criterion list', bank => { bank.rubrics[0].criteria = [] }],
  ['missing level definition', bank => { delete bank.rubrics[0].criteria[0].levels['3'] }],
  ['unexpected level definition', bank => { bank.rubrics[0].criteria[0].levels['4'] = 'invalid' }],
  ['duplicate question ID', bank => { bank.questions.push(structuredClone(bank.questions[0])) }],
  ['duplicate type ID', bank => { bank.types.push(structuredClone(bank.types[0])) }],
  ['duplicate rubric ID', bank => { bank.rubrics.push(structuredClone(bank.rubrics[0])) }],
  ['duplicate source ID', bank => { bank.sources.push(structuredClone(bank.sources[0])) }],
  ['duplicate criterion ID', bank => { bank.rubrics[0].criteria.push(structuredClone(bank.rubrics[0].criteria[0])) }],
  ['duplicate rubric type reference', bank => { bank.rubrics[0].type_ids.push('personal') }],
  ['duplicate focus ID', bank => { bank.questions[0].evaluation_focus.push(structuredClone(bank.questions[0].evaluation_focus[0])) }],
  ['undefined rubric type', bank => { bank.rubrics[0].type_ids = ['technical'] }],
  ['missing rubric reference', bank => { bank.types[0].rubric_id = 'R-MISSING' }],
  ['type rubric version mismatch', bank => { bank.types[0].rubric_version = '2' }],
  ['question rubric mismatch', bank => { bank.questions[0].rubric_id = 'R-MISSING' }],
  ['question rubric version mismatch', bank => { bank.questions[0].rubric_version = '2' }],
  ['missing release question', bank => { delete bank.release.question_versions['question-001'] }],
  ['mismatched release question version', bank => { bank.release.question_versions['question-001'] = '2' }],
  ['unknown release question', bank => { bank.release.question_versions.ghost = '1' }],
  ['mismatched release rubric version', bank => { bank.release.rubric_versions['R-PROFILE'] = '2' }],
  ['unknown release rubric', bank => { bank.release.rubric_versions.ghost = '1' }],
  ['invalid STAR applicability', bank => { bank.rubrics[0].star_applicable = true }],
  ['unknown source question', bank => { bank.sources[0].question_ids = ['ghost'] }],
  ['duplicate source question', bank => { bank.sources[0].question_ids.push('question-001') }],
  ['invalid source URL', bank => { bank.sources[0].url = 'javascript:alert(1)' }],
  ['review without timestamp', bank => { bank.release.reviewed_by = 'Fixture reviewer' }],
  ['invalid review timestamp', bank => { bank.release.reviewed_by = 'Fixture reviewer'; bank.release.reviewed_at = 'not a date' }],
]

for (const [name, mutate] of invalidCases) {
  test(`rejects ${name}`, () => {
    const bank = fixture()
    mutate(bank)
    assert.throws(() => validateInterviewBank(bank), error => {
      assert.ok(hasCode('INTERVIEW_BANK_INVALID')(error))
      assert.ok(error.path.startsWith('$'))
      return true
    })
  })
}

test('known type IDs must also be declared in this bank', () => {
  const bank = fixture()
  bank.questions[0].type_id = 'technical'
  assert.throws(() => validateInterviewBank(bank), hasCode('INTERVIEW_BANK_INVALID'))
})

test('STAR is accepted for behavior and rejected when disabled for behavior', () => {
  const bank = fixture()
  bank.types[0].type_id = 'behavior'
  bank.rubrics[0].type_ids = ['behavior']
  bank.rubrics[0].star_applicable = true
  bank.questions[0].type_id = 'behavior'
  assert.equal(validateInterviewBank(bank).rubrics[0].star_applicable, true)
  bank.rubrics[0].star_applicable = false
  assert.throws(() => validateInterviewBank(bank), hasCode('INTERVIEW_BANK_INVALID'))
})

test('published data requires review metadata and a source/original-work declaration', () => {
  const noReview = fixture('published')
  noReview.release.reviewed_by = null
  noReview.release.reviewed_at = null
  assert.throws(() => validateInterviewBank(noReview), hasCode('INTERVIEW_BANK_INVALID'))
  const noSources = fixture('published')
  noSources.sources = []
  assert.throws(() => validateInterviewBank(noSources), hasCode('INTERVIEW_BANK_INVALID'))
})

test('publication access validates input even if it was cast to InterviewBank', () => {
  const bank = fixture('published')
  bank.release.question_versions['question-001'] = 'wrong'
  assert.throws(() => getPublishedInterviewCatalog(bank), hasCode('INTERVIEW_BANK_INVALID'))
})

test('legacy question arrays are rejected without inventing rubric definitions', () => {
  const legacy = [{ id: 'question-001', version: '1', type_id: 'personal', content: '題目', criteria: [] }]
  assert.throws(() => validateInterviewBank(legacy), error => {
    assert.ok(hasCode('INTERVIEW_BANK_INVALID')(error))
    assert.match(error.message, /evaluation_focus/)
    return true
  })
})

test('file loader handles UTF-8 BOM, invalid JSON, schema errors and filesystem errors', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'careerpilot-bank-'))
  const valid = join(folder, 'valid.json')
  const malformed = join(folder, 'malformed.json')
  const invalid = join(folder, 'invalid.json')
  writeFileSync(valid, `\uFEFF${JSON.stringify(fixture())}`, 'utf8')
  writeFileSync(malformed, '{ "questions": [ }', 'utf8')
  writeFileSync(invalid, JSON.stringify([]), 'utf8')
  t.after(() => {
    for (const file of [valid, malformed, invalid]) unlinkSync(file)
    rmdirSync(folder)
  })
  assert.equal((await loadInterviewBank(valid)).release.bank_version, '1.0.0')
  await assert.rejects(loadInterviewBank(malformed), hasCode('INTERVIEW_BANK_INVALID_JSON'))
  await assert.rejects(loadInterviewBank(invalid), hasCode('INTERVIEW_BANK_INVALID'))
  await assert.rejects(loadInterviewBank(join(folder, 'missing.json')), hasCode('INTERVIEW_BANK_FILE_NOT_FOUND'))
  await assert.rejects(loadInterviewBank(folder), hasCode('INTERVIEW_BANK_READ_FAILED'))
})

test('compiled default path points to packaged data independently of process.cwd()', () => {
  assert.equal(DEFAULT_INTERVIEW_BANK_PATH, resolve(__dirname, '../dist/data/interview-bank.json'))
})

test('actual packaged bank matches source data and preserves all 120 legacy questions', async () => {
  const bank = await loadInterviewBank()
  const source = JSON.parse(readFileSync(resolve(__dirname, '../src/data/interview-bank.json'), 'utf8'))
  const legacy = JSON.parse(readFileSync(resolve(__dirname, '../src/data/interview-questions.json'), 'utf8'))
  assert.deepEqual(bank, source, 'packaged JSON must match the source JSON')
  assert.equal(bank.questions.length, 120)
  assert.equal(bank.types.length, 6)
  assert.equal(bank.rubrics.length, 4)
  assert.equal(bank.sources.length, 9)
  assert.deepEqual(bank.questions.map(question => question.question_id), legacy.map(question => question.id))
  const expectedRubrics = {
    personal: 'R-PROFILE', motivation: 'R-PROFILE', behavior: 'R-STAR',
    situational: 'R-SITUATION', technical: 'R-TECH', career_planning: 'R-PROFILE',
  }
  bank.questions.forEach((question, index) => {
    assert.equal(question.text, legacy[index].content)
    assert.equal(question.question_version, legacy[index].version)
    assert.equal(question.type_id, legacy[index].type_id)
    assert.deepEqual(question.evaluation_focus, legacy[index].criteria)
    assert.equal(question.rubric_id, expectedRubrics[question.type_id])
  })
  const expectedCriteria = {
    'R-PROFILE': ['relevance', 'specificity', 'clarity'],
    'R-STAR': ['situation', 'task', 'action', 'result'],
    'R-SITUATION': ['analysis', 'action', 'validation'],
    'R-TECH': ['understanding', 'method', 'validation'],
  }
  bank.rubrics.forEach(rubric => {
    assert.deepEqual(rubric.criteria.map(criterion => criterion.criterion_id), expectedCriteria[rubric.rubric_id])
  })
})

test('actual bank catalog access follows its release status', async () => {
  const bank = await loadInterviewBank()
  if (bank.release.status === 'published') {
    assert.equal(typeof bank.release.reviewed_by, 'string')
    assert.ok(bank.release.reviewed_by.trim().length > 0)
    assert.equal(typeof bank.release.reviewed_at, 'string')
    assert.ok(Number.isFinite(Date.parse(bank.release.reviewed_at)))
    assert.deepEqual(getPublishedInterviewCatalog(bank), {
      types: bank.types,
      questions: bank.questions,
      rubrics: bank.rubrics,
    })
  } else {
    assert.equal(bank.release.status, 'draft')
    assert.throws(() => getPublishedInterviewCatalog(bank), hasCode('INTERVIEW_BANK_NOT_PUBLISHED'))
  }
})

test('actual bank preserves question-level source attribution', async () => {
  const bank = await loadInterviewBank()
  const legacySource = bank.sources.find(source => source.source_id === 'LOCAL-QUESTION-DRAFT')
  assert.equal(legacySource.verification, 'not_verified')
  assert.deepEqual(legacySource.question_ids, bank.questions.map(question => question.question_id))
  assert.match(legacySource.scope, /沒有逐題來源證據/)
  for (const source of bank.sources.filter(source => /^S\d+$/.test(source.source_id))) {
    assert.equal(source.question_ids, undefined)
    assert.match(source.scope, /本次未重新查核/)
  }
})

test('each of the six actual question types can supply the existing prompt contract', async () => {
  const { buildInterviewPrompt } = require('../dist/features/interview/interview-prompt.js')
  const bank = await loadInterviewBank()
  for (const type of bank.types) {
    const question = bank.questions.find(question => question.type_id === type.type_id)
    const rubric = bank.rubrics.find(rubric => rubric.rubric_id === question.rubric_id)
    const result = buildInterviewPrompt({
      question,
      rubric,
      transcript: { status: 'confirmed', confirmed_text: '這是載入流程的測試回答。' },
    })
    const payload = JSON.parse(result.user)
    assert.equal(result.promptVersion, '1.0.0')
    assert.equal(payload.question.question_id, question.question_id)
    assert.equal(payload.rubric.rubric_id, type.rubric_id)
    assert.equal(payload.rubric.star_applicable, type.type_id === 'behavior')
    assert.deepEqual(payload.rubric.criteria.map(criterion => criterion.criterion_id), rubric.criteria.map(criterion => criterion.criterion_id))
  }
})
