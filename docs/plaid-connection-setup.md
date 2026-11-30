# Plaid connection setup

The desktop app has Settings → Bank connections, read-only monthly previews, and
automatic categorized spending imports for explicitly mapped Venture X, Chase
checking, and Venmo personal accounts. Investments and savings are excluded.
Automatic imports use an explicit posted-date cutover; older history is preserved.

1. Restart the desktop app after building the current source.
2. Under Bank connections, choose Sandbox, enter your Plaid client ID and Sandbox
   secret from Dashboard → Build → Keys, then verify and save.
3. Click Connect a bank, complete a Sandbox Link session, then click Check completed
   connection. Confirm the test institution and accounts appear.
4. Expand Configure Sandbox or Production credentials to select Production and save
   the corresponding secret. The two environments have separate encrypted vaults.
5. Use Search institutions to check Chase, Capital One, and Venmo with the
   `transactions` product filter. A result is a candidate, not a guarantee that a
   particular login or account type works. No Venmo result means retain CSV.
   Before the first Production Link session, open Plaid Dashboard → Customize →
   Link → default customization → Data Transparency Messaging, select the use
   case that describes personal finance / budgeting, and Publish changes. Missing
   published use cases can cause `INVALID_LINK_CUSTOMIZATION`; this is separate
   from API credential verification and is not enforced in Sandbox.
6. Connect each bank once, authorize the desired accounts yourself, and check the
   completed connection before starting another. The paid Production plan may bill
   for each connected Item even before Scoop Money imports transactions.

Secrets belong in the desktop form, never in chat, source files, or localStorage.
The Electron main process uses macOS safeStorage (Keychain-backed encryption) and
atomic encrypted-file replacement with owner-only permissions. There is no
plaintext fallback. Connection tokens are separate from the transaction database
and its backups; database undo does not disconnect a bank or undo Plaid billing.
Do not delete the vault files. Distribution to other users requires a hosted
credential provider rather than distributing this personal-installation secret.

Hosted Link opens only an HTTPS `secure.plaid.com/hl/` URL in the default browser.
The local main process checks `/link/token/get` when requested, exchanges successful
public tokens, and immediately persists access tokens before fetching metadata.
Repeat checks reuse stored exchanges. A pre-exchange journal blocks automatic
retries after uncertain exchange failures. Such a failure needs manual recovery;
do not create another Item until the original is accounted for in Plaid Dashboard.

Canceled or expired sessions can be archived with confirmation. Archiving retains
their encrypted session information; it does not remove Items or cancel billing.

Automatic spending imports are described below. Income, reimbursements, ambiguous
transfers, and provider changes affecting local edits remain in the review queue.

## Venture X monthly preview

Expand Venture X → Test monthly transaction import, choose the existing Capital One
ledger and a month, and click Preview transactions. This retrieves a paginated
`/transactions/get` snapshot scoped to that exact provider account, with a posting
buffer around the requested month. Savings is never requested or imported. No
cutover date, ledger entry, sync cursor, or automatic schedule is written.

Posted dates are used as transaction dates, as approved by the user. Capital One
description import rules and general category rules run first. CSV-calibrated
merchant rules follow, then direct Plaid-to-Scoop category defaults for supported
categories. Exact historical merchant categories remain suggestions when no rule
or translation applies. Plaid's category is never presented as Capital One's bank
category. Pending records and card payments are excluded; unknown currency,
unmapped categories, and duplicate candidates need review.

Bridge reads: `plaid.status` and `plaid.transactions.preview` with `accountId`,
`localAccountId`, and `month` (`YYYY-MM`). Neither method writes financial records.
The separate automatic-import service uses cursor-based sync; the monthly preview
remains read-only and does not itself enable imports.

## CSV category calibration

`plaid.categories.compareCsv` accepts the preview parameters plus `csvPath` and
performs a read-only, one-to-one comparison against the selected card and posted
month. Matching uses amount, normalized description (or a specific masked merchant
prefix), and posted date, allowing at most three days of date variation when the
amount and merchant uniquely match. Ambiguous same-amount collisions stay unmatched.

`plaid.categories.calibrateCsv` saves merchant rules only after all CSV rows match
and all matched spending categories reproduce the current CSV importer. It creates
retained and undo backups, writes scoped rules atomically, and reads back exact
results. Rules are scoped to the local ledger and provider account; no transactions,
CSV import rules, cutover dates, or automatic schedules are changed. Each rule stores
the reference month and CSV SHA-256 provenance in `plaid_merchant_rules`.

`plaid.categories.calibrateHistory` accepts `accountId`, `localAccountId`, and
`sources: [{ month, csvPath }]` (up to twelve distinct months). It audits all sources
before one atomic rule save, retains existing mappings, and rejects conflicting
merchant categories across months. It can learn from the matched portion of older
history while explicitly reporting CSV-only rows; it never treats missing provider
history as verified. Every matched spending category must reproduce the CSV importer.
Equal counts of identical same-day purchases can establish category parity only
when the CSV categories also agree. They do not establish individual transaction
identity or authorize merging or importing old ledger entries.

History calibration supplements merchant mappings and narrow category defaults.
Parking, groceries, gifts, generic merchandise/services, and entertainment can map
to different Scoop categories depending on the merchant; a new unsupported merchant
stays in review. Existing-ledger duplicate warnings remain independent of category
review and must not be suppressed merely because a category was calibrated.

The official Plaid taxonomy is not a one-to-one Capital One category crosswalk.
The application therefore uses merchant-specific CSV mappings before category
defaults, and leaves ambiguous domains such as generic services and home repair
unmapped for new merchants. Source-only transactions remain a separate coverage
question even when categorization is resolved; do not call them CSV-verified.

References: [Hosted Link](https://plaid.com/docs/link/hosted-link/),
[Transactions integration](https://plaid.com/docs/transactions/add-to-app/).

## Chase and Venmo comparison

Chase checking and Venmo personal connections now also show the monthly preview
under Settings. They select only the matching existing ledger type. Savings and
investment accounts cannot enter this route. No ledger records, account bindings,
cutover dates, or schedules are written by these previews.

Bridge reads: `plaid.transactions.inspect` returns scoped transaction descriptions,
dates, signed provider amounts, categories and payment metadata for comparison;
`plaid.transactions.previewSpending` returns category proposals. Both require the
exact linked `accountId`, matching `localAccountId`, and `month`. Inspection includes
a seven-day boundary buffer; the preview filters by posted month.

Venmo descriptions containing `Person "note"` are parsed using the first opening
quote and final closing quote, preserving nested quotes in notes. The existing
Venmo note rules run, with an unambiguous historical category for the same note
and person retained. Unknown notes and incoming payments remain in review. Incoming
payments must be reconciled with income records and reimbursements before any
future import. Generic Plaid transfer categories do not replace Venmo note rules.

Chase proposals remain in review. Never map every Zelle payment to the same person
to one category: historical records show multiple purposes. Credit-card payments,
identified Venmo cashouts, savings transfers and investment transfers are excluded
from spending. Venmo standard/instant transfers are also excluded. A preview's
net total is not a verified spending total when review rows include incoming funds.

Historical matches flag duplicate counts and changed references without merging
or silently suppressing distinct provider transactions. Automatic spending imports use the separate cursor-based service below. Incoming
money still requires income/reimbursement reconciliation.


## Automatic spending imports

Settings provides Enable/Pause, Sync now, import start dates, last-check/error state,
and a persistent Needs review table. Sync runs on app launch and every four hours
while the process is running. It cannot run with the app quit or the Mac asleep;
the next launch/check catches up. No public webhook server or background OS agent
is installed. Sync now reads Plaid's cached updates and never calls the separately
billed `/transactions/refresh` add-on.

`plaid.auto.configure` accepts `enabled` and optional `accounts` containing exact
provider `accountId`, existing `localAccountId`, and `startDate` (YYYY-MM-DD). Each
mapping is verified against the live institution/account type. Start-date overlap
with non-Plaid ledger records is rejected. Existing mappings cannot silently change
their ledger or cutover. `plaid.auto.status`, `plaid.auto.sync`, and
`plaid.auto.resolve` expose the controls through the bridge as well as the UI.

Updates use `/transactions/sync` filtered by `options.account_id`. Each selected
account has its own cursor; Savings/Robinhood transaction history is not fetched.
A pagination mutation discards all accumulated pages and retries from the original
cursor. After all pages succeed, cached provider records, ledger writes, review
items, and the final cursor commit in one SQLite transaction using the canonical
main-process connection. Errors leave that stream's previous cursor intact.

Only posted USD records with resolved categories auto-import. Pending records wait
for posting; source removals and conflicting local edits require review. Each ledger
row has a unique account/provider transaction ID. Different IDs remain distinct
even for identical same-day purchases. Legacy CSV/manual matches are warnings,
never an automatic many-to-one merge. A source record and its unresolved review
state persist even after the cursor advances.

Provider modifications preserve the original category. A fingerprint detects local
changes to amount/date/description/category/notes before any automatic update.
Removed imported records are retained for review rather than silently deleted.
Resolved review items can import an outgoing payment under an explicit category,
or exclude an already handled payment. Incoming money also has Import as income
and Import as tip actions, reusing the same field mapping as the Transactions page
CSV conversion. Venmo notes/person names and Zelle sender names are preserved, with
provider identity and the original bank description retained in notes. Tip income
sets the existing tip field to the received amount; it does not create a second
spending or income record. Existing changed rows are preserved for reconciliation.

Before each write batch, retained and undo backups are created. Database restore
also restores cursors, cached source records, review items, mappings and cutovers.
CSV cutover checks use the same posted-date basis for Capital One to prevent late
posting purchases from being owned by both CSV and Plaid.

Plaid's normal bank checks are usually one to four times a day. Polling more often
does not force bank freshness. A hosted verified-webhook receiver is a future option
for updates while the desktop app is unavailable, not required for this installation.
See [Plaid sync API](https://plaid.com/docs/api/products/transactions/) and
[update frequency](https://plaid.com/docs/transactions/).


## Income review and scoped undo

Review actions now accept `import`, `income`, `tip`, or `exclude` through
`plaid.auto.resolve`. Each successful action records a durable entry in
`plaid_review_actions`. `plaid.auto.undo` reverses the most recent action in one
transaction. It restores the precise review state and deletes only the expense or
income record created by that action. It does not rewind sync cursors, unrelated
transactions, income entries, settings, or dashboard edits. Later edits to a created
record prevent destructive undo and leave the history entry available for retry.

Settings shows an Undo last review button and handles Command-Z (Control-Z on other
platforms). Native text-field/content-editable undo is preserved. A quick undo while
a review action is saving waits for that action to complete. The queue stays open
when an undone item returns. Successful review history survives navigation and app
restarts; failed actions never consume undo history.

Resolved income is linked by `income_entry_id` on the cached provider record. A
repeat sync does not create another income entry. Provider changes or removals to
that payment go back to review with the saved income untouched. Undo history and
income links are included in database backups and restoration.


## Hornblower payroll

Incoming posted USD Chase transactions whose original description begins
`Hornblower Yacht PAYROLL` (or `Hornblower PAYROLL`) automatically create Income
entries named `Hornblower Yacht Payroll`, company `Hornblower Yacht`, income type
`Bartending`. Amounts retain exact cents; payroll is not automatically marked as a
tip. The provider ID links the income entry and prevents replay duplicates.

The rule also reevaluates unresolved payroll already waiting in review on the next
sync, without resetting cursors or reactivating explicit exclusions. Possible
unlinked manual/rounded Hornblower income entries near the same payment date keep
the source payment in review rather than creating duplicate income. Already linked
provider IDs are excluded from this legacy-duplicate check, so distinct genuine
payroll deposits remain separate. Existing income edits are not overwritten.


## Recovering excluded payments

Sync now intentionally leaves exclusions alone. Settings lists Excluded payments
from the import period; Return to review restores one selected item without
resetting cursors or restoring all exclusions. This is the `restore` action on
`plaid.auto.resolve`, and it participates in scoped Command-Z history. A restored
known payroll payment imports on the next sync; other payments can use normal
review actions. Manual Import as income also preserves the Hornblower/Bartending
payroll mapping. Undo protects subsequent source changes as with other actions.
