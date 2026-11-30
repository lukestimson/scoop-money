import type { OverBudgetCategory } from '../../lib/dashboardMetrics'
import { ChangePill } from './ChangePill'
import { EmptyNote } from './Panel'
import { formatWhole } from './format'

export function AttentionList({
  overBudget,
  overBudgetLabel,
  previous,
  needsReview,
  onReview
}: {
  overBudget: OverBudgetCategory[]
  overBudgetLabel: string
  /** Spend per category over the same span last period, with its label. */
  previous?: { byCategory: Map<string, number>; comparedTo: string }
  needsReview: number
  onReview: () => void
}): React.JSX.Element {
  if (overBudget.length === 0 && needsReview === 0) {
    return <EmptyNote>Every category is within budget and every transaction has a category.</EmptyNote>
  }

  return (
    <div className="flex flex-1 flex-col gap-4">
      {overBudget.length > 0 ? (
        <div>
          <h3 className="mb-2 text-xs text-zinc-500 dark:text-zinc-400">{overBudgetLabel}</h3>
          <ul className="space-y-2">
            {overBudget.map((row) => (
              <li
                key={row.category}
                tabIndex={previous ? 0 : undefined}
                className={`flex items-baseline justify-between gap-3 text-sm ${previous ? 'group relative rounded-md outline-none' : ''}`}
              >
                {previous ? (
                  <ChangePill
                    current={row.spent}
                    previous={Math.max(0, previous.byCategory.get(row.category) ?? 0)}
                    comparedTo={previous.comparedTo}
                    higherIsGood={false}
                    showAmount
                    className="bottom-full right-0 mb-1"
                  />
                ) : null}
                <span className="min-w-0 truncate text-zinc-700 dark:text-zinc-200">{row.category}</span>
                <span className="shrink-0 text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
                  <span className="text-sm font-medium text-rose-600 dark:text-rose-400">{formatWhole(row.over)} over</span> {formatWhole(row.budget)} budget
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {needsReview > 0 ? (
        <div className={`flex items-center justify-between gap-3 ${overBudget.length > 0 ? 'border-t border-zinc-200/80 pt-4 dark:border-zinc-800' : ''}`}>
          <span className="text-sm text-zinc-700 dark:text-zinc-200">
            {needsReview} {needsReview === 1 ? 'transaction needs' : 'transactions need'} a category
          </span>
          <button
            type="button"
            onClick={onReview}
            className="shrink-0 rounded-full bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white transition-colors duration-150 hover:bg-zinc-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 active:scale-[0.97] dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-300"
          >
            Review
          </button>
        </div>
      ) : null}
    </div>
  )
}
