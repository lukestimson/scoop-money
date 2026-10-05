import { addDays, addMonths, format, startOfDay, startOfMonth } from 'date-fns'
import type { DisplayPeriod } from './dates'

type Dated = { date: number }
type DatedAmount = Dated & { amount: number }

export type PaceStatus =
  | 'no-budget'
  | 'not-started'
  | 'over-budget'
  | 'over-pace'
  | 'on-pace'
  | 'under-pace'
  | 'finished-over'
  | 'finished-under'

export interface PeriodSummary {
  income: number
  spend: number
  net: number
  budget: number
  remaining: number
  /** Share of the period that has elapsed at `now`, 0..1. */
  elapsed: number
  /** Budget a perfectly even spender would have used by `now`. */
  paceBudget: number
  /** Spend minus pace budget. Positive means spending faster than budget pace. */
  paceDelta: number
  status: PaceStatus
  incomeCount: number
  transactionCount: number
}

/** Same convention as `netSpendCents` in ./spending (kept import-free so node tests can load this file). */
const netSpend = (rows: Array<{ amount: number }>): number => rows.reduce((sum, row) => sum - row.amount, 0)

const inRange = (row: Dated, start: number, end: number): boolean => row.date >= start && row.date <= end

export function periodElapsed(start: number, end: number, now: number): number {
  if (now < start) return 0
  if (now >= end) return 1
  return (now - start) / (end - start + 1)
}

/** Within this share of the budget, pace is reported as "on pace" rather than over/under. */
const ON_PACE_TOLERANCE = 0.02

export function summarizePeriod(
  transactions: DatedAmount[],
  income: DatedAmount[],
  budget: number,
  start: number,
  end: number,
  now: number
): PeriodSummary {
  const periodTx = transactions.filter((tx) => inRange(tx, start, end))
  const periodIncome = income.filter((entry) => inRange(entry, start, end))
  const incomeTotal = periodIncome.reduce((sum, entry) => sum + entry.amount, 0)
  const spend = netSpend(periodTx)
  const elapsed = periodElapsed(start, end, now)
  const paceBudget = Math.round(budget * elapsed)
  const paceDelta = spend - paceBudget

  let status: PaceStatus
  if (budget <= 0) status = 'no-budget'
  else if (elapsed === 0) status = 'not-started'
  else if (elapsed === 1) status = spend > budget ? 'finished-over' : 'finished-under'
  else if (spend > budget) status = 'over-budget'
  else if (Math.abs(paceDelta) <= budget * ON_PACE_TOLERANCE) status = 'on-pace'
  else status = paceDelta > 0 ? 'over-pace' : 'under-pace'

  return {
    income: incomeTotal,
    spend,
    net: incomeTotal - spend,
    budget,
    remaining: budget - spend,
    elapsed,
    paceBudget,
    paceDelta,
    status,
    incomeCount: periodIncome.length,
    transactionCount: periodTx.length
  }
}

export type CashFlowGranularity = 'day' | 'month'

export function cashFlowGranularity(period: DisplayPeriod): CashFlowGranularity {
  return period === 'year' ? 'month' : 'day'
}

export interface CashFlowPoint {
  key: string
  /** Short axis label. */
  label: string
  /** Long label for tooltips. */
  title: string
  start: number
  end: number
  income: number
  spend: number
  /** Running totals; null for buckets that start after `now` so lines stop at today. */
  cumulativeIncome: number | null
  cumulativeSpend: number | null
  /** Even-spend budget line up to `now`, so the axis stays scaled to real activity. */
  pace: number | null
}

export function buildCashFlowSeries(
  transactions: DatedAmount[],
  income: DatedAmount[],
  start: number,
  end: number,
  period: DisplayPeriod,
  budget: number,
  now: number
): CashFlowPoint[] {
  const granularity = cashFlowGranularity(period)
  const points: CashFlowPoint[] = []
  let cursor = granularity === 'day' ? startOfDay(new Date(start * 1000)) : startOfMonth(new Date(start * 1000))
  let runningIncome = 0
  let runningSpend = 0

  while (Math.floor(cursor.getTime() / 1000) <= end) {
    const next = granularity === 'day' ? addDays(cursor, 1) : addMonths(cursor, 1)
    const bucketStart = Math.max(start, Math.floor(cursor.getTime() / 1000))
    const bucketEnd = Math.min(end, Math.floor(next.getTime() / 1000) - 1)
    const bucketIncome = income.filter((row) => inRange(row, bucketStart, bucketEnd)).reduce((sum, row) => sum + row.amount, 0)
    const bucketSpend = netSpend(transactions.filter((row) => inRange(row, bucketStart, bucketEnd)))
    const isFuture = bucketStart > now
    runningIncome += bucketIncome
    runningSpend += bucketSpend

    points.push({
      key: format(cursor, 'yyyy-MM-dd'),
      label: granularity === 'month' ? format(cursor, 'MMM') : period === 'week' ? format(cursor, 'EEE') : format(cursor, 'd'),
      title: granularity === 'month' ? format(cursor, 'MMMM yyyy') : format(cursor, 'EEE, MMM d'),
      start: bucketStart,
      end: bucketEnd,
      income: bucketIncome,
      spend: bucketSpend,
      cumulativeIncome: isFuture ? null : runningIncome,
      cumulativeSpend: isFuture ? null : runningSpend,
      pace: budget > 0 && !isFuture ? Math.round(budget * periodElapsed(start, end, Math.min(bucketEnd, now))) : null
    })
    cursor = next
  }

  return points
}

export interface RankedRow {
  label: string
  cents: number
  /** Share of the positive total, 0..1. Zero for net offsets. */
  share: number
}

export interface RankedList {
  rows: RankedRow[]
  /** Positive amounts beyond the visible rows, rolled into one figure. */
  rest: { count: number; cents: number } | null
  positiveTotal: number
}

/** Ranks labelled amounts after netting each label, keeping `limit` rows and rolling the rest up. */
export function rankAmounts(rows: Iterable<{ label: string; cents: number }>, limit: number): RankedList {
  const totals = new Map<string, number>()
  for (const row of rows) {
    const label = row.label.trim() || 'Uncategorized'
    totals.set(label, (totals.get(label) ?? 0) + row.cents)
  }
  const positive = [...totals.entries()]
    .filter(([, cents]) => cents > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const positiveTotal = positive.reduce((sum, [, cents]) => sum + cents, 0)
  const toRow = ([label, cents]: [string, number]): RankedRow => ({
    label,
    cents,
    share: positiveTotal > 0 ? cents / positiveTotal : 0
  })
  const visible = positive.slice(0, limit).map(toRow)
  const hidden = positive.slice(limit)
  return {
    rows: visible,
    rest: hidden.length ? { count: hidden.length, cents: hidden.reduce((sum, [, cents]) => sum + cents, 0) } : null,
    positiveTotal
  }
}
