import { useEffect, useRef, useState } from "react";
import type { AutoStatus } from "../../../types/plaidAuto";
import type { ReviewResolution } from "../../../types/plaidAuto";
import type { PlaidConnectionStatus } from "../../../types/plaid";
import { BUDGET_CATEGORY_ORDER } from "../../../types/budgetCategories";
export function PlaidAutomaticImports({
  connections,
}: {
  connections: PlaidConnectionStatus;
}): React.JSX.Element {
  const [status, setStatus] = useState<AutoStatus | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [startDate, setStartDate] = useState(
    new Date()
      .toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" })
      .slice(0, 7) + "-01",
  );
  const [categories, setCategories] = useState<Record<string, string>>({});
  const [reviewOpen, setReviewOpen] = useState(false);
  const busyRef = useRef(false);
  const reviewingRef = useRef(false);
  const pendingUndos = useRef(0);
  const panelRef = useRef<HTMLDivElement>(null);
  const reviewActive = useRef(false);
  const undoRef = useRef<() => void>(() => {});
  useEffect(() => {
    const refresh = (): void => {
      void window.api
        .getPlaidAutomaticStatus()
        .then(setStatus)
        .catch((e) => setError(String(e)));
    };
    refresh();
    return window.api.onMoneyDataMutated(refresh);
  }, []);
  async function run(
    work: () => Promise<AutoStatus>,
    reviewAction = false,
  ): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    reviewingRef.current = reviewAction;
    setBusy(true);
    setError("");
    let next: AutoStatus | null = null;
    try {
      next = await work();
      setStatus(next);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      busyRef.current = false;
      reviewingRef.current = false;
      setBusy(false);
      // A quick Cmd-Z while the click is still saving waits for that action.
      if (pendingUndos.current > 0 && next && next.undoCount > 0) {
        pendingUndos.current--;
        undoRef.current();
      } else pendingUndos.current = 0;
    }
  }
  function undoReview(): void {
    if (busyRef.current) {
      if (reviewingRef.current) pendingUndos.current++;
      return;
    }
    void run(() => window.api.undoPlaidReview(), true);
  }
  undoRef.current = undoReview;
  function resolve(input: ReviewResolution): void {
    void run(() => window.api.resolvePlaidReview(input), true);
  }
  useEffect(() => {
    const trackFocus = (event: Event): void => {
      const target = event.target;
      // Removing a reviewed row can move focus to body; retain the review context.
      if (target === document.body || target === document.documentElement)
        return;
      reviewActive.current =
        target instanceof Node && !!panelRef.current?.contains(target);
    };
    document.addEventListener("pointerdown", trackFocus, true);
    document.addEventListener("focusin", trackFocus);
    return () => {
      document.removeEventListener("pointerdown", trackFocus, true);
      document.removeEventListener("focusin", trackFocus);
    };
  }, []);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== "z" ||
        event.shiftKey ||
        event.altKey
      )
        return;
      if (!reviewActive.current) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.closest(
          'input, textarea, [contenteditable="true"], [role="textbox"]',
        ) ||
          target.isContentEditable)
      )
        return;
      if (!status?.undoCount && !reviewingRef.current) return;
      event.preventDefault();
      undoRef.current();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [status?.undoCount]);
  async function enable(): Promise<AutoStatus> {
    const local = await window.api.getAccounts();
    const accounts = connections.connections.flatMap((connection) =>
      connection.accounts.flatMap((account) => {
        const provider =
          /^chase$/i.test(connection.institution) &&
          /checking/i.test(account.name)
            ? "chase"
            : /^venmo(?: - personal)?$/i.test(connection.institution)
              ? "venmo"
              : /^capital one$/i.test(connection.institution) &&
                  /venture\s*x/i.test(account.name)
                ? "capital_one"
                : null;
        const match = local.filter((a) => a.type === provider);
        return provider && match.length === 1
          ? [{ accountId: account.id, localAccountId: match[0].id, startDate }]
          : [];
      }),
    );
    await window.api.configurePlaidAutomatic({ enabled: true, accounts });
    return window.api.syncPlaidNow();
  }
  async function syncAll(): Promise<AutoStatus> {
    const [transactions, balances] = await Promise.allSettled([
      status?.enabled
        ? window.api.syncPlaidNow()
        : window.api.getPlaidAutomaticStatus(),
      window.api.refreshNetWorth(),
    ]);
    const problems: string[] = [];
    if (transactions.status === "fulfilled") setStatus(transactions.value);
    else problems.push(`Transactions: ${String(transactions.reason)}`);
    if (balances.status === "rejected")
      problems.push(`Balances: ${String(balances.reason)}`);
    else if (balances.value.errors.length)
      problems.push(...balances.value.errors);
    if (problems.length) throw new Error(problems.join(" · "));
    return (transactions as PromiseFulfilledResult<AutoStatus>).value;
  }
  const button =
    "rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-medium disabled:opacity-40 dark:border-zinc-700";
  return (
    <div
      ref={panelRef}
      className="mt-2 border-t border-zinc-100 pt-3 dark:border-zinc-800"
    >
      {status && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-zinc-500" role="status">
              {status.enabled
                ? "Auto-sync on · Launch + every 4 hours"
                : "Transaction auto-sync paused"}
              {status.review.length
                ? ` · ${status.review.length} need review`
                : ""}
            </p>
            <button
              className={button}
              disabled={busy}
              onClick={() => void run(syncAll)}
            >
              {busy ? "Syncing…" : "Sync Now"}
            </button>
          </div>
          {status.items
            .filter((item) => item.error)
            .map((item) => (
              <p
                key={item.accountId}
                role="alert"
                className="mt-2 text-xs text-red-600 dark:text-red-400"
              >
                {
                  status.bindings.find((b) => b.accountId === item.accountId)
                    ?.name
                }
                : {item.error}
              </p>
            ))}
          <details className="mt-2">
            <summary className="cursor-pointer text-xs text-zinc-500">
              Sync settings
            </summary>
            <p className="my-2 text-xs text-zinc-500">
              {status.imported} spending · {status.incomeImported} income
              imported. Sync updates transactions and net-worth balances using
              cached Plaid data.
            </p>
            {status.bindings.length ? (
              <ul className="my-2 text-xs text-zinc-500">
                {status.bindings.map((binding) => (
                  <li key={binding.accountId}>
                    {binding.name} · From {binding.startDate}
                  </li>
                ))}
              </ul>
            ) : (
              <label className="my-2 block text-xs">
                Import start date{" "}
                <input
                  className="rounded border bg-transparent p-1"
                  type="date"
                  value={startDate}
                  disabled={busy}
                  onChange={(event) => setStartDate(event.target.value)}
                />
                <p className="mt-1 text-zinc-500">
                  Older CSV/manual history is preserved. Investments and savings
                  use balances only.
                </p>
              </label>
            )}
            <button
              className={button}
              disabled={busy}
              onClick={() =>
                void run(() =>
                  status.enabled
                    ? window.api.configurePlaidAutomatic({ enabled: false })
                    : status.bindings.length
                      ? window.api
                          .configurePlaidAutomatic({ enabled: true })
                          .then(() => window.api.syncPlaidNow())
                      : enable(),
                )
              }
            >
              {status.enabled
                ? "Pause automatic imports"
                : status.bindings.length
                  ? "Resume automatic imports"
                  : "Enable automatic imports"}
            </button>
            <div className="mt-2 text-xs text-zinc-500">
              {status.items.map((item) => (
                <p key={item.accountId}>
                  {
                    status.bindings.find(
                      (binding) => binding.accountId === item.accountId,
                    )?.name
                  }
                  :{" "}
                  {item.error ||
                    `Last synced ${item.lastSync ? new Date(item.lastSync * 1000).toLocaleString() : "not yet"}`}
                </p>
              ))}
            </div>
          </details>
          {!!status.excluded.length && (
            <details className="my-3">
              <summary className="cursor-pointer text-sm font-medium">
                Excluded payments ({status.excluded.length})
              </summary>
              <p className="my-2 text-xs text-zinc-500">
                Sync now leaves excluded payments alone. Return an item to
                review to recover it. Known payroll will import on the next
                sync; other payments can be categorized in Needs review.
              </p>
              <ul className="max-h-64 overflow-auto text-sm">
                {status.excluded.map((row) => (
                  <li
                    key={row.id}
                    className="flex items-center justify-between gap-3 border-t py-2 dark:border-zinc-700"
                  >
                    <span>
                      {row.account} · {row.date}
                      <br />
                      {row.description}
                      <br />
                      {(row.amount / 100).toLocaleString("en-US", {
                        style: "currency",
                        currency: "USD",
                      })}
                    </span>
                    <button
                      className={button}
                      disabled={busy}
                      onClick={() => resolve({ id: row.id, action: "restore" })}
                    >
                      Return to review
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {!!status.review.length && (
            <details
              className="mt-3"
              open={reviewOpen}
              onToggle={(event) => setReviewOpen(event.currentTarget.open)}
            >
              <summary className="cursor-pointer text-sm font-medium">
                Needs review ({status.review.length})
              </summary>
              <p className="my-2 text-xs text-zinc-500">
                Import incoming money as Income or Tip, or exclude transfers and
                reimbursements when handled. Command-Z undoes review actions.
                Saved records with provider changes stay untouched. Categorizing
                a payment here imports it once.
              </p>
              <div className="max-h-96 overflow-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr>
                      {[
                        "Account / date",
                        "Transaction",
                        "Amount",
                        "Review",
                        "Action",
                      ].map((t) => (
                        <th className="p-2" key={t}>
                          {t}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {status.review.map((row) => (
                      <tr
                        className="border-t dark:border-zinc-700"
                        key={row.id}
                      >
                        <td className="p-2">
                          {row.account}
                          <br />
                          {row.date}
                        </td>
                        <td className="p-2">{row.description}</td>
                        <td className="p-2">
                          {(row.amount / 100).toLocaleString("en-US", {
                            style: "currency",
                            currency: "USD",
                          })}
                        </td>
                        <td className="p-2">{row.reason}</td>
                        <td className="p-2">
                          {!row.hasLedger && row.amount < 0 && (
                            <>
                              <select
                                className="mb-2 w-full rounded border bg-transparent p-1"
                                value={
                                  categories[row.id] ??
                                  (row.category === "Uncategorized"
                                    ? ""
                                    : row.category)
                                }
                                onChange={(e) =>
                                  setCategories({
                                    ...categories,
                                    [row.id]: e.target.value,
                                  })
                                }
                              >
                                <option value="">Choose category</option>
                                {[
                                  ...new Set(
                                    [
                                      ...BUDGET_CATEGORY_ORDER,
                                      "Airfare",
                                      "Fee/Interest Charge",
                                      row.category,
                                    ].filter((c) => c && c !== "Uncategorized"),
                                  ),
                                ].map((c) => (
                                  <option key={c}>{c}</option>
                                ))}
                              </select>
                              <button
                                className={button}
                                disabled={
                                  busy ||
                                  !(
                                    categories[row.id] ??
                                    (row.category === "Uncategorized"
                                      ? ""
                                      : row.category)
                                  )
                                }
                                onClick={() =>
                                  resolve({
                                    id: row.id,
                                    action: "import",
                                    category:
                                      categories[row.id] ?? row.category,
                                  })
                                }
                              >
                                Import as category
                              </button>
                            </>
                          )}
                          {!row.hasLedger && row.amount > 0 && (
                            <div className="mb-2 flex flex-wrap gap-2">
                              <button
                                className={button}
                                disabled={busy}
                                onClick={() =>
                                  resolve({ id: row.id, action: "income" })
                                }
                              >
                                Import as income
                              </button>
                              <button
                                className={button}
                                disabled={busy}
                                onClick={() =>
                                  resolve({ id: row.id, action: "tip" })
                                }
                              >
                                Import as tip
                              </button>
                            </div>
                          )}
                          <button
                            className={button}
                            disabled={busy}
                            onClick={() =>
                              resolve({
                                id: row.id,
                                action: "exclude",
                              })
                            }
                          >
                            {row.hasLedger
                              ? "Keep saved record"
                              : "Exclude / already handled"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
        </>
      )}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
