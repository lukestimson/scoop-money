import { useEffect, useState } from 'react'
import { PlaidAutomaticImports } from './PlaidAutomaticImports'
import { PlaidImportPreviewPanel } from './PlaidImportPreviewPanel'
import type {
  PlaidConnectionStatus,
  PlaidEnvironment
} from '../../../types/plaid'

export function PlaidConnections(): React.JSX.Element {
  const [status, setStatus] = useState<PlaidConnectionStatus | null>(null)
  const [environment, setEnvironment] = useState<PlaidEnvironment>('sandbox')
  const [clientId, setClientId] = useState('')
  const [secret, setSecret] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [query, setQuery] = useState('Venmo')
  const [matches, setMatches] = useState<string[] | null>(null)
  useEffect(() => {
    if (!window.api.getPlaidConnectionStatus) {
      setError('Restart Scoop Money to load bank connection support.')
      return
    }
    window.api
      .getPlaidConnectionStatus()
      .then((next) => {
        setStatus(next)
        setEnvironment(next.environment)
      })
      .catch((reason) => setError(String(reason)))
  }, [])
  async function run(work: () => Promise<void>): Promise<void> {
    setBusy(true)
    setError('')
    setSuccess('')
    try {
      await work()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setBusy(false)
    }
  }
  const field =
    'rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-600'
  const button =
    'rounded-md bg-zinc-900 px-3 py-2 text-sm text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900'
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <h2 className="text-sm font-semibold">Bank connections</h2>
      <p className="mt-2 text-sm text-zinc-500">
        Connect through Plaid in your browser. Your bank password stays with
        your bank and Plaid.
      </p>
      <p className="mt-2 text-sm text-zinc-500">
        Categorized posted spending can be imported automatically. Transfers,
        incoming money, and uncertain categories are handled separately.
      </p>
      {status && (
        <p className="mt-3 text-sm">
          {status.environment === 'production'
            ? 'Real accounts'
            : 'Sandbox test accounts'}{' '}
          ·{' '}
          {status.configured ? 'Credentials saved securely' : 'Not configured'}
        </p>
      )}
      {status?.configured && status.environment === 'production' && <PlaidAutomaticImports connections={status} />}
      {success && (
        <p
          className="mt-3 text-sm font-medium text-emerald-700 dark:text-emerald-400"
          role="status"
        >
          {success}
        </p>
      )}
      {status && (
        <details className="mt-3" open={!status.configured}>
          <summary className="cursor-pointer text-sm">
            {status.configured
              ? 'Configure Sandbox or Production credentials'
              : 'Set up Plaid credentials'}
          </summary>
          <form
            className="mt-4 flex max-w-xl flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () => {
                const saved = await window.api.savePlaidCredentials({
                  environment,
                  clientId,
                  secret
                })
                setStatus(saved)
                setEnvironment(saved.environment)
                setMatches(null)
                setClientId('')
                setSecret('')
                setSuccess(
                  `${saved.environment === 'production' ? 'Production' : 'Sandbox'} credentials verified and saved securely. You can now connect a bank.`
                )
              })
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Environment
              <select
                className={field}
                disabled={busy}
                value={environment}
                onChange={(e) => {
                  setEnvironment(e.target.value as PlaidEnvironment)
                  setSuccess('')
                }}
              >
                <option value="sandbox">Sandbox — test first</option>
                <option value="production">
                  Production — real accounts, your Plaid rates apply
                </option>
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              Plaid client ID
              <input
                className={field}
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                required
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {environment === 'sandbox' ? 'Sandbox' : 'Production'} secret
              <input
                className={field}
                type="password"
                value={secret}
                onChange={(e) => setSecret(e.target.value)}
                autoComplete="off"
                spellCheck={false}
                disabled={busy}
                required
              />
            </label>
            <p className="text-xs text-zinc-500">
              Copy these from Plaid Dashboard → Build → Keys. Saved encrypted
              using macOS Keychain; never paste them into chat.
            </p>
            <button className={button} disabled={busy || !clientId || !secret}>
              Verify and save credentials
            </button>
          </form>
        </details>
      )}
      {!!status?.configured && (
        <div className="mt-4 space-y-4">
          {environment !== status.environment && (
            <p className="text-sm text-amber-700 dark:text-amber-400">
              Save credentials for the selected environment before connecting.
              The active environment is still {status.environment}.
            </p>
          )}
          <ul className="space-y-2">
            {status.connections.map((connection) => (
              <li
                key={connection.itemId}
                className="rounded-md border border-zinc-200 p-3 dark:border-zinc-700"
              >
                <strong className="text-sm">{connection.institution}</strong>
                <ul>
                  {connection.accounts.map((account) => (
                    <li className="text-sm text-zinc-500" key={account.id}>
                      {account.name}
                      {account.mask ? ` •••• ${account.mask}` : ''}
                      {status.environment === 'production' && /venture\s*x/i.test(account.name) && <PlaidImportPreviewPanel accountId={account.id} />}
                      {status.environment === 'production' && /^chase$/i.test(connection.institution) && /checking/i.test(account.name) && <PlaidImportPreviewPanel accountId={account.id} provider="chase" />}
                      {status.environment === 'production' && /^venmo(?: - personal)?$/i.test(connection.institution) && <PlaidImportPreviewPanel accountId={account.id} provider="venmo" />}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              disabled={busy || environment !== status.environment}
              onClick={() =>
                void run(async () =>
                  setStatus(await window.api.openPlaidLink())
                )
              }
            >
              {status.pending ? 'Reopen pending connection' : 'Connect a bank'}
            </button>
            {status.pending && (
              <button
                className={button}
                disabled={busy}
                onClick={() =>
                  void run(async () =>
                    setStatus(await window.api.finishPlaidLink())
                  )
                }
              >
                Check completed connection
              </button>
            )}
          </div>
          {status.pending && (
            <p className="text-xs text-zinc-500">
              Finish sign-in and authorization in your browser, then check the
              result here. Complete this session before connecting another bank.
            </p>
          )}
          {status.pending && (
            <button
              className="text-xs underline disabled:opacity-40"
              disabled={busy}
              onClick={() =>
                void run(async () =>
                  setStatus(await window.api.archivePlaidLink())
                )
              }
            >
              Archive a canceled or expired session
            </button>
          )}
          <form
            className="flex flex-wrap items-end gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              void run(async () =>
                setMatches(
                  (await window.api.searchPlaidInstitutions(query)).map(
                    (match) => match.name
                  )
                )
              )
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Check transaction support
              <input
                className={field}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setMatches(null)
                }}
                disabled={busy}
              />
            </label>
            <button
              className={button}
              disabled={busy || query.trim().length < 2}
            >
              Search institutions
            </button>
          </form>
          {matches && (
            <p className="text-sm">
              {matches.length
                ? `Transactions matches: ${matches.join(', ')}. Confirm the exact institution in Plaid Link.`
                : 'No Transactions-enabled institution matched. Keep CSV imports for this provider until support is confirmed.'}
            </p>
          )}
        </div>
      )}
      {busy && (
        <p className="mt-2 text-sm" role="status">
          Working…
        </p>
      )}
      {error && (
        <p className="mt-3 text-sm text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}
