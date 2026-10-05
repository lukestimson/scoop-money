import assert from 'node:assert/strict'
import test from 'node:test'
import { buildCashFlowSeries, periodElapsed, rankAmounts, summarizePeriod } from './dashboardMetrics.ts'

const at = (year, month, day, hour = 12) => new Date(year, month, day, hour).getTime() / 1000
const octStart = new Date(2026, 9, 1).getTime() / 1000
const octEnd = new Date(2026, 10, 1).getTime() / 1000 - 1

test('summary nets refunds into spend and reports pace against an even budget', () => {
  const now = at(2026, 9, 16, 0)
  const summary = summarizePeriod(
    [
      { date: at(2026, 9, 2), amount: -40000 },
      { date: at(2026, 9, 3), amount: 5000 },
      { date: at(2026, 8, 30), amount: -99999 }
    ],
    [{ date: at(2026, 9, 4), amount: 120000 }],
    100000,
    octStart,
    octEnd,
    now
  )
  assert.equal(summary.spend, 35000)
  assert.equal(summary.income, 120000)
  assert.equal(summary.net, 85000)
  assert.equal(summary.remaining, 65000)
  assert.equal(summary.transactionCount, 2)
  assert.ok(summary.elapsed > 0.48 && summary.elapsed < 0.49)
  assert.equal(summary.status, 'under-pace')
})

test('summary status covers no budget, over budget, future and finished periods', () => {
  const tx = [{ date: at(2026, 9, 2), amount: -50000 }]
  assert.equal(summarizePeriod(tx, [], 0, octStart, octEnd, at(2026, 9, 10)).status, 'no-budget')
  assert.equal(summarizePeriod(tx, [], 40000, octStart, octEnd, at(2026, 9, 10)).status, 'over-budget')
  assert.equal(summarizePeriod(tx, [], 40000, octStart, octEnd, at(2026, 8, 10)).status, 'not-started')
  assert.equal(summarizePeriod(tx, [], 40000, octStart, octEnd, at(2026, 11, 1)).status, 'finished-over')
  assert.equal(summarizePeriod(tx, [], 90000, octStart, octEnd, at(2026, 11, 1)).status, 'finished-under')
})

test('elapsed is clamped to the period', () => {
  assert.equal(periodElapsed(octStart, octEnd, octStart - 10), 0)
  assert.equal(periodElapsed(octStart, octEnd, octEnd + 10), 1)
})

test('daily cash flow covers every day, reconciles totals and stops running lines after now', () => {
  const now = at(2026, 9, 10)
  const points = buildCashFlowSeries(
    [
      { date: at(2026, 9, 1), amount: -1000 },
      { date: at(2026, 9, 5), amount: -2500 },
      { date: at(2026, 9, 5), amount: 500 }
    ],
    [{ date: at(2026, 9, 3), amount: 9000 }],
    octStart,
    octEnd,
    'month',
    31000,
    now
  )
  assert.equal(points.length, 31)
  assert.equal(points[0].label, '1')
  assert.equal(points[4].spend, 2000)
  assert.equal(points[9].cumulativeSpend, 3000)
  assert.equal(points[9].cumulativeIncome, 9000)
  assert.equal(points[10].cumulativeSpend, null)
  assert.equal(points[30].pace, null)
  assert.ok(points[9].pace > 9000 && points[9].pace < 10000)
  assert.equal(points.reduce((sum, p) => sum + p.spend, 0), 3000)
})

test('year cash flow uses monthly buckets', () => {
  const points = buildCashFlowSeries([], [], at(2026, 0, 1, 0), at(2027, 0, 1, 0) - 1, 'year', 0, at(2026, 5, 1))
  const budgeted = buildCashFlowSeries([], [], at(2026, 0, 1, 0), at(2027, 0, 1, 0) - 1, 'year', 1200, at(2027, 1, 1))
  assert.equal(budgeted[11].pace, 1200)
  assert.equal(points.length, 12)
  assert.equal(points[0].label, 'Jan')
  assert.equal(points[11].pace, null)
})

test('ranking nets labels, drops offsets, and rolls up the tail', () => {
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
  assert.deepEqual(ranked.rest, { count: 2, cents: 1000 })
  assert.equal(ranked.positiveTotal, 14000)
})
