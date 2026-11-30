import { useEffect, useState } from 'react'
import type { Account } from '../../../types/money'
import type { PlaidImportPreview } from '../../../types/plaidImport'

export function PlaidImportPreviewPanel({
  accountId, provider = 'capital_one'
}: {
  accountId: string
  provider?: 'capital_one' | 'chase' | 'venmo'
}): React.JSX.Element {
  const [accounts, setAccounts] = useState<Account[]>([])
  const [localAccountId, setLocalAccountId] = useState('')
  const [month, setMonth] = useState(
    new Date()
      .toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
      .slice(0, 7)
  )
  const [preview, setPreview] = useState<PlaidImportPreview | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    window.api
      .getAccounts()
      .then((all) => {
        const eligible = all.filter((account) => account.type === provider)
        setAccounts(eligible)
        if (eligible.length === 1) setLocalAccountId(String(eligible[0].id))
      })
      .catch((reason) => setError(String(reason)))
  }, [provider])
  async function fetchPreview(): Promise<void> {
    setBusy(true)
    setError('')
    setPreview(null)
    try {
      setPreview(
        await (provider === 'capital_one' ? window.api.previewPlaidCapitalOne : window.api.previewPlaidSpendingAccount)({
          accountId,
          localAccountId: Number(localAccountId),
          month
        })
      )
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  const money = (amount: number): string =>
    (amount / 100).toLocaleString('en-US', {
      style: 'currency',
      currency: 'USD'
    })
  return (
    <details className="mt-3 text-zinc-900 dark:text-zinc-100">
      <summary className="cursor-pointer text-sm font-medium">
        Test monthly transaction import
      </summary>
      <p className="mt-2 text-xs text-zinc-500">
        Preview only. No transactions are imported. Only this linked account is requested.
        Rules and proposed historical matches are shown for review.
      </p>
      <div className="my-3 flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs">
          Existing Scoop Money account
          <select
            className="rounded border bg-transparent p-2 dark:border-zinc-600"
            disabled={busy}
            value={localAccountId}
            onChange={(e) => {
              setLocalAccountId(e.target.value)
              setPreview(null)
            }}
          >
            <option value="">Select account</option>
            {accounts.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs">
          Transaction month
          <input
            className="rounded border bg-transparent p-2 dark:border-zinc-600"
            type="month"
            value={month}
            disabled={busy}
            onChange={(e) => {
              setMonth(e.target.value)
              setPreview(null)
            }}
          />
        </label>
        <button
          type="button"
          className="rounded bg-zinc-900 px-3 py-2 text-xs text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
          disabled={busy || !localAccountId || !month}
          onClick={() => void fetchPreview()}
        >
          {busy ? 'Fetching preview…' : 'Preview transactions'}
        </button>
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {preview && (
        <div>
          <p role="status" className="mb-2 text-sm">
            {preview.totals.candidates} ready without warnings ·{' '}
            {preview.totals.review} need review · {preview.totals.skipped}{' '}
            skipped · net {money(preview.totals.netCents)}
          </p>
          <p className="mb-3 text-xs text-zinc-500">
            {provider === 'capital_one'
              ? 'Posted dates are used. Existing rules run first, followed by CSV merchant mappings and supported category translations.'
              : provider === 'venmo'
                ? 'Posted dates are used. Payment notes use your existing Venmo category rules. Incoming payments need income or reimbursement review.'
                : 'Posted dates are used. Chase categories and payment purposes require review. Card payments and identified account transfers are excluded from spending.'}
            Unmapped categories remain in review.
            Current-month data is incomplete until the month ends and all
            transactions post.
          </p>
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-white dark:bg-zinc-900">
                <tr>
                  {[
                    'Date',
                    'Description',
                    'Amount',
                    'Category',
                    'Status / evidence'
                  ].map((label) => (
                    <th key={label} className="p-2">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((row, index) => (
                  <tr
                    key={`${row.externalId}-${index}`}
                    className="border-t border-zinc-200 dark:border-zinc-700"
                  >
                    <td className="whitespace-nowrap p-2">{row.date}</td>
                    <td className="p-2">{row.description}</td>
                    <td className="whitespace-nowrap p-2">
                      {money(row.amount)}
                    </td>
                    <td className="p-2">
                      {row.category}
                      <div className="text-zinc-500">{row.plaidCategory}</div>
                    </td>
                    <td className="p-2">
                      {row.disposition}: {row.reason}
                      <div className="text-zinc-500">{row.evidence.startsWith('CSV-calibrated merchant') ? 'Matched to your Capital One CSV' : row.evidence}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </details>
  )
}
