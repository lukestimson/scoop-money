import type { SpendingBreakdownMetrics } from '../../lib/spendingBreakdownMetrics'
import { BudgetMeter } from './BudgetMeter'
import { ChangePill } from './ChangePill'
import { NeedsWantsPie, type NeedsWantsPrevious } from './NeedsWantsPie'
import { formatShare, formatWhole } from './format'

export function BudgetCard({
  spend,
  budget,
  split,
  periodName,
  previousSpend,
  previousSplit
}: {
  spend: number
  budget: number
  split: SpendingBreakdownMetrics
  periodName: string
  /** Total spend over the same span last period, with its label. */
  previousSpend?: { amount: number; comparedTo: string }
  previousSplit?: NeedsWantsPrevious
}): React.JSX.Element {
  const remaining = budget - spend
  const over = budget > 0 && remaining < 0

  return (
    <div className="grid flex-1 gap-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] md:items-center">
      <div className={`min-w-0 ${previousSpend ? 'group relative rounded-md outline-none' : ''}`} tabIndex={previousSpend ? 0 : undefined}>
        {previousSpend ? (
          <ChangePill current={spend} previous={previousSpend.amount} comparedTo={previousSpend.comparedTo} higherIsGood={false} showAmount className="right-0 top-0" />
        ) : null}
        {budget > 0 ? (
          <>
            <div className="text-xs text-zinc-500 dark:text-zinc-400">{over ? 'Over budget by' : 'Left to spend'}</div>
            <div className={`mt-1 text-2xl font-semibold tracking-tight tabular-nums ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-50'}`}>
              {formatWhole(Math.abs(remaining))}
            </div>
            <div className="mt-4">
              <BudgetMeter spent={spend} budget={budget} label={`Spent of ${periodName} budget`} />
            </div>
            <div className="mt-2.5 flex justify-between gap-3 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
              <span>
                {formatWhole(spend)} of {formatWhole(budget)}
              </span>
              <span className={over ? 'font-medium text-rose-600 dark:text-rose-400' : undefined}>{formatShare(Math.max(0, spend / budget))} used</span>
            </div>
          </>
        ) : (
          <div className="text-sm text-zinc-500 dark:text-zinc-400">No budget is set for this period.</div>
        )}
      </div>

      <div className="min-w-0 border-t border-zinc-200/80 pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-6 dark:border-zinc-800">
        <h3 className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">Needs and wants</h3>
        <NeedsWantsPie split={split} previous={previousSplit} />
      </div>
    </div>
  )
}
