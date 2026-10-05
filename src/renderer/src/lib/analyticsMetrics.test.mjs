import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildAnalyticsPeriod,
  buildIncomeMix,
  incomeSource,
  spendingChange
} from './analyticsMetrics.ts'
const date = (year, month, day = 1) =>
  new Date(year, month, day, 12).getTime() / 1000

const range = (year, month, day, nextYear, nextMonth, nextDay) => ({
  start: new Date(year, month, day).getTime() / 1000,
  end: new Date(nextYear, nextMonth, nextDay).getTime() / 1000 - 1
})
const tx = (date, amount, mapped_category = 'Dining') => ({
  date,
  amount,
  mapped_category
})

test('selected month excludes other months; daily buckets reconcile with totals and refunds', () => {
  const bounds = range(2026, 0, 1, 2026, 1, 1)
  const previous = range(2025, 11, 1, 2026, 0, 1)
  const result = buildAnalyticsPeriod(
    [
      tx(date(2025, 11), -3000),
      tx(date(2026, 0), -5000),
      tx(date(2026, 0), 1000),
      tx(date(2026, 0), 2000, ''),
      tx(date(2026, 1), -9999, 'Future')
    ],
    [{ date: date(2026, 0), amount: 9000 }],
    bounds,
    previous,
    'month'
  )
  assert.equal(result.points.length, 31)
  assert.equal(result.previous.spend, 3000)
  assert.equal(result.selected.categories.Dining, 4000)
  assert.equal(result.selected.categories.Uncategorized, -2000)
  assert.equal(result.selected.categories.Future, undefined)
  assert.equal(result.selected.net, 7000)
  assert.equal(result.points.at(-1).cumulative, 7000)
  assert.equal(
    result.points.reduce((sum, point) => sum + point.spend, 0),
    result.selected.spend
  )
  assert.equal(result.points[1].hasRecords, false)
})
test('Monday-to-Sunday week spanning a year boundary includes exactly seven local dates', () => {
  const bounds = range(2025, 11, 29, 2026, 0, 5)
  const previous = range(2025, 11, 22, 2025, 11, 29)
  const result = buildAnalyticsPeriod(
    [
      tx(bounds.start - 1, -100),
      tx(bounds.start, -200),
      tx(bounds.end, -300),
      tx(bounds.end + 1, -400)
    ],
    [],
    bounds,
    previous,
    'week'
  )
  assert.equal(result.points.length, 7)
  assert.equal(result.selected.spend, 500)
  assert.equal(result.previous.spend, 100)
  assert.equal(result.points[0].spend, 200)
  assert.equal(result.points.at(-1).spend, 300)
  assert.equal(result.points.at(-1).end, bounds.end)
})
test('year uses January-to-December, reconciles monthly totals, and keeps comparison out of cash flow', () => {
  const result = buildAnalyticsPeriod(
    [
      tx(date(2025, 11), -7000),
      tx(date(2026, 0), -1200),
      tx(date(2026, 11), -1300),
      tx(date(2027, 0), -10000)
    ],
    [{ date: date(2026, 6), amount: 10000 }],
    range(2026, 0, 1, 2027, 0, 1),
    range(2025, 0, 1, 2026, 0, 1),
    'year'
  )
  assert.equal(result.points.length, 12)
  assert.equal(result.points[0].label, 'Jan')
  assert.equal(result.points.at(-1).label, 'Dec')
  assert.equal(result.selected.spend, 2500)
  assert.equal(result.selected.income, 10000)
  assert.equal(result.previous.spend, 7000)
  assert.equal(result.points.at(-1).cumulative, 7500)
})
test('calendar stepping handles DST, leap February, and exact end inclusion', () => {
  for (const [year, month, count] of [
    [2026, 2, 31],
    [2026, 10, 30],
    [2024, 1, 29]
  ]) {
    const bounds = range(year, month, 1, year, month + 1, 1)
    const result = buildAnalyticsPeriod(
      [tx(bounds.end, -123, '__proto__'), tx(bounds.end + 1, -456)],
      [],
      bounds,
      range(year, month - 1, 1, year, month, 1),
      'month'
    )
    assert.equal(result.points.length, count)
    assert.equal(result.selected.spend, 123)
    assert.equal(result.selected.categories.__proto__, 123)
    for (let i = 1; i < result.points.length; i++)
      assert.equal(result.points[i].start, result.points[i - 1].end + 1)
  }
})
test('monthly changes do not invent percentages from zero or net refunds', () => {
  assert.deepEqual(spendingChange(1500, 1000), { delta: 500, percent: 50 })
  assert.deepEqual(spendingChange(0, 1000), { delta: -1000, percent: -100 })
  assert.deepEqual(spendingChange(1000, 0), { delta: 1000, percent: null })
  assert.deepEqual(spendingChange(1000, -1000), { delta: 2000, percent: null })
})
test('Photography aliases, bartending, unknown sources, net offsets and selected range reconcile', () => {
  for (const type of [
    'Stimson Photo',
    'Stimsonphoto',
    'Stimson Photography',
    'Thumbtack',
    'Snappr',
    'Airbnb'
  ])
    assert.equal(incomeSource(type).group, 'Photography')
  assert.equal(incomeSource(' Bartending ').group, 'Bartending')
  assert.equal(incomeSource('Upwork').group, 'Other')
  const rows = [
    { date: 10, amount: 100, income_type: 'Stimson Photo' },
    { date: 10, amount: 200, income_type: 'Stimsonphoto' },
    { date: 11, amount: -50, income_type: 'Stimsonphoto' },
    { date: 11, amount: 400, income_type: 'Bartending' },
    { date: 12, amount: 800, income_type: 'Upwork' }
  ]
  const mix = buildIncomeMix(rows, 10, 11)
  assert.equal(mix.find((row) => row.source === 'Stimson Photo').cents, 250)
  assert.equal(
    mix.reduce((sum, row) => sum + row.cents, 0),
    650
  )
  assert.deepEqual(buildIncomeMix([], 10, 11), [])
})
