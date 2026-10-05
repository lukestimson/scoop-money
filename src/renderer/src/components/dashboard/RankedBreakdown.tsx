import type { RankedList } from '../../lib/dashboardMetrics'
import { EmptyNote } from './Panel'
import { formatShare, formatWhole } from './format'

/** Ranked amounts with bars scaled to the largest row, so small differences stay visible. */
export function RankedBreakdown({
  ranked,
  colorFor,
  restNoun,
  emptyText
}: {
  ranked: RankedList
  colorFor?: (label: string) => string
  restNoun: [singular: string, plural: string]
  emptyText: string
}): React.JSX.Element {
  if (ranked.rows.length === 0) return <EmptyNote>{emptyText}</EmptyNote>
  const max = ranked.rows[0].cents

  return (
    <div className="flex flex-1 flex-col">
      <ul className="space-y-3.5">
        {ranked.rows.map((row) => {
          const color = colorFor?.(row.label)
          return (
            <li key={row.label} className="min-w-0">
              <div className="flex items-baseline justify-between gap-3 text-sm">
                <span className="min-w-0 truncate text-zinc-700 dark:text-zinc-200" title={row.label}>
                  {row.label}
                </span>
                <span className="shrink-0 tabular-nums">
                  <span className="font-medium text-zinc-900 dark:text-zinc-100">{formatWhole(row.cents)}</span>
                  <span className="ml-2 inline-block w-8 text-right text-[11px] text-zinc-500 dark:text-zinc-400">{formatShare(row.share)}</span>
                </span>
              </div>
              <div
                className={`mt-1.5 h-1.5 rounded-full motion-safe:transition-[width] motion-safe:duration-300 ${color ? '' : 'bg-zinc-700 dark:bg-zinc-300'}`}
                style={{ width: `${Math.max(2, (row.cents / max) * 100)}%`, backgroundColor: color }}
                aria-hidden
              />
            </li>
          )
        })}
      </ul>
      {ranked.rest ? (
        <div className="mt-auto flex items-baseline justify-between gap-3 pt-4 text-xs text-zinc-500 dark:text-zinc-400">
          <span>
            {ranked.rest.count} more {ranked.rest.count === 1 ? restNoun[0] : restNoun[1]}
          </span>
          <span className="tabular-nums">{formatWhole(ranked.rest.cents)}</span>
        </div>
      ) : null}
    </div>
  )
}
