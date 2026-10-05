import { useMemo, useState, type ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis
} from 'recharts'
import type { TooltipContentProps } from 'recharts'
import type { IncomeEntry } from '../../../types/money'
import {
  buildAnalyticsPeriod,
  buildIncomeMix,
  spendingChange
} from '../lib/analyticsMetrics'
import { formatCurrency } from '../lib/currency'
import type { DisplayPeriod } from '../lib/dates'

const VIEWS = [
  'Income vs. spend',
  'Category trends',
  'Category breakdown',
  'Income mix',
  'Cash flow'
]
const COLORS = [
  '#0ea5e9',
  '#8b5cf6',
  '#f59e0b',
  '#14b8a6',
  '#ec4899',
  '#6366f1',
  '#84cc16',
  '#f97316'
]
const GROUP_COLORS: Record<string, string> = {
  Photography: '#0ea5e9',
  Bartending: '#10b981',
  Other: '#a1a1aa'
}
const panel =
  'rounded-xl border border-zinc-200 bg-white p-5 shadow-sm dark:border-zinc-700 dark:bg-zinc-900'
const input =
  'max-w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200'
const tick = { fontSize: 11, fill: '#71717a' }
const dollars = (value: number) => `$${value.toLocaleString()}`

function MoneyTooltip({ active, payload, label }: TooltipContentProps) {
  if (!active || !payload?.length) return null
  return (
    <div className="max-w-xs rounded-xl border border-zinc-200 bg-white/95 p-3 text-xs shadow-lg dark:border-zinc-700 dark:bg-zinc-900/95 dark:text-zinc-100">
      <div className="mb-2 font-semibold">{label}</div>
      {payload.map((item, index) => (
        <div key={index} className="flex justify-between gap-5 py-0.5">
          <span style={{ color: item.color }}>{item.name}</span>
          <strong>
            {formatCurrency(Math.round(Number(item.value) * 100))}
          </strong>
        </div>
      ))}
    </div>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-64 items-center justify-center text-center text-sm text-zinc-500 dark:text-zinc-400">
      {children}
    </div>
  )
}

function Change({ current, previous }: { current: number; previous: number }) {
  const { delta, percent } = spendingChange(current, previous)
  return (
    <span
      className={`whitespace-nowrap text-xs font-medium ${delta > 0 ? 'text-rose-600 dark:text-rose-400' : delta < 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-zinc-500'}`}
    >
      {delta > 0 ? '↑ ' : delta < 0 ? '↓ ' : ''}
      {delta === 0
        ? 'No change'
        : `${formatCurrency(Math.abs(delta))} ${delta > 0 ? 'more' : 'less'}`}
      {percent !== null && delta !== 0
        ? ` (${Math.abs(percent).toFixed(1)}%)`
        : previous === 0 && current > 0
          ? ' · New spend'
          : ''}
    </span>
  )
}

export function AnalyticsCarousel({
  series,
  income,
  period,
  periodLabel,
  previousPeriodLabel,
  children
}: {
  series: ReturnType<typeof buildAnalyticsPeriod>
  income: IncomeEntry[]
  period: DisplayPeriod
  periodLabel: string
  previousPeriodLabel: string
  children: ReactNode
}) {
  const [view, setView] = useState(0)
  const [categoryChoice, setCategoryChoice] = useState('')
  const [incomeDetail, setIncomeDetail] = useState('All types')
  const visible = series.points
  const selected = { ...series.selected, label: periodLabel }
  const previous = { ...series.previous, label: previousPeriodLabel }
  const categories = useMemo(
    () =>
      [
        ...new Set([
          ...Object.keys(series.selected.categories),
          ...Object.keys(series.previous.categories)
        ])
      ].sort(
        (a, b) =>
          Math.abs(series.selected.categories[b] ?? 0) -
            Math.abs(series.selected.categories[a] ?? 0) || a.localeCompare(b)
      ),
    [series]
  )
  const category = categories.includes(categoryChoice)
    ? categoryChoice
    : (categories[0] ?? '')
  const sources = buildIncomeMix(income, selected.start, selected.end)
  const groups = ['Photography', 'Bartending', 'Other'].map((name) => ({
    name,
    cents: sources
      .filter((source) => source.group === name)
      .reduce((sum, source) => sum + source.cents, 0)
  }))
  const mix =
    incomeDetail === 'All types'
      ? groups
      : sources
          .filter((source) => source.group === incomeDetail)
          .map((source) => ({ name: source.source, cents: source.cents }))
  const positiveMix = mix.filter((source) => source.cents > 0)
  const positiveTotal = positiveMix.reduce(
    (sum, source) => sum + source.cents,
    0
  )
  const categoryData = visible.map((month) => ({
    label: month.label,
    spend: (month.categories[category] ?? 0) / 100
  }))
  const breakdown = categories.map((name) => ({
    name,
    current: (selected.categories[name] ?? 0) / 100,
    previous: (previous.categories[name] ?? 0) / 100
  }))
  const cashData = visible.map((month) => ({
    label: month.label,
    net: month.net / 100,
    cumulative: month.cumulative / 100
  }))
  const move = (direction: number) =>
    setView((current) => (current + direction + VIEWS.length) % VIEWS.length)

  return (
    <div
      className="mt-5 min-w-0"
      role="region"
      aria-roledescription="carousel"
      aria-label="Financial visualizations"
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget) return
        if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
          event.preventDefault()
          move(event.key === 'ArrowLeft' ? -1 : 1)
        }
      }}
      tabIndex={0}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1" aria-label="Choose visualization">
          {VIEWS.map((name, index) => (
            <button
              key={name}
              type="button"
              aria-pressed={view === index}
              onClick={() => setView(index)}
              className={`rounded-full px-3 py-2 text-xs font-medium transition-colors ${view === index ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900' : 'text-zinc-500 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800'}`}
            >
              {name}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs tabular-nums text-zinc-500">
            {view + 1} / {VIEWS.length}
          </span>
          {[-1, 1].map((direction) => (
            <button
              key={direction}
              type="button"
              aria-label={
                direction < 0 ? 'Previous visualization' : 'Next visualization'
              }
              onClick={() => move(direction)}
              className="flex h-9 w-9 items-center justify-center rounded-full border border-zinc-200 text-lg text-zinc-700 hover:bg-zinc-100 focus-visible:outline-2 focus-visible:outline-sky-500 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {direction < 0 ? '‹' : '›'}
            </button>
          ))}
        </div>
      </div>
      <div
        key={view}
        className="analytics-slide"
        role="group"
        aria-roledescription="slide"
        aria-label={`${view + 1} of ${VIEWS.length}: ${VIEWS[view]}`}
      >
        {view === 0 ? (
          children
        ) : (
          <section className={panel}>
            <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {VIEWS[view]}
                </h2>
                <p className="mt-1 max-w-xl text-xs text-zinc-500 dark:text-zinc-400">
                  {view === 1
                    ? `Follow one category within the selected ${period}. Compare each category with the previous ${period} below.`
                    : view === 2
                      ? `Every category in the selected ${period}, compared with the previous ${period}. Refunds reduce spending.`
                      : view === 3
                        ? 'Photography combines Stimson Photo, Thumbtack, Snappr, and Airbnb. Choose a type to see its sources.'
                        : `Income minus net spending, plus cumulative change within the selected ${period}.`}
                </p>
              </div>
              <span className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                {periodLabel}
              </span>
            </div>
            {view === 1 ? (
              <>
                {categories.length ? (
                  <>
                    <label className="mb-4 flex flex-wrap items-center gap-3 text-xs text-zinc-500">
                      Category
                      <select
                        aria-label="Trend category"
                        className={input}
                        value={category}
                        onChange={(event) =>
                          setCategoryChoice(event.target.value)
                        }
                      >
                        {categories.map((name) => (
                          <option key={name}>{name}</option>
                        ))}
                      </select>
                      <span className="text-zinc-900 dark:text-zinc-100">
                        {selected.label}:{' '}
                        {formatCurrency(selected.categories[category] ?? 0)}
                      </span>
                      <Change
                        current={selected.categories[category] ?? 0}
                        previous={previous.categories[category] ?? 0}
                      />
                    </label>
                    <div className="h-64">
                      <ResponsiveContainer
                        initialDimension={{ width: 1, height: 1 }}
                      >
                        <LineChart
                          data={categoryData}
                          margin={{ right: 16, top: 12 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            stroke="var(--analytics-grid)"
                          />
                          <XAxis
                            dataKey="label"
                            tick={tick}
                            axisLine={false}
                            tickLine={false}
                            minTickGap={24}
                          />
                          <YAxis
                            tick={tick}
                            tickFormatter={dollars}
                            width={66}
                            axisLine={false}
                            tickLine={false}
                          />
                          <ReferenceLine y={0} stroke="#71717a" />
                          <Tooltip content={MoneyTooltip} />
                          <Line
                            isAnimationActive={false}
                            type="linear"
                            dataKey="spend"
                            name={category}
                            stroke="#0ea5e9"
                            strokeWidth={3}
                            dot={{ r: 3 }}
                            activeDot={{ r: 5 }}
                          />
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </>
                ) : (
                  <Empty>
                    No spending records in the selected or previous period.
                  </Empty>
                )}
                <div className="mt-5 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <caption className="mb-3 text-left text-xs text-zinc-500">
                      All category changes · {selected.label} vs.{' '}
                      {previous.label}
                    </caption>
                    <thead className="text-zinc-500">
                      <tr>
                        <th className="py-2 font-medium">Category</th>
                        <th className="p-2 text-right font-medium">
                          {previous.label}
                        </th>
                        <th className="p-2 text-right font-medium">
                          {selected.label}
                        </th>
                        <th className="p-2 text-right font-medium">Change</th>
                      </tr>
                    </thead>
                    <tbody>
                      {categories.map((name) => (
                        <tr
                          key={name}
                          className="border-t border-zinc-100 dark:border-zinc-800"
                        >
                          <th className="py-3 pr-3 font-medium text-zinc-700 dark:text-zinc-200">
                            {name}
                          </th>
                          <td className="p-2 text-right tabular-nums text-zinc-500">
                            {formatCurrency(previous.categories[name] ?? 0)}
                          </td>
                          <td className="p-2 text-right tabular-nums text-zinc-700 dark:text-zinc-200">
                            {formatCurrency(selected.categories[name] ?? 0)}
                          </td>
                          <td className="p-2 text-right">
                            <Change
                              current={selected.categories[name] ?? 0}
                              previous={previous.categories[name] ?? 0}
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            ) : null}
            {view === 2 ? (
              <>
                {categories.length ? (
                  <>
                    <div className="mb-4 flex flex-wrap gap-5 text-xs text-zinc-500">
                      <span>
                        <span className="mr-2 inline-block h-2 w-2 rounded-sm bg-zinc-400" />
                        {previous.label}
                      </span>
                      <span>
                        <span className="mr-2 inline-block h-2 w-2 rounded-sm bg-sky-500" />
                        {selected.label}
                      </span>
                      <span>
                        Total: {formatCurrency(selected.spend)} ·{' '}
                        <Change
                          current={selected.spend}
                          previous={previous.spend}
                        />
                      </span>
                    </div>
                    <div
                      style={{ height: Math.max(320, categories.length * 52) }}
                    >
                      <ResponsiveContainer
                        initialDimension={{ width: 1, height: 1 }}
                      >
                        <BarChart
                          layout="vertical"
                          data={breakdown}
                          margin={{ left: 0, right: 24 }}
                        >
                          <CartesianGrid
                            horizontal={false}
                            stroke="var(--analytics-grid)"
                          />
                          <XAxis
                            type="number"
                            tick={tick}
                            tickFormatter={dollars}
                            axisLine={false}
                            tickLine={false}
                          />
                          <YAxis
                            type="category"
                            dataKey="name"
                            width={125}
                            tick={tick}
                            interval={0}
                            axisLine={false}
                            tickLine={false}
                          />
                          <ReferenceLine x={0} stroke="#71717a" />
                          <Tooltip
                            content={MoneyTooltip}
                            cursor={{ fill: 'rgba(113,113,122,.08)' }}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey="previous"
                            name={previous.label}
                            fill="#a1a1aa"
                            radius={3}
                            maxBarSize={16}
                          />
                          <Bar
                            isAnimationActive={false}
                            dataKey="current"
                            name={selected.label}
                            fill="#0ea5e9"
                            radius={3}
                            maxBarSize={16}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </>
                ) : (
                  <Empty>
                    No spending records in the selected or previous period.
                  </Empty>
                )}
              </>
            ) : null}
            {view === 3 ? (
              <>
                <div
                  className="mb-4 flex flex-wrap gap-2"
                  aria-label="Income detail"
                >
                  {[
                    'All types',
                    'Photography',
                    'Bartending',
                    ...(groups.some(
                      (group) =>
                        group.name === 'Other' &&
                        sources.some((source) => source.group === 'Other')
                    )
                      ? ['Other']
                      : [])
                  ].map((name) => (
                    <button
                      type="button"
                      key={name}
                      aria-pressed={incomeDetail === name}
                      onClick={() => setIncomeDetail(name)}
                      className={`${input} ${incomeDetail === name ? '!border-sky-500 !text-sky-600 dark:!text-sky-400' : ''}`}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <div className="grid items-center gap-6 md:grid-cols-2">
                  <div className="h-72">
                    {positiveTotal ? (
                      <ResponsiveContainer
                        initialDimension={{ width: 1, height: 1 }}
                      >
                        <PieChart>
                          <Pie
                            isAnimationActive={false}
                            data={positiveMix.map((source) => ({
                              ...source,
                              value: source.cents / 100
                            }))}
                            dataKey="value"
                            nameKey="name"
                            innerRadius="60%"
                            outerRadius="85%"
                            paddingAngle={3}
                          >
                            {positiveMix.map((source) => (
                              <Cell
                                key={source.name}
                                fill={
                                  incomeDetail === 'All types'
                                    ? GROUP_COLORS[source.name]
                                    : COLORS[
                                        mix.findIndex(
                                          (item) => item.name === source.name
                                        ) % COLORS.length
                                      ]
                                }
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(value) =>
                              formatCurrency(Math.round(Number(value) * 100))
                            }
                            contentStyle={{
                              background: 'var(--analytics-tooltip)',
                              borderColor: 'var(--analytics-grid)',
                              borderRadius: 12
                            }}
                          />
                          <text
                            x="50%"
                            y="46%"
                            textAnchor="middle"
                            fill="var(--analytics-text)"
                            fontSize={21}
                            fontWeight={600}
                          >
                            {formatCurrency(positiveTotal)}
                          </text>
                          <text
                            x="50%"
                            y="56%"
                            textAnchor="middle"
                            fill="#71717a"
                            fontSize={12}
                          >
                            {incomeDetail === 'All types'
                              ? mix.some((source) => source.cents < 0)
                                ? 'Positive sources'
                                : 'Total income'
                              : incomeDetail}
                          </text>
                        </PieChart>
                      </ResponsiveContainer>
                    ) : (
                      <Empty>No positive income for this selection.</Empty>
                    )}
                  </div>
                  <div className="space-y-3">
                    {mix.map((source, index) => (
                      <div
                        key={source.name}
                        className="flex justify-between gap-3 border-b border-zinc-100 pb-3 text-sm dark:border-zinc-800"
                      >
                        <span className="flex items-center gap-2 text-zinc-700 dark:text-zinc-200">
                          <span
                            className="h-2.5 w-2.5 rounded-sm"
                            style={{
                              background:
                                incomeDetail === 'All types'
                                  ? GROUP_COLORS[source.name]
                                  : COLORS[index % COLORS.length]
                            }}
                          />
                          {source.name}
                        </span>
                        <span className="text-right font-medium tabular-nums text-zinc-900 dark:text-zinc-100">
                          {formatCurrency(source.cents)}
                          <span className="ml-2 text-xs font-normal text-zinc-500">
                            {source.cents > 0 && positiveTotal
                              ? `${((source.cents / positiveTotal) * 100).toFixed(1)}%`
                              : ''}
                          </span>
                        </span>
                      </div>
                    ))}
                    <p className="text-xs text-zinc-500">
                      Recorded net income:{' '}
                      {formatCurrency(
                        sources.reduce((sum, source) => sum + source.cents, 0)
                      )}
                      . Nonpositive sources stay in the detail list and are
                      excluded from donut shares.
                    </p>
                  </div>
                </div>
                {incomeDetail === 'All types' && sources.length ? (
                  <details className="mt-4 text-xs text-zinc-600 dark:text-zinc-300">
                    <summary className="cursor-pointer py-2 font-medium">
                      All source amounts
                    </summary>
                    <div className="grid gap-2 py-2 sm:grid-cols-2">
                      {sources.map((source) => (
                        <div
                          key={`${source.group}:${source.source}`}
                          className="flex justify-between gap-4"
                        >
                          <span>
                            {source.source} · {source.group}
                          </span>
                          <strong>{formatCurrency(source.cents)}</strong>
                        </div>
                      ))}
                    </div>
                  </details>
                ) : null}
              </>
            ) : null}
            {view === 4 ? (
              <>
                {selected.hasRecords ? (
                  <>
                    <div className="mb-5 flex flex-wrap gap-6 text-xs text-zinc-500">
                      <span>
                        <span className="mr-2 inline-block h-2 w-2 rounded-sm bg-sky-500" />
                        Cumulative change:{' '}
                        <strong className="text-zinc-900 dark:text-zinc-100">
                          {formatCurrency(selected.net)}
                        </strong>
                      </span>
                      <span>
                        <span className="mr-2 inline-block h-2 w-2 rounded-sm bg-emerald-500" />
                        {period === 'year' ? 'Monthly' : 'Daily'} surplus
                      </span>
                      <span>
                        <span className="mr-2 inline-block h-2 w-2 rounded-sm bg-rose-500" />
                        {period === 'year' ? 'Monthly' : 'Daily'} deficit
                      </span>
                    </div>
                    <div className="h-80">
                      <ResponsiveContainer
                        initialDimension={{ width: 1, height: 1 }}
                      >
                        <ComposedChart
                          data={cashData}
                          margin={{ right: 16, top: 12 }}
                        >
                          <CartesianGrid
                            vertical={false}
                            stroke="var(--analytics-grid)"
                          />
                          <XAxis
                            dataKey="label"
                            tick={tick}
                            axisLine={false}
                            tickLine={false}
                            minTickGap={24}
                          />
                          <YAxis
                            tick={tick}
                            tickFormatter={dollars}
                            width={66}
                            axisLine={false}
                            tickLine={false}
                          />
                          <ReferenceLine y={0} stroke="#71717a" />
                          <Tooltip content={MoneyTooltip} />
                          <Bar
                            isAnimationActive={false}
                            dataKey="net"
                            name={
                              period === 'year' ? 'Monthly net' : 'Daily net'
                            }
                            radius={4}
                            maxBarSize={36}
                          >
                            {cashData.map((point) => (
                              <Cell
                                key={point.label}
                                fill={point.net >= 0 ? '#10b981' : '#f43f5e'}
                              />
                            ))}
                          </Bar>
                          <Line
                            isAnimationActive={false}
                            type="linear"
                            dataKey="cumulative"
                            name="Cumulative change"
                            stroke="#0ea5e9"
                            strokeWidth={3}
                            dot={false}
                          />
                        </ComposedChart>
                      </ResponsiveContainer>
                    </div>
                    <p className="mt-4 text-xs text-zinc-500">
                      {selected.label} net: {formatCurrency(selected.net)} ·{' '}
                      {selected.income > 0
                        ? `${((selected.net / selected.income) * 100).toFixed(1)}% of recorded income retained.`
                        : 'Retention rate unavailable without positive income.'}{' '}
                      Cumulative change starts at zero; it is not an account
                      balance or an after-tax savings estimate.
                    </p>
                  </>
                ) : (
                  <Empty>
                    No income or spending records in the selected period.
                  </Empty>
                )}
              </>
            ) : null}
            <p className="mt-5 border-t border-zinc-100 pt-3 text-[11px] text-zinc-500 dark:border-zinc-800">
              Selected {period}: {periodLabel}. All charts follow the page
              controls above. Comparisons use {previousPeriodLabel}. Empty dates
              mean no recorded activity; current and incompletely imported
              periods may be partial.
            </p>
          </section>
        )}
      </div>
      <span className="sr-only" aria-live="polite">
        {VIEWS[view]}, visualization {view + 1} of {VIEWS.length}
      </span>
    </div>
  )
}
