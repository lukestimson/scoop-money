import type { SpendingBreakdownMetrics } from '../../lib/spendingBreakdownMetrics'
import { formatCurrency } from '../../lib/currency'
import { formatShare, formatWhole } from './format'

const SIZE = 120
const R = SIZE / 2

/** Same hues as the Needs and Wants filters on the Budget page. */
const SLICES = {
  needs: { label: 'Needs', fill: 'fill-emerald-500 dark:fill-emerald-400', swatch: 'bg-emerald-500 dark:bg-emerald-400' },
  wants: { label: 'Wants', fill: 'fill-violet-500 dark:fill-violet-400', swatch: 'bg-violet-500 dark:bg-violet-400' }
} as const

function slicePath(startAngle: number, endAngle: number): string {
  const point = (angle: number): string => `${R + R * Math.sin(angle)} ${R - R * Math.cos(angle)}`
  const largeArc = endAngle - startAngle > Math.PI ? 1 : 0
  return `M ${R} ${R} L ${point(startAngle)} A ${R} ${R} 0 ${largeArc} 1 ${point(endAngle)} Z`
}

function LegendRow({ slice, spent, budget, share }: { slice: (typeof SLICES)[keyof typeof SLICES]; spent: number; budget: number; share: number }): React.JSX.Element {
  const over = budget > 0 && spent > budget
  return (
    <div className="min-w-0">
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${slice.swatch}`} aria-hidden />
          {slice.label}
        </span>
        <span className="text-[11px] tabular-nums text-zinc-500 dark:text-zinc-400">{formatShare(share)}</span>
      </div>
      <div className="mt-0.5 pl-[18px] text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
        <span className={`text-sm font-medium ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{formatWhole(spent)}</span>
        {budget > 0 ? ` of ${formatWhole(budget)}` : ''}
        {over ? <span className="text-rose-600 dark:text-rose-400"> (over)</span> : null}
      </div>
    </div>
  )
}

/** Two-slice pie of this period's spending split into needs and wants. */
export function NeedsWantsPie({ split }: { split: SpendingBreakdownMetrics }): React.JSX.Element {
  const needs = Math.max(0, split.needsSpent)
  const wants = Math.max(0, split.wantsSpent)
  const total = needs + wants
  const needsShare = total > 0 ? needs / total : 0
  const wantsShare = total > 0 ? wants / total : 0
  const needsEnd = needsShare * Math.PI * 2

  return (
    <div className="flex items-center gap-5">
      <svg
        width={SIZE}
        height={SIZE}
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={total > 0 ? `Needs ${formatCurrency(needs)}, wants ${formatCurrency(wants)}` : 'No spending yet'}
        className="shrink-0"
      >
        {total === 0 ? (
          <circle cx={R} cy={R} r={R} className="fill-zinc-100 dark:fill-zinc-800" />
        ) : needsShare === 1 || wantsShare === 1 ? (
          <circle cx={R} cy={R} r={R} className={needsShare === 1 ? SLICES.needs.fill : SLICES.wants.fill} />
        ) : (
          // A 2px surface-colored stroke keeps the two slices visibly apart.
          <g className="stroke-white dark:stroke-[#121214]" strokeWidth={2} strokeLinejoin="round">
            <path d={slicePath(0, needsEnd)} className={SLICES.needs.fill}>
              <title>{`Needs: ${formatCurrency(needs)}`}</title>
            </path>
            <path d={slicePath(needsEnd, Math.PI * 2)} className={SLICES.wants.fill}>
              <title>{`Wants: ${formatCurrency(wants)}`}</title>
            </path>
          </g>
        )}
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-4">
        <LegendRow slice={SLICES.needs} spent={needs} budget={split.needsBudget} share={needsShare} />
        <LegendRow slice={SLICES.wants} spent={wants} budget={split.wantsBudget} share={wantsShare} />
      </div>
    </div>
  )
}
