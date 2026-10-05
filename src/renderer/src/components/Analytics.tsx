import { useEffect, useMemo, useState, ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { TooltipContentProps } from 'recharts'
import type { BudgetLineItem, IncomeEntry, Transaction } from '../../../types/money'
import { useAppContext } from '../context/AppContext'
import { useChat } from '../context/ChatContext'
import { formatCurrency } from '../lib/currency'
import { netSpendCents } from '../lib/spending'
import { getDisplayPeriodBounds, stepDisplayAnchor, formatDisplayAnchor } from '../lib/dates'
import {
  loadStoredBudgetAidFilters,
  scaleMonthlyAmountToPeriod,
  subscribeBudgetAidFilters,
  sumBudgetLinesForAidFilters,
  type BudgetAidFilter
} from '../lib/budget'
import { BudgetAidIndicators } from './BudgetAidIndicators'
import { ChatBox } from './ChatBox'
import { AnalyticsCarousel } from './AnalyticsCarousel'
import { buildAnalyticsPeriod } from '../lib/analyticsMetrics'

type ChartPoint = {
  label: string
  start: number
  end: number
  spend: number
  income: number
  spendCents: number
  incomeCents: number
}

function SegmentedButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${active ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100' : 'text-zinc-500 dark:text-zinc-400'}`}>
      {children}
    </button>
  )
}

function ChevronIcon({ direction }: { direction: 'up' | 'down' }) {
  return (
    <svg width="14" height="14" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {direction === 'up' ? <path d="m5 12 5-5 5 5" /> : <path d="m5 8 5 5 5-5" />}
    </svg>
  )
}

export function Analytics() {
  const { dataVersion, anchor, setAnchor, period, setPeriod } = useAppContext()
  const { getChat } = useChat()
  const [loadError, setLoadError] = useState(false)
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const [transactions, setTransactions] = useState<Transaction[]>([])
  const [budgetLineItems, setBudgetLineItems] = useState<BudgetLineItem[]>([])
  const [income, setIncome] = useState<IncomeEntry[]>([])
  const [aidFilters, setAidFilters] = useState<Set<BudgetAidFilter>>(() => loadStoredBudgetAidFilters())
  const [chatExpanded, setChatExpanded] = useState(false)


  useEffect(() => {
    let cancelled = false
    Promise.all([
      window.api.getTransactions(),
      window.api.getBudgetLineItems(),
      window.api.getIncomeEntries()
    ]).then(([nextTransactions, nextBudgetLines, nextIncome]) => {
      if (cancelled) return
      setLoadError(false)
      setLoading(false)
      setTransactions(nextTransactions)
      setBudgetLineItems(nextBudgetLines)
      setIncome(nextIncome)
    }).catch(() => { if (!cancelled) { setLoadError(true); setLoading(false) } })
    return () => { cancelled = true }
  }, [dataVersion, retry])

  useEffect(() => {
    return subscribeBudgetAidFilters(() => setAidFilters(loadStoredBudgetAidFilters()))
  }, [])

  const { start, end } = getDisplayPeriodBounds(anchor, period)
  const periodSpent = useMemo(() => {
    return netSpendCents(
      transactions.filter((tx) => tx.amount !== 0 && tx.date >= start && tx.date <= end)
    )
  }, [transactions, start, end])

  const periodIncome = useMemo(() => {
    return income
      .filter((entry) => entry.date >= start && entry.date <= end)
      .reduce((sum, entry) => sum + entry.amount, 0)
  }, [income, start, end])

  const monthlyBudget = useMemo(() => {
    return sumBudgetLinesForAidFilters(budgetLineItems, aidFilters)
  }, [aidFilters, budgetLineItems])

  const periodBudget = useMemo(() => {
    return scaleMonthlyAmountToPeriod(monthlyBudget, period)
  }, [monthlyBudget, period])

  const previousAnchor = stepDisplayAnchor(anchor, period, -1)
  const previousBounds = getDisplayPeriodBounds(previousAnchor, period)
  const series = useMemo(
    () => buildAnalyticsPeriod(transactions, income, { start, end }, { start: previousBounds.start, end: previousBounds.end }, period),
    [transactions, income, start, end, previousBounds.start, previousBounds.end, period]
  )
  const chartData: ChartPoint[] = useMemo(() => series.points.map(point => ({
    label: point.label, start: point.start, end: point.end,
    spend: point.spend / 100, income: point.income / 100,
    spendCents: point.spend, incomeCents: point.income
  })), [series])
  const chat = getChat('dashboard')
  const fadeHeight = chatExpanded ? Math.min(chat.height + 128, 680) : 96

  return (
    <div className="relative h-full overflow-hidden bg-white dark:bg-zinc-950">
      <div className="h-full overflow-y-auto px-4 py-8 sm:px-8 pb-28">
        <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">Analytics</h1>
            <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">Spending, budget, income, and net for the selected period.</p>
          </div>

          <div className="flex flex-col items-end gap-2">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center rounded-full border border-zinc-200 bg-white text-sm shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
                <button type="button" onClick={() => setAnchor((value) => stepDisplayAnchor(value, period, -1))} className="px-3 py-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100" aria-label="Previous">
                  <span className="inline-block -rotate-90"><ChevronIcon direction="up" /></span>
                </button>
                <div className="min-w-[120px] text-center text-[12px] font-medium text-zinc-700 dark:text-zinc-200">{formatDisplayAnchor(anchor, period)}</div>
                <button type="button" onClick={() => setAnchor((value) => stepDisplayAnchor(value, period, 1))} className="px-3 py-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100" aria-label="Next">
                  <span className="inline-block rotate-90"><ChevronIcon direction="up" /></span>
                </button>
              </div>
              <div className="inline-flex rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Analytics period">
                <SegmentedButton active={period === 'week'} onClick={() => setPeriod('week')}>Week</SegmentedButton>
                <SegmentedButton active={period === 'month'} onClick={() => setPeriod('month')}>Month</SegmentedButton>
                <SegmentedButton active={period === 'year'} onClick={() => setPeriod('year')}>Year</SegmentedButton>
              </div>
            </div>
          </div>
        </div>

        {!loading && !loadError && <div className="mt-5 grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 180px), 1fr))' }}>
          <StatCard label={`Spent this ${period}`} value={formatCurrency(periodSpent)} />
          <StatCard label={`Budget this ${period}`} value={formatCurrency(periodBudget)} aidFilters={aidFilters} />
          <StatCard label={`Income this ${period}`} value={formatCurrency(periodIncome)} accent="text-emerald-600" />
          <StatCard label="Net" value={formatCurrency(periodIncome - periodSpent)} accent={periodIncome - periodSpent >= 0 ? 'text-emerald-600' : 'text-red-600'} />
        </div>}

        {loadError ? <div role="alert" className="mt-5 rounded-xl border border-rose-200 p-5 text-sm text-rose-600">Could not load analytics. <button type="button" className="underline" onClick={() => { setLoading(true); setLoadError(false); setRetry(value => value + 1) }}>Retry</button></div> : loading ? <div role="status" className="mt-5 p-5 text-sm text-zinc-500">Loading analytics…</div> : <AnalyticsCarousel series={series} income={income} period={period} periodLabel={formatDisplayAnchor(anchor, period)} previousPeriodLabel={formatDisplayAnchor(previousAnchor, period)}>
        <section className="mt-0 rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
          <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Income vs. spend</h2>
              <p className="mt-1 text-[12px] text-zinc-500 dark:text-zinc-400">
                {period === 'year' ? 'Monthly' : 'Daily'} income and spending for {formatDisplayAnchor(anchor, period)}.
              </p>
            </div>

          </div>
          <div className="mb-4 flex items-center gap-4 text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />Income</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-500" />Spend</span>
          </div>
          {!series.selected.hasRecords ? <p className="py-20 text-center text-sm text-zinc-500">No income or spending records in the selected period.</p> : <div className="h-[340px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ left: 12, right: 20, top: 8, bottom: 0 }} barGap={5} barCategoryGap="22%">
                <CartesianGrid stroke="var(--analytics-grid)" vertical={false} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={12} />
                <YAxis tickFormatter={(value) => `$${value.toLocaleString()}`} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} width={58} />
                <Tooltip content={(props) => <IncomeSpendTooltip {...props} />} cursor={{ fill: 'rgba(113, 113, 122, 0.08)' }} />
                <Bar dataKey="income" name="Income" fill="#10b981" radius={[5, 5, 0, 0]} maxBarSize={42} />
                <Bar dataKey="spend" name="Spend" fill="#f43f5e" radius={[5, 5, 0, 0]} maxBarSize={42} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
        </section>
        </AnalyticsCarousel>}
      </div>
      <div className="pointer-events-none absolute inset-x-8 bottom-4 z-20">
        <div
          aria-hidden="true"
          style={{ height: fadeHeight }}
          className="absolute inset-x-0 bottom-0 -z-10 bg-gradient-to-t from-white via-white/95 to-transparent transition-[height] duration-200 dark:from-zinc-950 dark:via-zinc-950/95"
        />
        <div className="pointer-events-auto">
          <ChatBox pageId="dashboard" fullWidth onExpandedChange={setChatExpanded} />
        </div>
      </div>
    </div>
  )
}

function IncomeSpendTooltip({ active, payload, label }: TooltipContentProps) {
  if (!active || !payload?.length) return null

  const point = payload.find((item) => item.payload)?.payload as ChartPoint | undefined
  if (!point) return null
  const netCents = point.incomeCents - point.spendCents

  return (
    <div className="min-w-44 rounded-xl border border-zinc-200 bg-white/95 px-3 py-2.5 text-[12px] shadow-lg shadow-zinc-900/10 backdrop-blur-md dark:border-zinc-700 dark:bg-zinc-900/95 dark:shadow-black/25">
      <div className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-800 dark:text-zinc-200">{label}</div>
      <div className="mt-2 space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300"><span className="h-2 w-2 rounded-sm bg-emerald-500" />Income</span>
          <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">{formatCurrency(point.incomeCents)}</span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300"><span className="h-2 w-2 rounded-sm bg-rose-500" />Spend</span>
          <span className="font-semibold tabular-nums text-rose-600 dark:text-rose-400">{formatCurrency(point.spendCents)}</span>
        </div>
        <div className="flex items-center justify-between gap-4 border-t border-zinc-100 pt-1.5 dark:border-zinc-700">
          <span className="text-zinc-600 dark:text-zinc-300">Net</span>
          <span className={`font-semibold tabular-nums ${netCents >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>{formatCurrency(netCents)}</span>
        </div>
      </div>
    </div>
  )
}

function StatCard({ label, value, accent = 'text-zinc-900 dark:text-zinc-100', aidFilters }: { label: string; value: string; accent?: string; aidFilters?: Set<BudgetAidFilter> }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <div className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500 dark:text-zinc-400">
        {label}
        {aidFilters ? <BudgetAidIndicators filters={aidFilters} /> : null}
      </div>
      <div className={`mt-2 text-2xl font-semibold ${accent}`}>{value}</div>
    </div>
  )
}
