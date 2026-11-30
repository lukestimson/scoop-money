import { formatWhole } from './format'

/** A chart header's total with its change against the same point last period. */
export function PeriodTotal({
  cents,
  change,
  comparedTo,
  comparedTitle,
  higherIsGood
}: {
  cents: number
  change: number | null
  comparedTo: string
  comparedTitle: string
  higherIsGood: boolean
}): React.JSX.Element {
  const rounded = change === null ? null : Math.round(change * 100)
  const tone =
    rounded === null || rounded === 0
      ? 'text-zinc-500 dark:text-zinc-400'
      : rounded > 0 === higherIsGood
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-rose-600 dark:text-rose-400'

  return (
    <div className="flex items-baseline gap-2.5">
      <span className="text-xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100">{formatWhole(cents)}</span>
      {rounded !== null ? (
        <span className={`text-xs font-medium tabular-nums ${tone}`} title={comparedTitle}>
          {rounded === 0 ? 'Same as' : `${rounded > 0 ? '+' : ''}${rounded}% vs`} {comparedTo}
        </span>
      ) : null}
    </div>
  )
}
