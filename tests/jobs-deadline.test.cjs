const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')

function loadDeadlineModule() {
  const filePath = path.resolve(
    __dirname,
    '../src/features/jobs/utils/deadline.ts',
  )
  const source = fs.readFileSync(filePath, 'utf8')
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.CommonJS,
    },
  })
  const mod = { exports: {} }
  vm.runInNewContext(
    outputText,
    { module: mod, exports: mod.exports },
    { filename: filePath },
  )
  return mod.exports
}

const {
  normalizeDate,
  getPostingStatus,
  filterActivePostings,
  isStale,
} = loadDeadlineModule()

test('normalizeDate parses Western date formats and trims whitespace', () => {
  assert.equal(normalizeDate('2026-12-01'), '2026-12-01')
  assert.equal(normalizeDate('2026/12/1'), '2026-12-01')
  assert.equal(normalizeDate('2026.12.01'), '2026-12-01')
  assert.equal(normalizeDate('  2026年1月5日  '), '2026-01-05')
  assert.equal(normalizeDate('2026 / 07 / 09'), '2026-07-09')
})

test('normalizeDate parses ROC (Minguo) year formats', () => {
  assert.equal(normalizeDate('115/12/01'), '2026-12-01')
  assert.equal(normalizeDate('115.12.1'), '2026-12-01')
  assert.equal(normalizeDate('115年12月1日'), '2026-12-01')
  assert.equal(normalizeDate('113.07.01'), '2024-07-01')
  assert.equal(normalizeDate('99/01/05'), '2010-01-05')
})

test('normalizeDate handles leap years and rejects invalid calendar dates', () => {
  // Valid leap dates (Gregorian & ROC)
  assert.equal(normalizeDate('2024-02-29'), '2024-02-29')
  assert.equal(normalizeDate('113/02/29'), '2024-02-29')
  assert.equal(normalizeDate('2000-02-29'), '2000-02-29')

  // Non-leap years & impossible calendar dates
  assert.equal(normalizeDate('2026-02-29'), null)
  assert.equal(normalizeDate('115/02/29'), null)
  assert.equal(normalizeDate('1900-02-29'), null)
  assert.equal(normalizeDate('2026-02-30'), null)
  assert.equal(normalizeDate('2026-04-31'), null)
  assert.equal(normalizeDate('2026-13-01'), null)
  assert.equal(normalizeDate('2026-00-10'), null)
  assert.equal(normalizeDate('2026-01-00'), null)
})

test('normalizeDate returns null for unrecognized strings', () => {
  assert.equal(normalizeDate(''), null)
  assert.equal(normalizeDate('額滿為止'), null)
  assert.equal(normalizeDate('2026/12'), null)
  assert.equal(normalizeDate('2026-12-01 18:00'), null)
})

test('getPostingStatus handles rolling, unknown, null, and unparseable deadlines', () => {
  const now = new Date('2026-12-02T12:00:00+08:00')
  assert.equal(
    getPostingStatus({ deadlineKind: 'rolling', applyDeadline: null }, now),
    'rolling',
  )
  assert.equal(
    getPostingStatus({ deadlineKind: 'rolling', applyDeadline: '2020-01-01' }, now),
    'rolling',
  )
  assert.equal(
    getPostingStatus({ deadlineKind: 'unknown', applyDeadline: null }, now),
    'unknown',
  )
  assert.equal(
    getPostingStatus({ deadlineKind: 'fixed', applyDeadline: null }, now),
    'unknown',
  )
  assert.equal(
    getPostingStatus({ deadlineKind: 'fixed', applyDeadline: '2026-02-30' }, now),
    'unknown',
  )
  assert.equal(
    getPostingStatus({ deadlineKind: 'fixed', applyDeadline: 'TBD' }, now),
    'unknown',
  )
})

test('getPostingStatus respects Taipei (UTC+8) end-of-day boundary regardless of UTC date', () => {
  const posting = { deadlineKind: 'fixed', applyDeadline: '2026-12-05' }

  // 2026-12-05 23:59:59+08:00 === 2026-12-05 15:59:59Z -> still valid (last second)
  assert.equal(
    getPostingStatus(posting, new Date('2026-12-05T15:59:59Z')),
    'closing_soon',
  )

  // 2026-12-06 00:00:00+08:00 === 2026-12-05 16:00:00Z -> expired even though UTC is still Dec 5
  assert.equal(
    getPostingStatus(posting, new Date('2026-12-05T16:00:00Z')),
    'expired',
  )

  // Also works when applyDeadline uses ROC date format
  assert.equal(
    getPostingStatus(
      { deadlineKind: 'fixed', applyDeadline: '115/12/05' },
      new Date('2026-12-05T16:00:00Z'),
    ),
    'expired',
  )
})

test('getPostingStatus respects default and custom soonDays boundaries', () => {
  const posting = { deadlineKind: 'fixed', applyDeadline: '2026-12-10' }

  // Exactly 7 days before 2026-12-10T23:59:59+08:00 -> closing_soon (<= soonDays)
  assert.equal(
    getPostingStatus(posting, new Date('2026-12-03T23:59:59+08:00')),
    'closing_soon',
  )

  // 1 ms earlier (> 7 days left) -> open
  assert.equal(
    getPostingStatus(posting, new Date('2026-12-03T23:59:58.999+08:00')),
    'open',
  )

  // Custom soonDays = 3
  assert.equal(
    getPostingStatus(posting, new Date('2026-12-06T23:59:59+08:00'), 3),
    'open',
  )
  assert.equal(
    getPostingStatus(posting, new Date('2026-12-07T23:59:59+08:00'), 3),
    'closing_soon',
  )
})

test('filterActivePostings removes expired postings and preserves open, closing_soon, rolling, and unknown', () => {
  const now = new Date('2026-12-05T16:00:00Z') // 2026-12-06 00:00:00+08:00
  const postings = [
    { id: 'expired', deadlineKind: 'fixed', applyDeadline: '2026-12-05' },
    { id: 'closing-soon', deadlineKind: 'fixed', applyDeadline: '2026-12-10' },
    { id: 'open', deadlineKind: 'fixed', applyDeadline: '2026-12-30' },
    { id: 'rolling', deadlineKind: 'rolling', applyDeadline: null },
    { id: 'unknown', deadlineKind: 'unknown', applyDeadline: null },
  ]

  const active = filterActivePostings(postings, now)
  assert.deepEqual(
    active.map((p) => p.id),
    ['closing-soon', 'open', 'rolling', 'unknown'],
  )
})

test('isStale checks maxAgeDays boundary and treats invalid timestamps as stale', () => {
  const now = new Date('2026-12-05T12:00:00+08:00')

  // Default maxAgeDays = 3: exactly 3 days -> not stale
  assert.equal(isStale('2026-12-02T12:00:00+08:00', now), false)

  // 1 ms older than 3 days -> stale
  assert.equal(isStale('2026-12-02T11:59:59.999+08:00', now), true)

  // Custom maxAgeDays = 1
  assert.equal(isStale('2026-12-04T12:00:00+08:00', now, 1), false)
  assert.equal(isStale('2026-12-04T11:59:59+08:00', now, 1), true)

  // Invalid / empty timestamps -> stale
  assert.equal(isStale('', now), true)
  assert.equal(isStale('not-a-timestamp', now), true)
})
