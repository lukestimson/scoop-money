/** Spend against a budget. Turns rose once spend passes the budget. */
export function BudgetMeter({
  spent,
  budget,
  label,
  size = 'md'
}: {
  spent: number
  budget: number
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
      className={`w-full rounded-full bg-zinc-100 dark:bg-zinc-800 ${height}`}
    >
      <div
        className={`h-full rounded-full motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out ${
          over ? 'bg-rose-500 dark:bg-rose-400' : 'bg-zinc-800 dark:bg-zinc-200'
        }`}
        style={{ width: `${Math.min(1, ratio) * 100}%` }}
      />
    </div>
  )
}
