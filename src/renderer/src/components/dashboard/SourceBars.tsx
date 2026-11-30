import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import type { RankedList } from '../../lib/dashboardMetrics'
import { percentChange } from '../../lib/dashboardMetrics'
import { OTHER_COLOR } from '../../lib/categoryColors'
import { magnitudeColors, type MagnitudeHue } from '../../lib/magnitudeColors'
import { BASE_ROWS, STEP, expandLayout } from '../../lib/expandableRows'
import { formatCurrency } from '../../lib/currency'
import { EmptyNote } from './Panel'
import { formatShare, formatWhole } from './format'

type Swatch = { light: string; dark: string }

export interface Comparison {
  /** Net amount per label over the same span of the previous period. */
  previous: Map<string, number>
  /** "Oct", "last week", "2025". */
  label: string
  higherIsGood: boolean
}

function swatchStyle({ light, dark }: Swatch, width: number): CSSProperties {
  return { '--swatch-light': light, '--swatch-dark': dark, width: `${width}%` } as CSSProperties
}

function readStoredExtra(key: string | undefined): number {
  if (!key) return 0
  try {
    const value = Number(localStorage.getItem(key))
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

function ChangePill({ current, previous, comparison }: { current: number; previous: number; comparison: Comparison }): React.JSX.Element {
  const change = percentChange(current, previous)
  const rounded = change === null ? null : Math.round(change * 100)
  const tone =
    rounded === null || rounded === 0
      ? 'text-zinc-500 dark:text-zinc-400'
      : rounded > 0 === comparison.higherIsGood
        ? 'text-emerald-700 dark:text-emerald-400'
        : 'text-rose-600 dark:text-rose-400'
  const text = rounded === null ? `New vs ${comparison.label}` : rounded === 0 ? `Same as ${comparison.label}` : `${rounded > 0 ? '+' : ''}${rounded}% vs ${comparison.label}`
  return (
    <span
      className={`pointer-events-none absolute right-0 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-full border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium tabular-nums opacity-0 shadow-sm transition-opacity duration-150 group-hover:opacity-100 group-focus-visible:opacity-100 dark:border-zinc-700 dark:bg-zinc-900 ${tone}`}
    >
      {text}
    </span>
  )
}

function BarRow({
  label,
  cents,
  share,
  swatch,
  max,
  height,
  previous,
  comparison
}: {
  label: string
  cents: number
  share: number
  swatch: Swatch
  max: number
  height: number
  previous: number
  comparison?: Comparison
}): React.JSX.Element {
  const width = max > 0 ? Math.max(1.5, (cents / max) * 100) : 0
  const compact = height < 30
  const barHeight = Math.round(Math.max(6, Math.min(12, height * 0.34)))
  return (
    <li
      tabIndex={comparison ? 0 : undefined}
      className="group grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg px-2 outline-none transition-colors duration-150 hover:bg-zinc-50 focus-visible:bg-zinc-50 dark:hover:bg-zinc-800/40 dark:focus-visible:bg-zinc-800/40"
      style={{ height }}
      title={`${label}: ${formatCurrency(cents)}`}
    >
      <span className={`truncate text-zinc-700 dark:text-zinc-200 ${compact ? 'text-[13px]' : 'text-sm'}`}>{label}</span>
      <span className="relative flex items-center" style={{ height: barHeight }}>
        <span className="swatch block h-full rounded-r-[4px] bg-(--swatch)" style={swatchStyle(swatch, width)} aria-hidden />
        {comparison ? <ChangePill current={cents} previous={previous} comparison={comparison} /> : null}
      </span>
      <span className="flex items-baseline justify-end gap-2 tabular-nums">
        <span className={`font-medium text-zinc-900 dark:text-zinc-100 ${compact ? 'text-[13px]' : 'text-sm'}`}>{formatWhole(cents)}</span>
        <span className="w-9 text-right text-[11px] text-zinc-500 dark:text-zinc-400">{formatShare(share)}</span>
      </span>
    </li>
  )
}

/**
 * Ranked horizontal bars in one hue: each bar's depth follows its value as a share of the
 * largest row, so the top row is the deepest color. Rows past the visible count roll into
 * a gray "Other". With `expandStorageKey`, a handle under the list drags it open to show
 * more rows, which shrink to fit.
 */
export function SourceBars({
  ranked,
  hue,
  restNoun,
  emptyText,
  ariaLabel,
  comparison,
  expandStorageKey
}: {
  ranked: RankedList
  hue: MagnitudeHue
  restNoun: [singular: string, plural: string]
  emptyText: string
  ariaLabel: string
  comparison?: Comparison
  expandStorageKey?: string
}): React.JSX.Element {
  const [extra, setExtra] = useState(() => readStoredExtra(expandStorageKey))
  const [dragging, setDragging] = useState(false)
  const drag = useRef<{ startY: number; startExtra: number } | null>(null)

  useEffect(() => {
    if (!expandStorageKey || dragging) return
    try {
      localStorage.setItem(expandStorageKey, String(Math.round(extra)))
    } catch {
      /* preference only */
    }
  }, [expandStorageKey, extra, dragging])

  if (ranked.rows.length === 0) return <EmptyNote>{emptyText}</EmptyNote>

  const total = ranked.rows.length
  const layout = expandLayout(total, expandStorageKey ? extra : 0)
  const visibleRows = ranked.rows.slice(0, layout.visible)
  const hidden = ranked.rows.slice(layout.visible)
  const restCents = hidden.reduce((sum, row) => sum + row.cents, 0)
  const top = ranked.rows[0].cents
  const max = Math.max(top, restCents)
  const canExpand = Boolean(expandStorageKey) && layout.maxExtra > 0
  const clampedExtra = Math.min(extra, layout.maxExtra)
  const previousOf = (label: string): number => comparison?.previous.get(label) ?? 0
  const previousRest = hidden.reduce((sum, row) => sum + Math.max(0, previousOf(row.label)), 0)

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { startY: event.clientY, startExtra: clampedExtra }
    setDragging(true)
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (!drag.current) return
    setExtra(Math.min(layout.maxExtra, Math.max(0, drag.current.startExtra + event.clientY - drag.current.startY)))
  }
  const endDrag = (): void => {
    drag.current = null
    setDragging(false)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const next =
      event.key === 'ArrowDown' ? clampedExtra + STEP : event.key === 'ArrowUp' ? clampedExtra - STEP : event.key === 'Home' ? 0 : event.key === 'End' ? layout.maxExtra : null
    if (next === null) return
    event.preventDefault()
    setExtra(Math.min(layout.maxExtra, Math.max(0, next)))
  }

  return (
    <div className={dragging ? 'cursor-ns-resize select-none' : undefined}>
      <ul className="-mx-2" aria-label={ariaLabel}>
        {visibleRows.map((row) => (
          <BarRow
            key={row.label}
            label={row.label}
            cents={row.cents}
            share={row.share}
            swatch={magnitudeColors(hue, row.cents / top)}
            max={max}
            height={layout.rowHeight}
            previous={previousOf(row.label)}
            comparison={comparison}
          />
        ))}
        {layout.hasRest ? (
          <BarRow
            label={`Other (${hidden.length} ${hidden.length === 1 ? restNoun[0] : restNoun[1]})`}
            cents={restCents}
            share={ranked.positiveTotal > 0 ? restCents / ranked.positiveTotal : 0}
            swatch={OTHER_COLOR}
            max={max}
            height={layout.rowHeight}
            previous={previousRest}
            comparison={comparison}
          />
        ) : null}
      </ul>
      {canExpand ? (
        <div
          role="separator"
          aria-orientation="horizontal"
          aria-label={`Drag to show more ${restNoun[1]}`}
          aria-valuemin={BASE_ROWS}
          aria-valuemax={total}
          aria-valuenow={layout.visible}
          tabIndex={0}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endDrag}
          onPointerCancel={endDrag}
          onDoubleClick={() => setExtra(clampedExtra > 0 ? 0 : layout.maxExtra)}
          onKeyDown={onKeyDown}
          title="Drag to show more. Double-click to expand or collapse."
          className="group/handle -mb-3 mt-1 flex h-4 cursor-ns-resize touch-none items-center justify-center outline-none"
        >
          <span
            className={`h-1 rounded-full transition-[width,background-color] duration-150 ${
              dragging ? 'w-12 bg-zinc-400 dark:bg-zinc-500' : 'w-8 bg-zinc-200 group-hover/handle:w-12 group-hover/handle:bg-zinc-300 group-focus-visible/handle:bg-zinc-400 dark:bg-zinc-800 dark:group-hover/handle:bg-zinc-600'
            }`}
          />
        </div>
      ) : null}
    </div>
  )
}

