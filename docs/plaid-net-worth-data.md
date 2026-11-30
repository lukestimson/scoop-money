# Net-worth page and account data

Implemented November 30, 2026. Navigate to **Net Worth** in the sidebar.

## Accounts and valuation

All linked Production accounts are read through the encrypted main-process Plaid vault using the free, cached `/accounts/get` endpoint. No new product is activated. No paid balance refresh, holdings request, investment trade, or transaction import is performed.

The initial live check verified Robinhood individual and Crypto, Capital One savings and Venture X, Chase checking, and Venmo. Fidelity Link was unsuccessful; the user explicitly supplied a **$3,000 manual Roth IRA**. It is seeded once when no net-worth state exists, editable/removable in the page, and not re-created after removal. If Fidelity is later connected, remove the manual counterpart to avoid counting it twice.

Amounts in stored net-worth state are integer USD cents; the low-level Plaid snapshot retains provider dollar amounts. For investments, `current` is total assets and `available` is withdrawable cash; available cash is never added to current. Credit/loan current balances are amounts owed and are subtracted, retaining signed credit balances. No transaction-ledger total is added to bank balances. Provider account IDs are deduplicated; reconnecting an account may assign a new ID, so duplicate connections still require reconciliation.

The chart groups savings, cash/checking, investments, and crypto, with an optional view by account. Debt is shown separately and subtracted from net worth.

## Refresh and history

`src/main/netWorth.ts` refreshes on launch (12-second delay) and every four hours while the process remains open. Opening the page or pressing Refresh balances also refreshes. Concurrent refreshes coalesce. The page reads saved background results once a minute. Updates do not run while Scoop Money is closed or the Mac is asleep.

One snapshot per Los Angeles calendar day is saved, with later successful refreshes replacing that day's point. History begins with the first actual snapshot; no past balances or investment performance are fabricated. Changes include deposits/withdrawals, market changes, and account additions/removals, rather than market returns alone. Manual edits update the current day's snapshot and are backed up before saving or removing an account.

State is stored under `net_worth_v1` in the existing SQLite `app_meta` table and is included in normal database backups. This contains balances/history, never Plaid credentials.

Each Item has independent errors. Failed Items retain last-known values marked stale; those balances are excluded from the displayed subtotal, and no incomplete daily point is saved. Null balances, unsupported currencies, and unknown account types also prevent complete snapshots. Bank timestamps may be absent; `fetchedAt` indicates retrieval, not bank refresh time. Sandbox responses cannot enter net-worth history.

## APIs

- `window.api.getNetWorth()` reads saved page state.
- `window.api.refreshNetWorth()` refreshes and persists a daily snapshot.
- `window.api.saveManualWorth(input)` adds/edits a manual account (USD cents).
- `window.api.deleteManualWorth(id)` removes a manual account only.
- `window.api.getPlaidAccountSnapshot()` reads low-level cached provider data without saving net-worth state.
- Bridge `netWorth.get` / `netWorth.refresh` expose saved state / refresh.
- Bridge `plaid.accounts` exposes the low-level read-only provider snapshot.

Contracts: `src/types/netWorth.ts` and `src/types/plaid.ts`. Math is shared between renderer and main process in `src/types/netWorthMath.ts`. Browser preview uses explicitly synthetic fixture balances, separate from desktop persistence.

Plaid describes cached balances as typically updating about daily for healthy Items with a regularly updating product enabled. Neither a page refresh nor a four-hour polling interval guarantees a fresh institution balance. Holdings and investment transaction history remain unverified and outside this page's scope.

Source: https://plaid.com/docs/api/accounts/#accountsget
