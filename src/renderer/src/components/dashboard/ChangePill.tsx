import { percentChange } from '../../lib/dashboardMetrics'
import { formatWhole } from './format'

/**
 * Hover/focus pill comparing an amount with the same point last period. The parent must
 * be `relative` and carry the `group` class; `className` positions the pill.
 */
export function ChangePill({
  current,
  previous,
  comparedTo,
  higherIsGood,
  showAmount = false,
  className = 'right-0 top-1/2 -translate-y-1/2'
}: {
  current: number
  previous: number
  comparedTo: string
  higherIsGood: boolean
  /** Also show last period's dollar amount, e.g. "+13% vs Oct ($1,950)". */
  showAmount?: boolean
  className?: string
}): React.JSX.Element {
  const change = percentChange(current, previous)
  const rounded = change === null ? null : Math.round(change * 100)
  const tone =
    rounded === null || rounded === 0
      ? 'text-zinc-500 dark:text-zinc-400'
      : rounded > 0 === higherIsGood
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-rose-600 dark:text-rose-400'
  const amount = showAmount ? ` (${formatWhole(Math.max(0, previous))})` : ''
  const text =
    rounded === null
      ? showAmount
        ? `$0 in ${comparedTo}`
        : `New vs ${comparedTo}`
      : rounded === 0
        ? `Same as ${comparedTo}${amount}`
        : `${rounded > 0 ? '+' : ''}${rounded}% vs ${comparedTo}${amount}`

  return (
    <span
      className={`pointer-events-none absolute z-10 whitespace-nowrap rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 dark:border-zinc-700 dark:bg-zinc-900 ${tone} ${className}`}
    >
      {text}
    </span>
  )
}
