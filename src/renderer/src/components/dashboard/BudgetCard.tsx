import type { SpendingBreakdownMetrics } from '../../lib/spendingBreakdownMetrics'
import { BudgetMeter } from './BudgetMeter'
import { formatShare, formatSignedWhole, formatWhole } from './format'

function SplitRow({ label, spent, budget }: { label: string; spent: number; budget: number }): React.JSX.Element {
  const over = budget > 0 && spent > budget
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3">
        <span className="text-sm text-zinc-700 dark:text-zinc-200">{label}</span>
        <span className="text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
          <span className={`text-sm font-medium ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{formatWhole(spent)}</span>
          {budget > 0 ? ` of ${formatWhole(budget)}` : ' spent'}
        </span>
      </div>
      {budget > 0 ? <BudgetMeter spent={spent} budget={budget} label={`${label} spent of budget`} size="sm" /> : null}
    </div>
  )
}

export function BudgetCard({
  net,
  spend,
  budget,
  split,
  periodName
}: {
  net: number
  spend: number
  budget: number
  split: SpendingBreakdownMetrics
  periodName: string
}): React.JSX.Element {
  const remaining = budget - spend
  const over = budget > 0 && remaining < 0

  return (
    <div className="flex flex-1 flex-col gap-6">
      <div>
        <div className="text-xs text-zinc-500 dark:text-zinc-400">Net for {periodName}</div>
        <div className="mt-1 text-3xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50" title={`$${(net / 100).toFixed(2)}`}>
          {formatSignedWhole(net)}
        </div>
      </div>

      <div className="border-t border-zinc-200/80 pt-5 dark:border-zinc-800">
        {budget > 0 ? (
          <>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{over ? 'Over budget by' : 'Left to spend'}</div>
            <div className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-50'}`}>
              {formatWhole(Math.abs(remaining))}
            </div>
            <div className="mt-3">
              <BudgetMeter spent={spend} budget={budget} label={`Spent of ${periodName} budget`} />
            </div>
            <div className="mt-2 flex justify-between gap-3 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              <span>
                {formatWhole(spend)} of {formatWhole(budget)}
              </span>
              <span>{formatShare(Math.max(0, spend / budget))} used</span>
            </div>
          </>
        ) : (
          <div className="text-sm text-zinc-500 dark:text-zinc-400">No budget is set for this period.</div>
        )}
      </div>

      <div className="space-y-4 border-t border-zinc-200/80 pt-5 dark:border-zinc-800">
        <SplitRow label="Needs" spent={split.needsSpent} budget={split.needsBudget} />
        <SplitRow label="Wants" spent={split.wantsSpent} budget={split.wantsBudget} />
      </div>
    </div>
  )
}
