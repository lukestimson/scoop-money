import { format } from 'date-fns'
import type { Transaction } from '../../../../types/money'
import { formatCurrency } from '../../lib/currency'
import { EmptyNote } from './Panel'

export function RecentActivity({ transactions }: { transactions: Transaction[] }): React.JSX.Element {
  if (transactions.length === 0) return <EmptyNote>No transactions in this period.</EmptyNote>

  return (
    <ul className="-mx-2 flex-1">
      {transactions.map((tx) => {
        const isOffset = tx.amount > 0
        return (
          <li key={tx.id} className="flex items-center justify-between gap-3 rounded-lg px-2 py-2 transition-colors duration-150 hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
            <div className="min-w-0">
              <div className="truncate text-sm text-zinc-800 dark:text-zinc-200" title={tx.description}>
                {tx.description || 'Untitled'}
              </div>
              <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                {format(new Date(tx.date * 1000), 'MMM d')}
                {tx.mapped_category ? `, ${tx.mapped_category}` : ''}
              </div>
            </div>
            <div className={`shrink-0 text-sm font-medium tabular-nums ${isOffset ? 'text-emerald-700 dark:text-emerald-400' : 'text-zinc-900 dark:text-zinc-100'}`}>
              {isOffset ? `+${formatCurrency(tx.amount)}` : formatCurrency(-tx.amount)}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
