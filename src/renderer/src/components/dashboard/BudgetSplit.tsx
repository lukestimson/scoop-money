import type { SpendingBreakdownMetrics } from '../../lib/spendingBreakdownMetrics'
import { BudgetMeter } from './BudgetMeter'
import { formatShare, formatWhole } from './format'

function SplitRow({ label, spent, budget, pace }: { label: string; spent: number; budget: number; pace?: number }): React.JSX.Element {
  const over = budget > 0 && spent > budget
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <span className="text-sm font-medium text-zinc-800 dark:text-zinc-200">{label}</span>
        <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          <span className={`text-sm font-semibold ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{formatWhole(spent)}</span>
          {budget > 0 ? ` of ${formatWhole(budget)}` : ' spent'}
        </span>
      </div>
      {budget > 0 ? (
        <>
          <BudgetMeter spent={spent} budget={budget} pace={pace} label={`${label} spent of budget`} size="sm" />
          <div className={`mt-1.5 text-[11px] tabular-nums ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
            {over ? `${formatWhole(spent - budget)} over` : `${formatShare(spent / budget)} used, ${formatWhole(budget - spent)} left`}
          </div>
        </>
      ) : (
        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">No {label.toLowerCase()} budget set</div>
      )}
    </div>
  )
}

export function BudgetSplit({
  metrics,
  pace,
  remaining,
  daysLeft
}: {
  metrics: SpendingBreakdownMetrics
  pace?: number
  remaining: number
  daysLeft: number
}): React.JSX.Element {
  const perDay = daysLeft > 0 && remaining > 0 ? remaining / daysLeft : null

  return (
    <div className="flex flex-1 flex-col">
      <div className="space-y-6">
        <SplitRow label="Needs" spent={metrics.needsSpent} budget={metrics.needsBudget} pace={pace} />
        <SplitRow label="Wants" spent={metrics.wantsSpent} budget={metrics.wantsBudget} pace={pace} />
      </div>
      {perDay !== null ? (
        <div className="mt-auto border-t border-zinc-200/80 pt-4 dark:border-zinc-800">
          <div className="text-xs text-zinc-500 dark:text-zinc-400">Daily allowance for the rest of the period</div>
          <div className="mt-1 text-2xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">
            {formatWhole(perDay)}
            <span className="ml-1 text-sm font-normal text-zinc-500 dark:text-zinc-400">/ day</span>
          </div>
        </div>
      ) : null}
    </div>
  )
}
