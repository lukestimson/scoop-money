import type { IncomeEntry, Transaction } from '../../../types/money'

export type AnalyticsPoint = {
  key: string
  label: string
  start: number
  end: number
  categories: Record<string, number>
  spend: number
  income: number
  net: number
  cumulative: number
  hasRecords: boolean
}

type Bounds = { start: number; end: number }

/** Use the page's exact canonical bounds; all calculations remain in integer cents. */
export function buildAnalyticsPeriod(
  transactions: Pick<Transaction, 'date' | 'amount' | 'mapped_category'>[],
  income: Pick<IncomeEntry, 'date' | 'amount'>[],
  bounds: Bounds,
  previousBounds: Bounds,
  period: 'week' | 'month' | 'year'
) {
  const aggregate = (range: Bounds): AnalyticsPoint => {
    const categories: Record<string, number> = Object.create(null)
    const spending = transactions.filter(
      (row) => row.date >= range.start && row.date <= range.end
    )
    const earnings = income.filter(
      (row) => row.date >= range.start && row.date <= range.end
    )
    for (const row of spending) {
      const category = row.mapped_category?.trim() || 'Uncategorized'
      categories[category] = (categories[category] ?? 0) - row.amount
    }
    const spend = spending.reduce((sum, row) => sum - row.amount, 0)
    const earned = earnings.reduce((sum, row) => sum + row.amount, 0)
    return {
      key: String(range.start),
      label: '',
      ...range,
      categories,
      spend,
      income: earned,
      net: earned - spend,
      cumulative: 0,
      hasRecords: spending.length + earnings.length > 0
    }
  }
  const selected = aggregate(bounds)
  const previous = aggregate(previousBounds)
  const points: AnalyticsPoint[] = []
  let cumulative = 0
  let cursor = new Date(bounds.start * 1000)
  while (cursor.getTime() / 1000 <= bounds.end) {
    // Calendar stepping keeps midnight boundaries correct across DST changes.
    const next = new Date(cursor)
    if (period === 'year') next.setMonth(next.getMonth() + 1)
    else next.setDate(next.getDate() + 1)
    const point = aggregate({
      start: cursor.getTime() / 1000,
      end: Math.min(next.getTime() / 1000 - 1, bounds.end)
    })
    cumulative += point.net
    point.cumulative = cumulative
    point.label = cursor.toLocaleDateString(
      'en-US',
      period === 'year'
        ? { month: 'short' }
        : { month: 'short', day: 'numeric' }
    )
    points.push(point)
    cursor = next
  }
  return { selected, previous, points }
}

export function spendingChange(current: number, previous: number) {
  const delta = current - previous
  return { delta, percent: previous > 0 ? (delta / previous) * 100 : null }
}

export function incomeSource(type: string): { group: string; source: string } {
  const key = type
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
  const photography: Record<string, string> = {
    stimsonphoto: 'Stimson Photo',
    stimsonphotography: 'Stimson Photo',
    thumbtack: 'Thumbtack',
    snappr: 'Snappr',
    airbnb: 'Airbnb'
  }
  if (Object.hasOwn(photography, key))
    return { group: 'Photography', source: photography[key] }
  if (key === 'bartending' || key === 'bartender')
    return { group: 'Bartending', source: 'Bartending' }
  return { group: 'Other', source: type.trim() || 'Unspecified' }
}

export function buildIncomeMix(
  income: Pick<IncomeEntry, 'date' | 'amount' | 'income_type'>[],
  start: number,
  end: number
) {
  const sources = new Map<
    string,
    { group: string; source: string; cents: number }
  >()
  for (const row of income) {
    if (row.date < start || row.date > end) continue
    const { group, source } = incomeSource(row.income_type)
    const key = `${group}:${source}`
    const existing = sources.get(key)
    sources.set(key, {
      group,
      source,
      cents: (existing?.cents ?? 0) + row.amount
    })
  }
  return [...sources.values()].sort((a, b) => b.cents - a.cents)
}
