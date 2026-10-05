/** Spend against a budget, with an optional tick where an even spender would be today. */
export function BudgetMeter({
  spent,
  budget,
  pace,
  label,
  size = 'md'
}: {
  spent: number
  budget: number
  /** 0..1 share of the period elapsed; omitted when the period is not in progress. */
  pace?: number
  label: string
  size?: 'sm' | 'md'
}): React.JSX.Element {
  const ratio = budget > 0 ? Math.max(0, spent / budget) : 0
  const over = budget > 0 && spent > budget
  const height = size === 'md' ? 'h-2.5' : 'h-1.5'

  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={budget > 0 ? Math.round(budget / 100) : 0}
      aria-valuenow={Math.round(Math.max(0, spent) / 100)}
      className={`relative w-full rounded-full bg-zinc-100 dark:bg-zinc-800 ${height}`}
    >
      <div
        className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out ${
          over ? 'bg-rose-500 dark:bg-rose-400' : 'bg-zinc-800 dark:bg-zinc-200'
        }`}
        style={{ width: `${Math.min(1, ratio) * 100}%` }}
      />
      {pace !== undefined && pace > 0 && pace < 1 ? (
        <div
          className="absolute -top-1 -bottom-1 w-0.5 -translate-x-1/2 rounded-full bg-emerald-500 ring-2 ring-white dark:bg-emerald-400 dark:ring-zinc-950"
          style={{ left: `${pace * 100}%` }}
          title="Budget pace for today"
          aria-hidden
        />
      ) : null}
    </div>
  )
}
