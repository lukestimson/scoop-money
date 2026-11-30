import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PIE_OVERFLOW_CAP,
  pieFillRadius,
  BUDGET_MARK,
  budgetMeterScale,
  comparableRange,
  countNeedsReview,
  overBudgetCategories,
  percentChange,
  periodTotals,
  rankAmounts
} from './dashboardMetrics.ts'

const at = (year, month, day, hour = 12) => new Date(year, month, day, hour).getTime() / 1000
const bounds = (year, month) => ({
  start: new Date(year, month, 1).getTime() / 1000,
  end: new Date(year, month + 1, 1).getTime() / 1000 - 1
})
const nov = bounds(2026, 10)
const oct = bounds(2026, 9)

test('totals net refunds into spend and ignore other periods', () => {
  const totals = periodTotals(
    [
      { date: at(2026, 10, 2), amount: -40000 },
      { date: at(2026, 10, 3), amount: 5000 },
      { date: at(2026, 9, 30), amount: -99999 }
    ],
    [{ date: at(2026, 10, 4), amount: 120000 }],
    nov.start,
    nov.end
  )
  assert.deepEqual(totals, { income: 120000, spend: 35000, net: 85000, incomeCount: 1, transactionCount: 2 })
})

test('comparison uses the same point in the previous period', () => {
  const now = at(2026, 10, 29, 9)
  const range = comparableRange(nov, oct, now)
  assert.equal(range.start, oct.start)
  assert.equal(range.end, oct.start + (now - nov.start))
  assert.equal(new Date(range.end * 1000).getDate(), 29)
  assert.deepEqual(comparableRange(oct, bounds(2026, 8), now), bounds(2026, 8))
  assert.equal(comparableRange(bounds(2026, 11), nov, now), null)
})

test('comparison never runs past a shorter previous period', () => {
  const mar = bounds(2026, 2)
  const feb = bounds(2026, 1)
  const range = comparableRange(mar, feb, at(2026, 2, 31))
  assert.equal(range.end, feb.end)
})

test('percent change needs a positive base', () => {
  assert.equal(percentChange(120, 100), 0.2)
  assert.equal(percentChange(80, 100), -0.2)
  assert.equal(percentChange(50, 0), null)
})

test('ranking nets labels, drops offsets, and rolls up the tail with its share', () => {
  const ranked = rankAmounts(
    [
      { label: 'Dining', cents: 4000 },
      { label: 'Dining', cents: -1000 },
      { label: 'Rent', cents: 10000 },
      { label: 'Coffee', cents: 500 },
      { label: 'Refunds', cents: -700 },
      { label: ' ', cents: 500 }
    ],
    2
  )
  assert.deepEqual(ranked.rows.map((row) => row.label), ['Rent', 'Dining'])
  assert.equal(ranked.rows[1].cents, 3000)
  assert.deepEqual(ranked.rest, { count: 2, cents: 1000, share: 1000 / 14000 })
  assert.equal(ranked.positiveTotal, 14000)
})

test('over-budget categories compare net spend with the period budget', () => {
  const rows = overBudgetCategories(
    [
      { date: at(2026, 10, 2), amount: -40000, mapped_category: 'Dining' },
      { date: at(2026, 10, 3), amount: 5000, mapped_category: 'Dining' },
      { date: at(2026, 10, 3), amount: -2000, mapped_category: 'Coffee' },
      { date: at(2026, 10, 3), amount: -9000, mapped_category: 'Shopping' },
      { date: at(2026, 9, 3), amount: -90000, mapped_category: 'Coffee' }
    ],
    new Map([
      ['Dining', 30000],
      ['Coffee', 2500],
      ['Shopping', 0]
    ]),
    nov.start,
    nov.end
  )
  assert.deepEqual(rows, [{ category: 'Dining', spent: 35000, budget: 30000, over: 5000 }])
})

test('needs review counts blank and Uncategorized in range', () => {
  const count = countNeedsReview(
    [
      { date: at(2026, 10, 2), mapped_category: '' },
      { date: at(2026, 10, 2), mapped_category: null },
      { date: at(2026, 10, 2), mapped_category: 'Uncategorized' },
      { date: at(2026, 10, 2), mapped_category: 'Rent' },
      { date: at(2026, 9, 2), mapped_category: '' }
    ],
    nov.start,
    nov.end
  )
  assert.equal(count, 3)
})

test('budget meter leaves headroom so overspending shows past the budget line', () => {
  const within = budgetMeterScale(50, 100)
  assert.equal(within.budgetPos, BUDGET_MARK * 100)
  assert.equal(within.withinPos, 50 * BUDGET_MARK)
  assert.equal(within.overPos, 0)

  const slightlyOver = budgetMeterScale(110, 100)
  assert.equal(slightlyOver.budgetPos, BUDGET_MARK * 100)
  assert.ok(slightlyOver.overPos > 0)
  assert.ok(slightlyOver.budgetPos + slightlyOver.overPos < 100)

  const wayOver = budgetMeterScale(300, 100)
  assert.ok(Math.abs(wayOver.budgetPos + wayOver.overPos - 100) < 1e-9)
  assert.ok(wayOver.budgetPos < BUDGET_MARK * 100)

  assert.deepEqual(budgetMeterScale(50, 0), { budgetPos: 0, withinPos: 0, overPos: 0 })
})

test('pie fill radius tracks spending by area and caps the overflow', () => {
  assert.equal(pieFillRadius(25, 100), 0.5)
  assert.equal(pieFillRadius(100, 100), 1)
  assert.ok(Math.abs(pieFillRadius(121, 100) - 1.1) < 1e-9)
  assert.equal(pieFillRadius(1000, 100), PIE_OVERFLOW_CAP)
  assert.equal(pieFillRadius(-5, 100), 0)
  assert.equal(pieFillRadius(50, 0), 1)
  assert.equal(pieFillRadius(0, 0), 0)
})
