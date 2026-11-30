type Dated = { date: number }
type DatedAmount = Dated & { amount: number }

/** Same convention as `netSpendCents` in ./spending (kept import-free so node tests can load this file). */
const netSpend = (rows: Array<{ amount: number }>): number => rows.reduce((sum, row) => sum - row.amount, 0)

const inRange = (row: Dated, start: number, end: number): boolean => row.date >= start && row.date <= end

export interface PeriodTotals {
  income: number
  spend: number
  net: number
  incomeCount: number
  transactionCount: number
}

export function periodTotals(transactions: DatedAmount[], income: DatedAmount[], start: number, end: number): PeriodTotals {
  const periodTx = transactions.filter((tx) => inRange(tx, start, end))
  const periodIncome = income.filter((entry) => inRange(entry, start, end))
  const incomeTotal = periodIncome.reduce((sum, entry) => sum + entry.amount, 0)
  const spend = netSpend(periodTx)
  return {
    income: incomeTotal,
    spend,
    net: incomeTotal - spend,
    incomeCount: periodIncome.length,
    transactionCount: periodTx.length
  }
}

export interface Range {
  start: number
  end: number
}

/**
 * The slice of the previous period that lines up with how much of the current
 * period has happened: Nov 1-29 compares with Oct 1-29. Finished periods compare
 * in full; periods that have not started have nothing to compare.
 */
export function comparableRange(current: Range, previous: Range, now: number): Range | null {
  if (now < current.start) return null
  if (now >= current.end) return previous
  const elapsed = now - current.start
  return { start: previous.start, end: Math.min(previous.end, previous.start + elapsed) }
}

/** Relative change, or null when there is no meaningful base to compare against. */
export function percentChange(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return (current - previous) / previous
}

export interface RankedRow {
  label: string
  cents: number
  /** Share of the positive total, 0..1. */
  share: number
}

export interface RankedList {
  rows: RankedRow[]
  /** Positive amounts beyond the visible rows, rolled into one figure. */
  rest: { count: number; cents: number; share: number } | null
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
  const share = (cents: number): number => (positiveTotal > 0 ? cents / positiveTotal : 0)
  const hidden = positive.slice(limit)
  const restCents = hidden.reduce((sum, [, cents]) => sum + cents, 0)
  return {
    rows: positive.slice(0, limit).map(([label, cents]) => ({ label, cents, share: share(cents) })),
    rest: hidden.length ? { count: hidden.length, cents: restCents, share: share(restCents) } : null,
    positiveTotal
  }
}

export interface OverBudgetCategory {
  category: string
  spent: number
  budget: number
  over: number
}

/** Categories whose net spend in the range is above their budget for the same period. */
export function overBudgetCategories(
  transactions: Array<DatedAmount & { mapped_category?: string | null }>,
  budgetByCategory: Map<string, number>,
  start: number,
  end: number
): OverBudgetCategory[] {
  const spent = new Map<string, number>()
  for (const tx of transactions) {
    if (!inRange(tx, start, end)) continue
    const category = tx.mapped_category?.trim() || 'Uncategorized'
    spent.set(category, (spent.get(category) ?? 0) - tx.amount)
  }
  const result: OverBudgetCategory[] = []
  for (const [category, budget] of budgetByCategory) {
    const amount = spent.get(category) ?? 0
    if (budget > 0 && amount > budget) result.push({ category, spent: amount, budget, over: amount - budget })
  }
  return result.sort((a, b) => b.over - a.over || a.category.localeCompare(b.category))
}

/** Transactions in the range that still need a category. */
export function countNeedsReview(transactions: Array<Dated & { mapped_category?: string | null }>, start: number, end: number): number {
  return transactions.filter((tx) => {
    if (!inRange(tx, start, end)) return false
    const category = tx.mapped_category?.trim() ?? ''
    return category === '' || category === 'Uncategorized'
  }).length
}

/**
 * Where the budget line sits on the meter while spending is within budget. The space to
 * its right is headroom, so overspending visibly runs past the line instead of just
 * filling the bar. Past the headroom the scale stretches and the line moves left.
 */
export const BUDGET_MARK = 0.85

/** Positions (percent of track) for the budget line, the within-budget fill and the overage. */
export function budgetMeterScale(spent: number, budget: number): { budgetPos: number; withinPos: number; overPos: number } {
  if (budget <= 0) return { budgetPos: 0, withinPos: 0, overPos: 0 }
  const used = Math.max(0, spent)
  const domain = Math.max(budget / BUDGET_MARK, used)
  return {
    budgetPos: (budget / domain) * 100,
    withinPos: (Math.min(used, budget) / domain) * 100,
    overPos: (Math.max(0, used - budget) / domain) * 100
  }
}

/** How far past the pie's edge an overspent slice may spill, as a multiple of the radius. */
export const PIE_OVERFLOW_CAP = 1.25

/**
 * Radius (as a multiple of the pie radius) that a slice's spending fills when area tracks
 * spending: half the budget spent fills half the slice's area. Over budget it passes 1,
 * capped at PIE_OVERFLOW_CAP so a huge overspend still fits the drawing.
 */
export function pieFillRadius(spent: number, budget: number): number {
  if (budget <= 0) return spent > 0 ? 1 : 0
  return Math.min(PIE_OVERFLOW_CAP, Math.sqrt(Math.max(0, spent) / budget))
}
