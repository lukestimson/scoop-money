import { useEffect, useMemo, useState, ReactNode } from 'react'
import { format } from 'date-fns'
import { formatCurrency } from '../lib/currency'
import { getDisplayPeriodBounds, stepDisplayAnchor, formatDisplayAnchor, DisplayPeriod } from '../lib/dates'
import type { Account, BudgetItem, BudgetLineItem, IncomeEntry, Transaction } from '../../../types/money'
import { useAppContext } from '../context/AppContext'
import {
  getStoredBudgetType,
  isParentalGovBudgetLine,
  lineMonthlyForAidFilters,
  loadStoredBudgetAidFilters,
  saveStoredBudgetAidFilters,
  scaleMonthlyAmountToPeriod,
  subscribeBudgetAidFilters,
  sumBudgetLinesForAidFilters,
  type BudgetAidFilter
} from '../lib/budget'
import { computeSpendingBreakdown } from '../lib/spendingBreakdownMetrics'
import {
  comparableRange,
  countNeedsReview,
  overBudgetCategories,
  percentChange,
  periodTotals,
  rankAmounts
} from '../lib/dashboardMetrics'
import { isEbtTransaction } from '../lib/ebt'
import { BudgetAidIndicators, GovAidIcon } from './BudgetAidIndicators'
import { AttentionList } from './dashboard/AttentionList'
import { BudgetCard } from './dashboard/BudgetCard'
import { Panel, PanelLink } from './dashboard/Panel'
import { PeriodChange } from './dashboard/PeriodChange'
import { RecentActivity } from './dashboard/RecentActivity'
import { SourceBars, type Comparison } from './dashboard/SourceBars'

const RECENT_LIMIT = 6
const ALL_ROWS = Number.POSITIVE_INFINITY
const EXPAND_KEY = 'scoop_dashboard_spending_expand'

const categoryLabel = (tx: Transaction): string => tx.mapped_category?.trim() || 'Uncategorized'
const incomeLabel = (entry: IncomeEntry): string => entry.income_type?.trim() || 'Unknown'

/** Net amount per label for rows in a range, matching how the ranked lists net each label. */
function amountsByLabel<T extends { date: number }>(rows: T[], start: number, end: number, label: (row: T) => string, cents: (row: T) => number): Map<string, number> {
  const totals = new Map<string, number>()
  for (const row of rows) {
    if (row.date < start || row.date > end) continue
    const key = label(row)
    totals.set(key, (totals.get(key) ?? 0) + cents(row))
  }
  return totals
}

function SegmentedButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors duration-150 ease-out ${
        active ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100' : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
      }`}
    >
      {children}
    </button>
  )
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {direction === 'left' ? <path d="m12 5-5 5 5 5" /> : <path d="m8 5 5 5-5 5" />}
    </svg>
  )
}

/** Same label-over-value treatment as the totals on the Income and Transactions pages. */
function HeaderStat({ label, value, tone, children }: { label: string; value: string; tone: string; children?: ReactNode }): React.JSX.Element {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">{label}</div>
      <div className={`mt-1 text-3xl font-bold tracking-tight tabular-nums ${tone}`}>{value}</div>
      {children}
    </div>
  )
}

function formatSignedCurrency(cents: number): string {
  if (cents === 0) return formatCurrency(0)
  return `${cents > 0 ? '+' : '-'}${formatCurrency(Math.abs(cents))}`
}

function periodName(anchor: Date, period: DisplayPeriod, start: number): string {
  if (period === 'week') return `the week of ${format(new Date(start * 1000), 'MMM d')}`
  if (period === 'year') return format(anchor, 'yyyy')
  return format(anchor, 'MMMM')
}

function previousPeriodLabel(previousAnchor: Date, period: DisplayPeriod): string {
  if (period === 'week') return 'last week'
  if (period === 'year') return format(previousAnchor, 'yyyy')
  return format(previousAnchor, 'MMM')
}

function DashboardSkeleton(): React.JSX.Element {
  const block = 'rounded-2xl bg-zinc-100 motion-safe:animate-pulse dark:bg-zinc-900'
  return (
    <div aria-busy="true" aria-label="Loading dashboard" className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={`h-56 ${block}`} />
        <div className={`h-56 ${block}`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className={`h-44 lg:col-span-2 ${block}`} />
        <div className={`h-44 ${block}`} />
      </div>
      <div className={`h-40 ${block}`} />
    </div>
  )
}

export function Dashboard() {
  const { dataVersion, anchor, setAnchor, period, setPeriod, setActiveNav } = useAppContext()
  const [entries, setEntries] = useState<IncomeEntry[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([])
  const [budgetLineItems, setBudgetLineItems] = useState<BudgetLineItem[]>([])
  const [accounts, setAccounts] = useState<Account[]>([])
  const [aidFilters, setAidFilters] = useState<Set<BudgetAidFilter>>(() => loadStoredBudgetAidFilters())
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const budgetType = getStoredBudgetType()

  useEffect(() => {
    let cancelled = false
    Promise.all([
      window.api.getIncomeEntries(),
      window.api.getTransactions(),
      window.api.getBudgetItems(budgetType),
      window.api.getBudgetLineItems(),
      window.api.getAccounts()
    ])
      .then(([nextEntries, nextTransactions, nextBudgetItems, nextBudgetLines, nextAccounts]) => {
        if (cancelled) return
        setEntries(nextEntries)
        setTransactions(nextTransactions)
        setBudgetItems(nextBudgetItems)
        setBudgetLineItems(nextBudgetLines)
        setAccounts(nextAccounts)
        setStatus('ready')
      })
      .catch(() => {
        if (!cancelled) setStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [dataVersion, budgetType, retry])

  useEffect(() => subscribeBudgetAidFilters(() => setAidFilters(loadStoredBudgetAidFilters())), [])

  // Same rule as the Transactions page: with government aid on, EBT spending leaves every spending figure.
  const govAidActive = aidFilters.has('government')
  const toggleGovAid = (): void => {
    const next = new Set(aidFilters)
    if (next.has('government')) next.delete('government')
    else next.add('government')
    setAidFilters(next)
    saveStoredBudgetAidFilters(next)
  }
  const spendTransactions = useMemo(() => {
    if (!govAidActive) return transactions
    const accountsById = new Map(accounts.map((account) => [account.id, account]))
    return transactions.filter((tx) => !isEbtTransaction(tx, accountsById))
  }, [transactions, accounts, govAidActive])

  const { start, end } = getDisplayPeriodBounds(anchor, period)
  const previousAnchor = stepDisplayAnchor(anchor, period, -1)
  const previousBounds = getDisplayPeriodBounds(previousAnchor, period)
  // Frozen per load/period so memoized values are stable across re-renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Math.floor(Date.now() / 1000), [dataVersion, start, end])

  const budget = useMemo(
    () => scaleMonthlyAmountToPeriod(sumBudgetLinesForAidFilters(budgetLineItems, aidFilters), period),
    [budgetLineItems, aidFilters, period]
  )
  const totals = useMemo(() => periodTotals(spendTransactions, entries, start, end), [spendTransactions, entries, start, end])
  const comparison = useMemo(
    () => comparableRange({ start, end }, previousBounds, now),
    // previousBounds is derived from anchor/period, which start/end already track.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [start, end, now]
  )
  const previousTotals = useMemo(
    () => (comparison ? periodTotals(spendTransactions, entries, comparison.start, comparison.end) : null),
    [comparison, spendTransactions, entries]
  )
  const split = useMemo(
    () => computeSpendingBreakdown(spendTransactions, budgetItems, budgetType, period, start, end, budgetLineItems, aidFilters),
    [spendTransactions, budgetItems, budgetType, period, start, end, budgetLineItems, aidFilters]
  )
  const periodTransactions = useMemo(() => transactions.filter((tx) => tx.date >= start && tx.date <= end), [transactions, start, end])
  const categories = useMemo(
    () => rankAmounts([...amountsByLabel(spendTransactions, start, end, categoryLabel, (tx) => -tx.amount)].map(([label, cents]) => ({ label, cents })), ALL_ROWS),
    [spendTransactions, start, end]
  )
  const incomeSources = useMemo(
    () => rankAmounts([...amountsByLabel(entries, start, end, incomeLabel, (entry) => entry.amount)].map(([label, cents]) => ({ label, cents })), ALL_ROWS),
    [entries, start, end]
  )
  const comparedTo = previousPeriodLabel(previousAnchor, period)
  const categoryComparison = useMemo<Comparison | undefined>(
    () =>
      comparison
        ? { previous: amountsByLabel(spendTransactions, comparison.start, comparison.end, categoryLabel, (tx) => -tx.amount), label: comparedTo, higherIsGood: false }
        : undefined,
    [comparison, spendTransactions, comparedTo]
  )
  const incomeComparison = useMemo<Comparison | undefined>(
    () =>
      comparison
        ? { previous: amountsByLabel(entries, comparison.start, comparison.end, incomeLabel, (entry) => entry.amount), label: comparedTo, higherIsGood: true }
        : undefined,
    [comparison, entries, comparedTo]
  )
  // Weekly budgets are monthly / 4, so a monthly bill would always read as "over" in week view.
  // Week view checks the week's month to date instead.
  const budgetCheck = useMemo(() => {
    if (period !== 'week') return { start, end, period, label: 'Over budget' }
    const month = getDisplayPeriodBounds(new Date(end * 1000), 'month')
    return { start: month.start, end: Math.min(month.end, end), period: 'month' as const, label: `Over budget in ${format(new Date(end * 1000), 'MMMM')}` }
  }, [period, start, end])
  const budgetByCategory = useMemo(() => {
    const monthly = new Map<string, number>()
    for (const line of budgetLineItems) {
      if (isParentalGovBudgetLine(line) || !line.category) continue
      monthly.set(line.category, (monthly.get(line.category) ?? 0) + lineMonthlyForAidFilters(line, aidFilters))
    }
    return new Map([...monthly].map(([category, cents]) => [category, scaleMonthlyAmountToPeriod(cents, budgetCheck.period)]))
  }, [budgetLineItems, aidFilters, budgetCheck.period])
  const overBudget = useMemo(
    () => overBudgetCategories(spendTransactions, budgetByCategory, budgetCheck.start, budgetCheck.end),
    [spendTransactions, budgetByCategory, budgetCheck.start, budgetCheck.end]
  )
  const previousSplit = useMemo(() => {
    if (!comparison) return undefined
    const prior = computeSpendingBreakdown(spendTransactions, budgetItems, budgetType, period, comparison.start, comparison.end, budgetLineItems, aidFilters)
    return { needs: prior.needsSpent, wants: prior.wantsSpent, comparedTo }
  }, [comparison, spendTransactions, budgetItems, budgetType, period, budgetLineItems, aidFilters, comparedTo])
  // Needs attention compares the same range it checks: the period, or in week view the month to date.
  const attentionPrevious = useMemo(() => {
    if (period !== 'week') return categoryComparison ? { byCategory: categoryComparison.previous, comparedTo } : undefined
    const monthAnchor = new Date(budgetCheck.start * 1000)
    const previousMonthAnchor = stepDisplayAnchor(monthAnchor, 'month', -1)
    const range = comparableRange(getDisplayPeriodBounds(monthAnchor, 'month'), getDisplayPeriodBounds(previousMonthAnchor, 'month'), Math.min(now, budgetCheck.end))
    if (!range) return undefined
    return {
      byCategory: amountsByLabel(spendTransactions, range.start, range.end, categoryLabel, (tx) => -tx.amount),
      comparedTo: format(previousMonthAnchor, 'MMM')
    }
  }, [period, categoryComparison, comparedTo, budgetCheck.start, budgetCheck.end, now, spendTransactions])
  const needsReview = useMemo(() => countNeedsReview(transactions, start, end), [transactions, start, end])
  const recent = useMemo(() => [...periodTransactions].sort((a, b) => b.date - a.date).slice(0, RECENT_LIMIT), [periodTransactions])

  const name = periodName(anchor, period, start)
  const comparedTitle = comparison
    ? `Compared with ${format(new Date(comparison.start * 1000), 'MMM d')} to ${format(new Date(comparison.end * 1000), 'MMM d')}`
    : ''

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950">
      <div className="mx-auto max-w-[1240px] px-8 py-6">
        {/* Container queries keep the controls top right: one row when there is room, stacked
            right-aligned rows when narrower, and below the totals only as a last resort. */}
        <div className="@container mb-6">
          <header className="flex flex-col gap-4 @md:flex-row @md:items-start @md:justify-between">
            <div className="min-w-0 flex-1">
              <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Dashboard</h1>
              {status === 'ready' ? (
                <div className="mt-3 flex flex-wrap items-start gap-x-10 gap-y-4">
                  <HeaderStat
                    label={totals.net < 0 ? 'Net Lost' : 'Net Made'}
                    value={formatSignedCurrency(totals.net)}
                    tone={totals.net < 0 ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-700 dark:text-emerald-300'}
                  />
                  <HeaderStat label="Total Income" value={formatCurrency(totals.income)} tone="text-emerald-700 dark:text-emerald-300">
                    <PeriodChange
                      change={previousTotals ? percentChange(totals.income, previousTotals.income) : null}
                      comparedTo={comparedTo}
                      comparedTitle={comparedTitle}
                      higherIsGood
                    />
                  </HeaderStat>
                  <HeaderStat label="Total Spent" value={formatCurrency(totals.spend)} tone="text-zinc-900 dark:text-zinc-100">
                    <PeriodChange
                      change={previousTotals ? percentChange(totals.spend, previousTotals.spend) : null}
                      comparedTo={comparedTo}
                      comparedTitle={comparedTitle}
                      higherIsGood={false}
                    />
                  </HeaderStat>
                </div>
              ) : null}
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 @md:items-end @[63rem]:flex-row @[63rem]:items-center @[63rem]:gap-3">
              <div className="flex items-center rounded-full border border-zinc-200 bg-white text-sm dark:border-zinc-700 dark:bg-zinc-900">
                <button
                  type="button"
                  onClick={() => setAnchor((value) => stepDisplayAnchor(value, period, -1))}
                  className="rounded-full px-3 py-1.5 text-zinc-500 transition-colors duration-150 hover:text-zinc-900 active:scale-[0.97] dark:hover:text-zinc-100"
                  aria-label={`Previous ${period}`}
                >
                  <ChevronIcon direction="left" />
                </button>
                <div className="min-w-[132px] text-center text-xs font-medium tabular-nums text-zinc-700 dark:text-zinc-200" aria-live="polite">
                  {formatDisplayAnchor(anchor, period)}
                </div>
                <button
                  type="button"
                  onClick={() => setAnchor((value) => stepDisplayAnchor(value, period, 1))}
                  className="rounded-full px-3 py-1.5 text-zinc-500 transition-colors duration-150 hover:text-zinc-900 active:scale-[0.97] dark:hover:text-zinc-100"
                  aria-label={`Next ${period}`}
                >
                  <ChevronIcon direction="right" />
                </button>
              </div>
              <div className="flex items-center gap-2 @[63rem]:gap-3">
                <div className="inline-flex rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Dashboard period">
                  <SegmentedButton active={period === 'week'} onClick={() => setPeriod('week')}>Week</SegmentedButton>
                  <SegmentedButton active={period === 'month'} onClick={() => setPeriod('month')}>Month</SegmentedButton>
                  <SegmentedButton active={period === 'year'} onClick={() => setPeriod('year')}>Year</SegmentedButton>
                </div>
                <div className="inline-flex rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Aid filters">
                  <button
                    type="button"
                    aria-pressed={govAidActive}
                    aria-label="Toggle government aid"
                    title={govAidActive ? 'Government aid on: EBT spending is excluded' : 'Government aid'}
                    onClick={toggleGovAid}
                    className={`flex h-7 min-w-7 items-center justify-center rounded-full px-2 text-xs font-medium transition-colors ${
                      govAidActive ? 'bg-amber-100 text-amber-900 shadow-sm dark:bg-amber-950/60 dark:text-amber-100' : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    <GovAidIcon />
                  </button>
                </div>
              </div>
            </div>
          </header>
        </div>

        {status === 'loading' ? (
          <DashboardSkeleton />
        ) : status === 'error' ? (
          <div role="alert" className="flex flex-col items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50/60 p-5 text-sm text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
            Could not load your finances.
            <button
              type="button"
              onClick={() => {
                setStatus('loading')
                setRetry((value) => value + 1)
              }}
              className="rounded-full bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 shadow-sm transition-colors hover:bg-zinc-50 active:scale-[0.97] dark:bg-zinc-800 dark:text-zinc-100 dark:hover:bg-zinc-700"
            >
              Try again
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 lg:grid-cols-2">
              <Panel title="Income by source">
                <SourceBars ranked={incomeSources} hue="green" restNoun={['source', 'sources']} emptyText="No income in this period." ariaLabel="Income by source" comparison={incomeComparison} />
              </Panel>
              <Panel title="Spending by category">
                <SourceBars
                  ranked={categories}
                  hue="red"
                  restNoun={['category', 'categories']}
                  emptyText="No spending in this period."
                  ariaLabel="Spending by category"
                  comparison={categoryComparison}
                  expandStorageKey={EXPAND_KEY}
                />
              </Panel>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              <Panel title="Budget" className="lg:col-span-2" meta={<BudgetAidIndicators filters={aidFilters} />}>
                <BudgetCard
                  spend={totals.spend}
                  budget={budget}
                  split={split}
                  periodName={name}
                  previousSpend={previousTotals ? { amount: previousTotals.spend, comparedTo } : undefined}
                  previousSplit={previousSplit}
                />
              </Panel>
              <Panel title="Needs attention">
                <AttentionList overBudget={overBudget} overBudgetLabel={budgetCheck.label} previous={attentionPrevious} needsReview={needsReview} onReview={() => setActiveNav('transactions')} />
              </Panel>
            </div>

            <Panel title="Recent activity" action={<PanelLink onClick={() => setActiveNav('transactions')}>All transactions</PanelLink>}>
              <RecentActivity transactions={recent} />
            </Panel>
          </div>
        )}
      </div>
    </div>
  )
}
