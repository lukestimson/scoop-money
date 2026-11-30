import { useEffect, useState } from "react";
import type { AutoStatus } from "../../../types/plaidAuto";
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
  async function run(work: () => Promise<AutoStatus>): Promise<void> {
    setBusy(true);
    setError("");
    try {
      setStatus(await work());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  }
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
  const button =
    "rounded border px-3 py-2 text-sm disabled:opacity-40 dark:border-zinc-600";
  return (
    <div className="mt-4 rounded-lg border border-zinc-200 p-4 dark:border-zinc-700">
      <h3 className="font-semibold">Automatic transaction imports</h3>
      <p className="mt-2 text-sm text-zinc-500">
        Sync on launch and every four hours while Scoop Money is running. Sync
        now checks data already available from Plaid; it does not request the
        separately billed bank refresh.
      </p>
      {status && (
        <>
          <p className="my-2 text-sm" role="status">
            {status.enabled
              ? "Automatic imports enabled"
              : "Automatic imports paused"}{" "}
            · {status.imported} imported · {status.review.length} need review
          </p>
          {status.bindings.length ? (
            <ul className="my-2 text-xs">
              {status.bindings.map((b) => (
                <li key={b.accountId}>
                  {b.name} · importing posted transactions from {b.startDate}
                </li>
              ))}
            </ul>
          ) : (
            <label className="my-2 block text-sm">
              Import start date{" "}
              <input
                className="rounded border bg-transparent p-2"
                type="date"
                value={startDate}
                disabled={busy}
                onChange={(e) => setStartDate(e.target.value)}
              />
              <span className="ml-2 text-xs text-zinc-500">
                Older CSV/manual history is preserved. Investments and savings
                are excluded.
              </span>
            </label>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              className={button}
              disabled={busy || !status.enabled}
              onClick={() => void run(() => window.api.syncPlaidNow())}
            >
              {busy ? "Working…" : "Sync now"}
            </button>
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
          </div>
          <div className="my-2 text-xs text-zinc-500">
            {status.items.map((item) => (
              <p key={item.accountId}>
                {
                  status.bindings.find((b) => b.accountId === item.accountId)
                    ?.name
                }
                :{" "}
                {item.error ||
                  `Last checked ${item.lastSync ? new Date(item.lastSync * 1000).toLocaleString() : "not yet"}`}
              </p>
            ))}
          </div>
          {!!status.review.length && (
            <details className="mt-3">
              <summary className="cursor-pointer text-sm font-medium">
                Needs review ({status.review.length})
              </summary>
              <p className="my-2 text-xs text-zinc-500">
                Incoming money needs reconciliation with Income or
                reimbursements. Exclude only when handled. Saved records with
                provider changes stay untouched. Categorizing a payment here
                imports it once.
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
                                  void run(() =>
                                    window.api.resolvePlaidReview({
                                      id: row.id,
                                      action: "import",
                                      category:
                                        categories[row.id] ?? row.category,
                                    }),
                                  )
                                }
                              >
                                Import as category
                              </button>
                            </>
                          )}
                          <button
                            className={button}
                            disabled={busy}
                            onClick={() =>
                              void run(() =>
                                window.api.resolvePlaidReview({
                                  id: row.id,
                                  action: "exclude",
                                }),
                              )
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
