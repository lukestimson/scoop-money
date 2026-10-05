import type { PeriodSummary as Summary } from '../../lib/dashboardMetrics'
import { BudgetAidIndicators } from '../BudgetAidIndicators'
import type { BudgetAidFilter } from '../../lib/budget'
import { BudgetMeter } from './BudgetMeter'
import { formatShare, formatSignedWhole, formatWhole } from './format'

function plural(count: number, noun: string, pluralNoun = `${noun}s`): string {
  return `${count} ${count === 1 ? noun : pluralNoun}`
}

function statusLine(summary: Summary, daysLeft: number): { text: string; tone: 'good' | 'bad' | 'neutral' } {
  const left = daysLeft > 0 ? ` with ${plural(daysLeft, 'day')} left` : ''
  const delta = formatWhole(Math.abs(summary.paceDelta))
  switch (summary.status) {
    case 'no-budget':
      return { text: 'No budget is set for this period.', tone: 'neutral' }
    case 'not-started':
      return { text: 'This period has not started yet.', tone: 'neutral' }
    case 'over-budget':
      return { text: `Over budget by ${formatWhole(-summary.remaining)}${left}.`, tone: 'bad' }
    case 'over-pace':
      return { text: `${delta} ahead of budget pace${left}.`, tone: 'neutral' }
    case 'on-pace':
      return { text: `Right on budget pace${left}.`, tone: 'good' }
    case 'under-pace':
      return { text: `${delta} under budget pace${left}.`, tone: 'good' }
    case 'finished-over':
      return { text: `Finished ${formatWhole(-summary.remaining)} over budget.`, tone: 'bad' }
    case 'finished-under':
      return { text: `Finished ${formatWhole(summary.remaining)} under budget.`, tone: 'good' }
  }
}

function Stat({ label, value, detail, title }: { label: string; value: string; detail: string; title: string }): React.JSX.Element {
  return (
    <div className="min-w-0 px-5 first:pl-0 last:pr-0">
      <dt className="text-xs text-zinc-500 dark:text-zinc-400">{label}</dt>
      <dd className="mt-1 truncate text-xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-100" title={title}>
        {value}
      </dd>
      <dd className="mt-0.5 truncate text-xs text-zinc-500 dark:text-zinc-400">{detail}</dd>
    </div>
  )
}

export function PeriodSummary({
  summary,
  periodName,
  daysLeft,
  aidFilters
}: {
  summary: Summary
  periodName: string
  daysLeft: number
  aidFilters: Set<BudgetAidFilter>
}): React.JSX.Element {
  const status = statusLine(summary, daysLeft)
  const inProgress = summary.elapsed > 0 && summary.elapsed < 1
  const used = summary.budget > 0 ? summary.spend / summary.budget : 0

  return (
    <section aria-label={`Summary for ${periodName}`} className="grid gap-8 border-b border-zinc-200/80 pb-8 dark:border-zinc-800 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] xl:items-end">
      <div className="min-w-0">
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Net for {periodName}</p>
        <p
          className="mt-1 text-5xl font-semibold tracking-tight tabular-nums text-zinc-900 dark:text-zinc-50"
          title={`${(summary.net / 100).toFixed(2)}`}
        >
          {formatSignedWhole(summary.net)}
        </p>
        <p
          className={`mt-3 text-sm font-medium ${
            status.tone === 'good'
              ? 'text-emerald-700 dark:text-emerald-400'
              : status.tone === 'bad'
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-zinc-600 dark:text-zinc-300'
          }`}
        >
          {status.text}
        </p>
      </div>

      <div className="min-w-0">
        <dl className="grid grid-cols-3 divide-x divide-zinc-200/80 dark:divide-zinc-800">
          <Stat
            label="Income"
            value={formatWhole(summary.income)}
            detail={plural(summary.incomeCount, 'entry', 'entries')}
            title={`$${(summary.income / 100).toFixed(2)}`}
          />
          <Stat
            label="Spent"
            value={formatWhole(summary.spend)}
            detail={plural(summary.transactionCount, 'transaction')}
            title={`$${(summary.spend / 100).toFixed(2)}`}
          />
          <Stat
            label={summary.remaining < 0 ? 'Over budget' : 'Left to spend'}
            value={summary.budget > 0 ? formatWhole(Math.abs(summary.remaining)) : 'None'}
            detail={summary.budget > 0 ? `of ${formatWhole(summary.budget)} budget` : 'No budget set'}
            title={`$${(summary.remaining / 100).toFixed(2)}`}
          />
        </dl>
        {summary.budget > 0 ? (
          <div className="mt-5">
            <BudgetMeter spent={summary.spend} budget={summary.budget} pace={inProgress ? summary.elapsed : undefined} label={`Spent of ${periodName} budget`} />
            <div className="mt-2 flex items-center justify-between gap-4 text-xs text-zinc-500 dark:text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                {formatShare(Math.max(0, used))} of budget used
                <BudgetAidIndicators filters={aidFilters} />
              </span>
              {inProgress ? (
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-0.5 rounded-full bg-emerald-500 dark:bg-emerald-400" aria-hidden />
                  Pace for today: {formatWhole(summary.paceBudget)}
                </span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  )
}
