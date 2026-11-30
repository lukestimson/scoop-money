import { budgetMeterScale } from '../../lib/dashboardMetrics'

/** Spend against a budget: ink up to the budget line, rose for anything beyond it. */
export function BudgetMeter({ spent, budget, label }: { spent: number; budget: number; label: string }): React.JSX.Element {
  const { budgetPos, withinPos, overPos } = budgetMeterScale(spent, budget)
  const over = overPos > 0

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={budget > 0 ? Math.round(budget / 100) : 0}
      aria-valuenow={Math.round(Math.max(0, spent) / 100)}
      className="relative h-2.5 w-full"
    >
      {/* Track: solid up to the budget line, faint headroom after it. */}
      <div className="absolute inset-y-0 left-0 rounded-l-full bg-zinc-100 dark:bg-zinc-800" style={{ width: `${budgetPos}%` }} />
      <div className="absolute inset-y-0 right-0 rounded-r-full bg-zinc-100/40 dark:bg-zinc-800/40" style={{ left: `${budgetPos}%` }} />
      <div
        className={`absolute inset-y-0 left-0 bg-zinc-800 motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out dark:bg-zinc-200 ${over ? 'rounded-l-full' : 'rounded-full'}`}
        style={{ width: `${withinPos}%` }}
      />
      {over ? (
        <div
          className="absolute inset-y-0 rounded-r-full bg-rose-500 motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out dark:bg-rose-400"
          style={{ left: `${budgetPos}%`, width: `${overPos}%` }}
        />
      ) : null}
      <div
        className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-zinc-400 ring-2 ring-white dark:bg-zinc-500 dark:ring-zinc-900"
        style={{ left: `${budgetPos}%` }}
        title="Budget"
        aria-hidden
      />
    </div>
  )
}
