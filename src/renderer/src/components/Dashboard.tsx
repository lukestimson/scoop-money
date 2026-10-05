import { useEffect, useMemo, useState, ReactNode } from 'react'
import { format } from 'date-fns'
import { getDisplayPeriodBounds, stepDisplayAnchor, formatDisplayAnchor, DisplayPeriod } from '../lib/dates'
import type { BudgetItem, BudgetLineItem, IncomeEntry, Transaction } from '../../../types/money'
import { resolveIncomeTypeColorHex, subscribeIncomeTypeColors } from '../lib/incomeTypeColors'
import { useAppContext } from '../context/AppContext'
import {
  getStoredBudgetType,
  loadStoredBudgetAidFilters,
  scaleMonthlyAmountToPeriod,
  subscribeBudgetAidFilters,
  sumBudgetLinesForAidFilters,
  type BudgetAidFilter
} from '../lib/budget'
import { computeSpendingBreakdown } from '../lib/spendingBreakdownMetrics'
import { buildCashFlowSeries, cashFlowGranularity, rankAmounts, summarizePeriod } from '../lib/dashboardMetrics'
import { BudgetAidIndicators } from './BudgetAidIndicators'
import { BudgetSplit } from './dashboard/BudgetSplit'
import { CashFlowChart } from './dashboard/CashFlowChart'
import { Panel, PanelLink } from './dashboard/Panel'
import { PeriodSummary } from './dashboard/PeriodSummary'
import { RankedBreakdown } from './dashboard/RankedBreakdown'
import { RecentActivity } from './dashboard/RecentActivity'

const RECENT_LIMIT = 6
const RANKED_LIMIT = 6
const DAY_SECONDS = 86400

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

function periodName(anchor: Date, period: DisplayPeriod, start: number): string {
  if (period === 'week') return `the week of ${format(new Date(start * 1000), 'MMM d')}`
  if (period === 'year') return format(anchor, 'yyyy')
  return format(anchor, 'MMMM yyyy')
}

function DashboardSkeleton(): React.JSX.Element {
  const block = 'rounded-2xl bg-zinc-100 motion-safe:animate-pulse dark:bg-zinc-900'
  return (
    <div aria-busy="true" aria-label="Loading dashboard">
      <div className="grid gap-8 border-b border-zinc-200/80 pb-8 dark:border-zinc-800 xl:grid-cols-[5fr_7fr]">
        <div className="space-y-3">
          <div className={`h-4 w-32 ${block}`} />
          <div className={`h-12 w-56 ${block}`} />
          <div className={`h-4 w-64 ${block}`} />
        </div>
        <div className="space-y-4">
          <div className={`h-16 ${block}`} />
          <div className={`h-2.5 ${block}`} />
        </div>
      </div>
      <div className="mt-8 grid gap-4 xl:grid-cols-3">
        <div className={`h-[340px] xl:col-span-2 ${block}`} />
        <div className={`h-[340px] ${block}`} />
      </div>
      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-12">
        <div className={`h-72 xl:col-span-5 ${block}`} />
        <div className={`h-72 xl:col-span-3 ${block}`} />
        <div className={`h-72 md:col-span-2 xl:col-span-4 ${block}`} />
      </div>
    </div>
  )
}

export function Dashboard() {
  const { dataVersion, anchor, setAnchor, period, setPeriod, setActiveNav } = useAppContext()
  const [entries, setEntries] = useState<IncomeEntry[]>([])
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [budgetItems, setBudgetItems] = useState<BudgetItem[]>([])
  const [budgetLineItems, setBudgetLineItems] = useState<BudgetLineItem[]>([])
  const [aidFilters, setAidFilters] = useState<Set<BudgetAidFilter>>(() => loadStoredBudgetAidFilters())
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [retry, setRetry] = useState(0)
  const [, setColorVersion] = useState(0)
  const budgetType = getStoredBudgetType()

  useEffect(() => {
    let cancelled = false
    Promise.all([
      window.api.getIncomeEntries(),
      window.api.getTransactions(),
      window.api.getBudgetItems(budgetType),
      window.api.getBudgetLineItems()
    ])
      .then(([nextEntries, nextTransactions, nextBudgetItems, nextBudgetLines]) => {
        if (cancelled) return
        setEntries(nextEntries)
        setTransactions(nextTransactions)
        setBudgetItems(nextBudgetItems)
        setBudgetLineItems(nextBudgetLines)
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
  useEffect(() => subscribeIncomeTypeColors(() => setColorVersion((value) => value + 1)), [])

  const { start, end } = getDisplayPeriodBounds(anchor, period)
  // Frozen per load/period so memoized series are stable across re-renders.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => Math.floor(Date.now() / 1000), [dataVersion, start, end])

  const budget = useMemo(
    () => scaleMonthlyAmountToPeriod(sumBudgetLinesForAidFilters(budgetLineItems, aidFilters), period),
    [budgetLineItems, aidFilters, period]
  )
  const summary = useMemo(() => summarizePeriod(transactions, entries, budget, start, end, now), [transactions, entries, budget, start, end, now])
  const split = useMemo(
    () => computeSpendingBreakdown(transactions, budgetItems, budgetType, period, start, end, budgetLineItems, aidFilters),
    [transactions, budgetItems, budgetType, period, start, end, budgetLineItems, aidFilters]
  )
  const cashFlow = useMemo(() => buildCashFlowSeries(transactions, entries, start, end, period, budget, now), [transactions, entries, start, end, period, budget, now])
  const periodTransactions = useMemo(() => transactions.filter((tx) => tx.date >= start && tx.date <= end), [transactions, start, end])
  const categories = useMemo(
    () => rankAmounts(periodTransactions.map((tx) => ({ label: tx.mapped_category ?? '', cents: -tx.amount })), RANKED_LIMIT),
    [periodTransactions]
  )
  const incomeSources = useMemo(
    () =>
      rankAmounts(
        entries.filter((entry) => entry.date >= start && entry.date <= end).map((entry) => ({ label: entry.income_type?.trim() || 'Unknown', cents: entry.amount })),
        RANKED_LIMIT
      ),
    [entries, start, end]
  )
  const recent = useMemo(() => [...periodTransactions].sort((a, b) => b.date - a.date).slice(0, RECENT_LIMIT), [periodTransactions])

  const inProgress = summary.elapsed > 0 && summary.elapsed < 1
  const daysLeft = inProgress ? Math.ceil((end - now) / DAY_SECONDS) : 0
  const name = periodName(anchor, period, start)

  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950">
      <div className="mx-auto max-w-[1240px] px-8 py-8">
        <header className="mb-8 flex flex-wrap items-center justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Dashboard</h1>
          <div className="flex flex-wrap items-center gap-3">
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
            <div className="inline-flex rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Dashboard period">
              <SegmentedButton active={period === 'week'} onClick={() => setPeriod('week')}>Week</SegmentedButton>
              <SegmentedButton active={period === 'month'} onClick={() => setPeriod('month')}>Month</SegmentedButton>
              <SegmentedButton active={period === 'year'} onClick={() => setPeriod('year')}>Year</SegmentedButton>
            </div>
          </div>
        </header>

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
          <>
            <PeriodSummary summary={summary} periodName={name} daysLeft={daysLeft} aidFilters={aidFilters} />

            <div className="mt-8 grid gap-4 xl:grid-cols-3">
              <Panel title="Cash flow" className="xl:col-span-2">
                <CashFlowChart points={cashFlow} granularity={cashFlowGranularity(period)} hasBudget={budget > 0} />
              </Panel>
              <Panel title="Needs and wants" meta={<BudgetAidIndicators filters={aidFilters} />}>
                <BudgetSplit metrics={split} pace={inProgress ? summary.elapsed : undefined} remaining={summary.remaining} daysLeft={daysLeft} />
              </Panel>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-12">
              <Panel title="Where it went" className="xl:col-span-5" action={<PanelLink onClick={() => setActiveNav('analytics')}>Analytics</PanelLink>}>
                <RankedBreakdown ranked={categories} restNoun={['category', 'categories']} emptyText="No spending in this period." />
              </Panel>
              <Panel title="Income by source" className="xl:col-span-3" action={<PanelLink onClick={() => setActiveNav('income')}>Income</PanelLink>}>
                <RankedBreakdown ranked={incomeSources} colorFor={resolveIncomeTypeColorHex} restNoun={['source', 'sources']} emptyText="No income in this period." />
              </Panel>
              <Panel title="Recent activity" className="md:col-span-2 xl:col-span-4" action={<PanelLink onClick={() => setActiveNav('transactions')}>All transactions</PanelLink>}>
                <RecentActivity transactions={recent} />
              </Panel>
            </div>
          </>
        )}
      </div>
    </div>
  )
}
