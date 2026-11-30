import { useId } from 'react'
import type { SpendingBreakdownMetrics } from '../../lib/spendingBreakdownMetrics'
import { PIE_OVERFLOW_CAP, pieFillRadius } from '../../lib/dashboardMetrics'
import { formatCurrency } from '../../lib/currency'
import { ChangePill } from './ChangePill'
import { formatShare, formatWhole } from './format'

export interface NeedsWantsPrevious {
  needs: number
  wants: number
  /** "Oct", "last week", "2025". */
  comparedTo: string
}

const R = 50
/** Smallest visible spill past the edge, so a slight overspend still shows. */
const MIN_OVERFLOW = 5
/** Width of the empty gaps at the budget edge and between slices. */
const GAP = 2
const EDGE = Math.ceil(R * PIE_OVERFLOW_CAP) + 2
const SIZE = EDGE * 2

/** Needs are blue and wants orange. Pale = budget left, base = spent within budget, deep hatch = over budget. */
const TONES = {
  needs: {
    label: 'Needs',
    pale: 'fill-[#c4dcf8] dark:fill-[#1d3a5e]',
    base: 'fill-[#2a78d6] dark:fill-[#3987e5]',
    hatchBack: 'fill-[#104281] dark:fill-[#0f3566]',
    hatchStripe: 'fill-[#4f8fe0] dark:fill-[#7cb2f2]',
    swatch: 'bg-[#2a78d6] dark:bg-[#3987e5]'
  },
  wants: {
    label: 'Wants',
    pale: 'fill-[#f9d2bf] dark:fill-[#4a2616]',
    base: 'fill-[#eb6834] dark:fill-[#d95926]',
    hatchBack: 'fill-[#9a3a12] dark:fill-[#7a2c0c]',
    hatchStripe: 'fill-[#e08a62] dark:fill-[#f39a70]',
    swatch: 'bg-[#eb6834] dark:bg-[#d95926]'
  }
} as const

type Tone = (typeof TONES)[keyof typeof TONES]

function point(radius: number, angle: number): string {
  return `${radius * Math.sin(angle)} ${-radius * Math.cos(angle)}`
}

/** A wedge from the center, or a ring segment when `inner` is above zero. */
function wedgePath(inner: number, outer: number, start: number, end: number): string {
  if (end - start >= Math.PI * 2 - 1e-6) {
    const full = `M 0 ${-outer} A ${outer} ${outer} 0 1 1 0 ${outer} A ${outer} ${outer} 0 1 1 0 ${-outer} Z`
    return inner > 0 ? `${full} M 0 ${-inner} A ${inner} ${inner} 0 1 0 0 ${inner} A ${inner} ${inner} 0 1 0 0 ${-inner} Z` : full
  }
  const large = end - start > Math.PI ? 1 : 0
  const outerArc = `${point(outer, start)} A ${outer} ${outer} 0 ${large} 1 ${point(outer, end)}`
  if (inner <= 0) return `M 0 0 L ${outerArc} Z`
  return `M ${point(inner, start)} L ${outerArc} L ${point(inner, end)} A ${inner} ${inner} 0 ${large} 0 ${point(inner, start)} Z`
}

/** Radius a slice's spending reaches, with a minimum visible spill when over budget. */
function sliceRadius(spent: number, budget: number): number {
  const radius = pieFillRadius(spent, budget) * R
  return radius > R ? Math.max(radius, R + MIN_OVERFLOW) : radius
}

function Slice({ tone, spent, budget, start, end, hatchId }: { tone: Tone; spent: number; budget: number; start: number; end: number; hatchId: string }): React.JSX.Element {
  const fill = sliceRadius(spent, budget)
  const over = fill > R
  const summary = `${tone.label}: ${formatCurrency(spent)}${budget > 0 ? ` of ${formatCurrency(budget)}` : ''}`
  return (
    <g>
      <title>{summary}</title>
      <path d={wedgePath(0, R, start, end)} className={over ? tone.base : tone.pale} />
      {!over && fill > 0 ? <path d={wedgePath(0, fill, start, end)} className={tone.base} /> : null}
      {over ? <path d={wedgePath(R, fill, start, end)} fill={`url(#${hatchId})`} /> : null}
    </g>
  )
}

function LegendRow({ tone, spent, budget, previous, comparedTo }: { tone: Tone; spent: number; budget: number; previous?: number; comparedTo?: string }): React.JSX.Element {
  const over = budget > 0 && spent > budget
  const compare = previous !== undefined && comparedTo !== undefined
  return (
    <div className={`min-w-0 ${compare ? 'group relative rounded-md outline-none' : ''}`} tabIndex={compare ? 0 : undefined}>
      {compare ? <ChangePill current={spent} previous={previous} comparedTo={comparedTo} higherIsGood={false} showAmount className="bottom-full right-0 mb-1" /> : null}
      <div className="flex items-center justify-between gap-3">
        <span className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-200">
          <span className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${tone.swatch}`} aria-hidden />
          {tone.label}
        </span>
        {budget > 0 ? (
          <span className={`whitespace-nowrap text-[11px] tabular-nums ${over ? 'font-medium text-rose-600 dark:text-rose-400' : 'text-zinc-500 dark:text-zinc-400'}`}>
            {formatShare(spent / budget)}
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 truncate pl-[18px] text-xs tabular-nums text-zinc-500 dark:text-zinc-400">
        <span className={`text-sm font-medium ${over ? 'text-rose-600 dark:text-rose-400' : 'text-zinc-900 dark:text-zinc-100'}`}>{formatWhole(spent)}</span>
        {budget > 0 ? ` of ${formatWhole(budget)}` : ''}
      </div>
      {over ? <div className="truncate pl-[18px] text-[11px] tabular-nums text-rose-600 dark:text-rose-400">{formatWhole(spent - budget)} over</div> : null}
    </div>
  )
}

/**
 * One pie split by the needs and wants budgets. Each slice fills from the center by area
 * as money is spent, leaving a pale band of budget left; overspending spills past the
 * pie's edge in a dark hatch. Without budgets the slices fall back to the spending split.
 */
export function NeedsWantsPie({ split, previous }: { split: SpendingBreakdownMetrics; previous?: NeedsWantsPrevious }): React.JSX.Element {
  const idBase = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  const needs = Math.max(0, split.needsSpent)
  const wants = Math.max(0, split.wantsSpent)
  const hasBudget = split.needsBudget + split.wantsBudget > 0
  const needsWeight = hasBudget ? split.needsBudget : needs
  const wantsWeight = hasBudget ? split.wantsBudget : wants
  const total = needsWeight + wantsWeight
  const needsEnd = total > 0 ? (needsWeight / total) * Math.PI * 2 : 0
  // Divider gaps stop at the edge unless both slices spill, where they keep the two spills apart.
  const dividerLength = Math.max(
    R,
    Math.min(sliceRadius(needs, hasBudget ? split.needsBudget : needs), sliceRadius(wants, hasBudget ? split.wantsBudget : wants))
  )

  return (
    <div className="flex items-center gap-4">
      <svg width={SIZE} height={SIZE} viewBox={`${-EDGE} ${-EDGE} ${SIZE} ${SIZE}`} className="shrink-0 overflow-visible" role="img" aria-label={`Needs ${formatCurrency(needs)}, wants ${formatCurrency(wants)}`}>
        <defs>
          {(['needs', 'wants'] as const).map((key) => (
            <pattern key={key} id={`${idBase}-${key}`} width="4" height="4" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="4" height="4" className={TONES[key].hatchBack} />
              <rect width="1.5" height="4" className={TONES[key].hatchStripe} />
            </pattern>
          ))}
          {/* Gaps cut out of the pie: around the budget edge and between needs and wants. */}
          <mask id={`${idBase}-gaps`} maskUnits="userSpaceOnUse" x={-EDGE} y={-EDGE} width={SIZE} height={SIZE}>
            <rect x={-EDGE} y={-EDGE} width={SIZE} height={SIZE} fill="white" />
            <circle r={R} fill="none" stroke="black" strokeWidth={GAP} />
            {needsWeight > 0 && wantsWeight > 0
              ? [0, needsEnd].map((angle) => (
                  <line key={angle} x1={0} y1={0} x2={dividerLength * Math.sin(angle)} y2={-dividerLength * Math.cos(angle)} stroke="black" strokeWidth={GAP} />
                ))
              : null}
          </mask>
        </defs>
        {total === 0 ? (
          <circle r={R} className="fill-zinc-100 dark:fill-zinc-800" />
        ) : (
          <g mask={`url(#${idBase}-gaps)`}>
            {needsWeight > 0 ? (
              <Slice tone={TONES.needs} spent={needs} budget={hasBudget ? split.needsBudget : needs} start={0} end={needsEnd} hatchId={`${idBase}-needs`} />
            ) : null}
            {wantsWeight > 0 ? (
              <Slice tone={TONES.wants} spent={wants} budget={hasBudget ? split.wantsBudget : wants} start={needsEnd} end={Math.PI * 2} hatchId={`${idBase}-wants`} />
            ) : null}
          </g>
        )}
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-3">
        <LegendRow tone={TONES.needs} spent={needs} budget={split.needsBudget} previous={previous?.needs} comparedTo={previous?.comparedTo} />
        <LegendRow tone={TONES.wants} spent={wants} budget={split.wantsBudget} previous={previous?.wants} comparedTo={previous?.comparedTo} />
      </div>
    </div>
  )
}
