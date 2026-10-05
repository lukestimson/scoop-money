import { useId, useState } from 'react'
import type { CompositionItem } from '../lib/periodComposition'
import { buildPeriodComposition } from '../lib/periodComposition'
import { formatCurrency } from '../lib/currency'
import { resolveIncomeTypeColorHex } from '../lib/incomeTypeColors'

type Composition = ReturnType<typeof buildPeriodComposition>
const percentage = (share: number) =>
  share > 0 && share < 0.001
    ? '<0.1%'
    : `${(share * 100).toFixed(1).replace(/\.0$/, '')}%`

/** A period overview, deliberately independent of table filters and search. */
export function PeriodComposition({
  composition,
  kind,
  periodLabel,
  scopeNote
}: {
  composition: Composition
  kind: 'income' | 'spending'
  periodLabel: string
  scopeNote?: string
}) {
  const [expanded, setExpanded] = useState(false)
  const [hovered, setHovered] = useState<string | null>(null)
  const detailId = useId()
  const titleId = useId()
  const tooltipId = useId()
  const { items, total, hasOffsets } = composition
  const positive = items.filter((item) => item.cents > 0)
  const active = items.find((item) => item.label === hovered)
  const shown = expanded ? items : items.slice(0, 3)
  const isIncome = kind === 'income'
  const amountLabel = (item: CompositionItem) =>
    `${item.label}: ${formatCurrency(item.cents)}${item.share > 0 ? ` · ${percentage(item.share)}` : ' · Net offset'}`
  const color = (item: CompositionItem) =>
    isIncome ? resolveIncomeTypeColorHex(item.label) : undefined
  const tone = (item: CompositionItem) => {
    const index = positive.indexOf(item)
    return index % 3 === 0
      ? 'bg-zinc-600 dark:bg-zinc-300'
      : index % 3 === 1
        ? 'bg-zinc-400 dark:bg-zinc-500'
        : 'bg-zinc-300 dark:bg-zinc-600'
  }

  return (
    <section aria-labelledby={titleId} className="min-w-0 py-1">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h2
            id={titleId}
            className="text-xs font-semibold text-zinc-700 dark:text-zinc-200"
          >
            {isIncome ? 'Income mix' : 'Spending mix'}
          </h2>
          <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
            {periodLabel} · All {isIncome ? 'income' : 'transactions'}
          </span>
        </div>
        <span className="text-xs font-medium tabular-nums text-zinc-700 dark:text-zinc-200">
          {formatCurrency(total)}
        </span>
      </div>
      {positive.length ? (
        <div className="relative">
          <div
            className={`flex w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800 ${isIncome ? 'h-6' : 'h-3'}`}
            aria-label={`${isIncome ? 'Income' : 'Spending'} proportions`}
          >
            {positive.map((item) => (
              <span
                key={item.label}
                role="img"
                tabIndex={0}
                aria-label={amountLabel(item)}
                aria-describedby={
                  active?.label === item.label ? tooltipId : undefined
                }
                onMouseEnter={() => setHovered(item.label)}
                onMouseLeave={() => setHovered(null)}
                onFocus={() => setHovered(item.label)}
                onBlur={() => setHovered(null)}
                style={{
                  width: `${item.share * 100}%`,
                  backgroundColor: color(item)
                }}
                className={`block h-full shrink-0 border-r border-white/70 last:border-r-0 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-sky-500 dark:border-zinc-950/70 ${isIncome ? '' : tone(item)}`}
              />
            ))}
          </div>
          {active ? (
            <div
              id={tooltipId}
              role="tooltip"
              className="pointer-events-none absolute left-1/2 top-full z-30 mt-2 w-max max-w-full -translate-x-1/2 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 shadow-lg dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              {amountLabel(active)}
            </div>
          ) : null}
        </div>
      ) : (
        <div className="rounded-full bg-zinc-100 px-3 py-2 text-[11px] text-zinc-500 dark:bg-zinc-800 dark:text-zinc-400">
          {items.length
            ? `No positive net ${isIncome ? 'income' : 'spending'} to chart.`
            : `No recorded ${isIncome ? 'income' : 'spending'} in this period.`}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-zinc-600 dark:text-zinc-300">
          {items.slice(0, 3).map((item) => (
            <span
              key={item.label}
              className="inline-flex items-center gap-1.5"
              title={amountLabel(item)}
            >
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${isIncome ? '' : tone(item)}`}
                style={{ backgroundColor: color(item) }}
              />
              <span className="max-w-40 truncate">{item.label}</span>
              <span className="font-medium tabular-nums text-zinc-500 dark:text-zinc-400">
                {item.share > 0 ? percentage(item.share) : 'Offset'}
              </span>
            </span>
          ))}
        </div>
        {items.length ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={detailId}
            onClick={() => setExpanded((value) => !value)}
            className="shrink-0 rounded-full px-2 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
          >
            {expanded
              ? 'Hide breakdown ↑'
              : `${isIncome ? 'All types' : 'All categories'} (${items.length}) ↓`}
          </button>
        ) : null}
      </div>
      <div
        id={detailId}
        hidden={!expanded}
        style={{
          display: expanded ? 'grid' : 'none',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 280px), 1fr))'
        }}
        className="mt-3 grid gap-x-8 gap-y-2 rounded-lg bg-zinc-50 px-3 py-3 dark:bg-zinc-900/60"
      >
        {shown.map((item) => (
          <div key={item.label} className="min-w-0">
            <div className="flex items-baseline justify-between gap-3 text-xs">
              <span className="min-w-0 break-words text-zinc-700 dark:text-zinc-200">
                {item.label}
              </span>
              <span className="shrink-0 tabular-nums text-zinc-600 dark:text-zinc-300">
                {formatCurrency(item.cents)}
                <span className="ml-2 text-[10px] text-zinc-500">
                  {item.share > 0 ? percentage(item.share) : 'Offset'}
                </span>
              </span>
            </div>
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-zinc-200/60 dark:bg-zinc-800">
              <div
                className={`h-full rounded-full ${isIncome ? '' : 'bg-zinc-500 dark:bg-zinc-400'}`}
                style={{
                  width: `${item.share * 100}%`,
                  backgroundColor: color(item)
                }}
              />
            </div>
          </div>
        ))}
      </div>
      {hasOffsets || scopeNote ? (
        <p className="mt-2 text-[10px] leading-relaxed text-zinc-500 dark:text-zinc-400">
          {hasOffsets
            ? `Shares show positive net ${isIncome ? 'income types' : 'categories'}; negative offsets are listed separately and included in the total. `
            : ''}
          {scopeNote}
        </p>
      ) : null}
    </section>
  )
}
