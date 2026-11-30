import type { CSSProperties } from 'react'
import type { RankedList } from '../../lib/dashboardMetrics'
import { OTHER_COLOR } from '../../lib/categoryColors'
import { magnitudeColors, type MagnitudeHue } from '../../lib/magnitudeColors'
import { formatCurrency } from '../../lib/currency'
import { EmptyNote } from './Panel'
import { formatShare, formatWhole } from './format'

type Swatch = { light: string; dark: string }

function swatchStyle({ light, dark }: Swatch, width: number): CSSProperties {
  return { '--swatch-light': light, '--swatch-dark': dark, width: `${width}%` } as CSSProperties
}

function BarRow({ label, cents, share, swatch, max, title }: { label: string; cents: number; share: number; swatch: Swatch; max: number; title: string }): React.JSX.Element {
  const width = max > 0 ? Math.max(1.5, (cents / max) * 100) : 0
  return (
    <li className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_auto] items-center gap-x-4 rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-zinc-50 dark:hover:bg-zinc-800/40" title={title}>
      <span className="truncate text-sm text-zinc-700 dark:text-zinc-200">{label}</span>
      <span className="flex h-3 items-center" aria-hidden>
        <span className="swatch block h-3 rounded-r-[4px] bg-(--swatch) motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out" style={swatchStyle(swatch, width)} />
      </span>
      <span className="flex items-baseline justify-end gap-2 tabular-nums">
        <span className="text-sm font-medium text-zinc-900 dark:text-zinc-100">{formatWhole(cents)}</span>
        <span className="w-9 text-right text-[11px] text-zinc-500 dark:text-zinc-400">{formatShare(share)}</span>
      </span>
    </li>
  )
}

/**
 * Ranked horizontal bars in one hue: each bar's depth follows its value as a share of the
 * largest row, so the top row is the deepest color. The rolled-up tail stays neutral gray.
 */
export function SourceBars({
  ranked,
  hue,
  restNoun,
  emptyText,
  ariaLabel
}: {
  ranked: RankedList
  hue: MagnitudeHue
  restNoun: [singular: string, plural: string]
  emptyText: string
  ariaLabel: string
}): React.JSX.Element {
  if (ranked.rows.length === 0) return <EmptyNote>{emptyText}</EmptyNote>
  const max = Math.max(...ranked.rows.map((row) => row.cents), ranked.rest?.cents ?? 0)
  const top = ranked.rows[0].cents

  return (
    <ul className="-mx-2 space-y-1" aria-label={ariaLabel}>
      {ranked.rows.map((row) => (
        <BarRow
          key={row.label}
          label={row.label}
          cents={row.cents}
          share={row.share}
          swatch={magnitudeColors(hue, row.cents / top)}
          max={max}
          title={`${row.label}: ${formatCurrency(row.cents)}`}
        />
      ))}
      {ranked.rest ? (
        <BarRow
          label={`Other (${ranked.rest.count} ${ranked.rest.count === 1 ? restNoun[0] : restNoun[1]})`}
          cents={ranked.rest.cents}
          share={ranked.rest.share}
          swatch={OTHER_COLOR}
          max={max}
          title={`Everything else: ${formatCurrency(ranked.rest.cents)}`}
        />
      ) : null}
    </ul>
  )
}
