/** Change against the same point last period, colored by whether the direction is good. */
export function PeriodChange({
  change,
  comparedTo,
  comparedTitle,
  higherIsGood
}: {
  change: number | null
  comparedTo: string
  comparedTitle: string
  higherIsGood: boolean
}): React.JSX.Element | null {
  if (change === null) return null
  const rounded = Math.round(change * 100)
  const tone =
    rounded === 0
      ? 'text-zinc-500 dark:text-zinc-400'
      : rounded > 0 === higherIsGood
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-rose-600 dark:text-rose-400'

  return (
    <div className={`mt-1 text-xs font-medium tabular-nums ${tone}`} title={comparedTitle}>
      {rounded === 0 ? 'Same as' : `${rounded > 0 ? '+' : ''}${rounded}% vs`} {comparedTo}
    </div>
  )
}
