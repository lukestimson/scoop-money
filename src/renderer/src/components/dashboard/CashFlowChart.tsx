import { useEffect, useState } from 'react'
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { CashFlowGranularity, CashFlowPoint } from '../../lib/dashboardMetrics'
import { formatCurrency } from '../../lib/currency'
import { formatAxis } from './format'

type Mode = 'running' | 'bucket'
const MODE_KEY = 'scoop_dashboard_cashflow_mode'

function storedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === 'bucket' ? 'bucket' : 'running'
  } catch {
    return 'running'
  }
}

const INCOME = 'var(--dashboard-income)'
const SPEND = 'var(--dashboard-ink)'
const PACE = 'var(--dashboard-muted)'

function Swatch({ color, dashed = false, label }: { color: string; dashed?: boolean; label: string }): React.JSX.Element {
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
      <svg width="16" height="6" aria-hidden>
        <line x1="1" y1="3" x2="15" y2="3" stroke={color} strokeWidth="2" strokeLinecap="round" strokeDasharray={dashed ? '3 3' : undefined} />
      </svg>
      {label}
    </span>
  )
}

function TooltipRow({ color, label, value }: { color: string; label: string; value: number | null | undefined }): React.JSX.Element | null {
  if (value === null || value === undefined) return null
  return (
    <div className="flex min-w-[10rem] items-center justify-between gap-4">
      <span className="inline-flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400">
        <span className="h-0.5 w-3 rounded-full" style={{ backgroundColor: color }} />
        {label}
      </span>
      <span className="font-medium tabular-nums text-zinc-900 dark:text-zinc-100">{formatCurrency(value)}</span>
    </div>
  )
}

function CashFlowTooltip({ active, payload, mode }: { active?: boolean; payload?: ReadonlyArray<{ payload?: CashFlowPoint }>; mode: Mode }): React.JSX.Element | null {
  const point = active ? payload?.[0]?.payload : undefined
  if (!point) return null
  return (
    <div className="space-y-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs shadow-[0_8px_24px_-12px_rgba(24,24,27,0.25)] dark:border-zinc-700 dark:bg-zinc-900">
      <div className="mb-1 font-medium text-zinc-900 dark:text-zinc-100">{point.title}</div>
      {mode === 'running' ? (
        <>
          <TooltipRow color={INCOME} label="Income to date" value={point.cumulativeIncome} />
          <TooltipRow color={SPEND} label="Spent to date" value={point.cumulativeSpend} />
          <TooltipRow color={PACE} label="Budget pace" value={point.pace} />
        </>
      ) : (
        <>
          <TooltipRow color={INCOME} label="Income" value={point.income} />
          <TooltipRow color={SPEND} label="Spent" value={point.spend} />
        </>
      )}
    </div>
  )
}

export function CashFlowChart({
  points,
  granularity,
  hasBudget
}: {
  points: CashFlowPoint[]
  granularity: CashFlowGranularity
  hasBudget: boolean
}): React.JSX.Element {
  const [mode, setMode] = useState<Mode>(storedMode)

  useEffect(() => {
    try {
      localStorage.setItem(MODE_KEY, mode)
    } catch {
      /* preference only */
    }
  }, [mode])

  const isEmpty = points.every((point) => point.income === 0 && point.spend === 0)
  const bucketLabel = granularity === 'day' ? 'By day' : 'By month'

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-4">
          <Swatch color={INCOME} label="Income" />
          <Swatch color={SPEND} label="Spent" />
          {mode === 'running' && hasBudget ? <Swatch color={PACE} dashed label="Budget pace" /> : null}
        </div>
        <div className="inline-flex rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800" role="group" aria-label="Cash flow view">
          {(
            [
              ['running', 'Running total'],
              ['bucket', bucketLabel]
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
              className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition-colors duration-150 ease-out ${
                mode === id
                  ? 'bg-white text-zinc-900 shadow-sm dark:bg-zinc-700 dark:text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative h-[260px] min-w-0">
        {isEmpty ? (
          <div className="absolute inset-0 z-10 flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
            No income or spending recorded in this period yet.
          </div>
        ) : null}
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={points} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2} barCategoryGap="22%">
            <CartesianGrid vertical={false} stroke="var(--analytics-grid)" strokeOpacity={0.7} />
            <XAxis dataKey="label" tick={{ fill: 'var(--dashboard-muted)', fontSize: 11 }} axisLine={false} tickLine={false} minTickGap={14} dy={6} />
            <YAxis tickFormatter={(value) => formatAxis(Number(value))} tick={{ fill: 'var(--dashboard-muted)', fontSize: 11 }} axisLine={false} tickLine={false} width={48} allowDecimals={false} />
            <Tooltip
              content={(props) => <CashFlowTooltip {...(props as unknown as { active?: boolean; payload?: ReadonlyArray<{ payload?: CashFlowPoint }> })} mode={mode} />}
              cursor={mode === 'running' ? { stroke: 'var(--dashboard-muted)', strokeDasharray: '3 3' } : { fill: 'var(--analytics-grid)', fillOpacity: 0.4 }}
            />
            {mode === 'running' ? (
              <>
                {hasBudget ? <Line type="linear" dataKey="pace" stroke={PACE} strokeWidth={1.5} strokeDasharray="4 4" dot={false} activeDot={false} isAnimationActive={false} /> : null}
                <Area type="monotone" dataKey="cumulativeIncome" stroke={INCOME} strokeWidth={2} fill={INCOME} fillOpacity={0.08} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} connectNulls={false} isAnimationActive={false} />
                <Line type="monotone" dataKey="cumulativeSpend" stroke={SPEND} strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 0, fill: SPEND }} connectNulls={false} isAnimationActive={false} />
              </>
            ) : (
              <>
                <Bar dataKey="income" fill={INCOME} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
                <Bar dataKey="spend" fill={SPEND} radius={[3, 3, 0, 0]} maxBarSize={14} isAnimationActive={false} />
              </>
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
