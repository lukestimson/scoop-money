import type { SpendingBreakdownMetrics } from '../../lib/spendingBreakdownMetrics'
import { BudgetMeter } from './BudgetMeter'
import { NeedsWantsPie } from './NeedsWantsPie'
import { formatShare, formatWhole } from './format'

export function BudgetCard({
  spend,
  budget,
  split,
  periodName
}: {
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

      <div className="border-t border-zinc-200/80 pt-5 dark:border-zinc-800">
        <h3 className="mb-4 text-xs text-zinc-500 dark:text-zinc-400">Needs and wants</h3>
        <NeedsWantsPie split={split} />
      </div>
    </div>
  )
}
