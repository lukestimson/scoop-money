import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  ManualWorthInput,
  NetWorthState,
  WorthAccount,
  WorthCategory,
} from "../../../types/netWorth";
import { worthTotals } from "../../../types/netWorthMath";
import { formatCurrency } from "../lib/currency";
import { useAppContext } from "../context/AppContext";
import { Panel } from "./dashboard/Panel";

const GROUPS: Record<WorthCategory, { label: string; color: string }> = {
  savings: { label: "Savings", color: "#2a78d6" },
  cash: { label: "Cash & checking", color: "#33a4a0" },
  investments: { label: "Investments", color: "#7c6bd1" },
  crypto: { label: "Crypto", color: "#eb8b34" },
  debt: { label: "Debt", color: "#dc6572" },
};
const BUTTON =
  "rounded-full border border-zinc-200 px-3 py-1.5 text-xs font-medium transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800";
const FIELD =
  "mt-1 w-full rounded-lg border border-zinc-200 bg-transparent px-3 py-2 text-sm dark:border-zinc-700";
const dateLabel = (value: string): string =>
  new Date(`${value}T12:00:00`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
const timeLabel = (value: string | null): string =>
  value
    ? new Date(value).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "Not refreshed yet";

export function NetWorth(): React.JSX.Element {
  const { setActiveNav } = useAppContext();
  const [state, setState] = useState<NetWorthState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [editor, setEditor] = useState<Partial<WorthAccount> | null>(null);
  const [period, setPeriod] = useState("All");
  const [groupBy, setGroupBy] = useState<"type" | "account">("type");
  const mounted = useRef(true);
  const refreshBusy = useRef(false);
  const refresh = useCallback(async () => {
    if (refreshBusy.current) return;
    refreshBusy.current = true;
    setBusy(true);
    setError("");
    try {
      const next = await window.api.refreshNetWorth();
      if (mounted.current) setState(next);
    } catch (e) {
      if (mounted.current)
        setError(e instanceof Error ? e.message : "Could not update balances.");
    } finally {
      refreshBusy.current = false;
      if (mounted.current) setBusy(false);
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    void window.api
      .getNetWorth()
      .then((next) => {
        if (mounted.current) setState(next);
      })
      .catch(() => undefined);
    void refresh();
    const timer = setInterval(() => {
      void window.api
        .getNetWorth()
        .then((next) => {
          if (mounted.current) setState(next);
        })
        .catch(() => undefined);
    }, 60000);
    return () => {
      mounted.current = false;
      clearInterval(timer);
    };
  }, [refresh]);
  const totals = useMemo(() => worthTotals(state?.accounts ?? []), [state]);
  const composition = useMemo(() => {
    const grouped = new Map<
      string,
      { name: string; value: number; color: string }
    >();
    for (const a of state?.accounts ?? []) {
      if (
        a.category === "debt" ||
        a.category === "other" ||
        a.amount === null ||
        a.amount <= 0 ||
        a.currency !== "USD" ||
        a.stale
      )
        continue;
      const group = GROUPS[a.category];
      const key = groupBy === "type" ? a.category : a.id;
      const old = grouped.get(key);
      grouped.set(key, {
        name: groupBy === "type" ? group.label : `${a.institution} · ${a.name}`,
        color: group.color,
        value: (old?.value ?? 0) + a.amount,
      });
    }
    return [...grouped.values()]
      .sort((a, b) => b.value - a.value)
      .map((row, index) => ({
        ...row,
        color:
          groupBy === "type"
            ? row.color
            : [
                "#2a78d6",
                "#7c6bd1",
                "#33a4a0",
                "#eb8b34",
                "#bf6595",
                "#6e9b45",
                "#7086a0",
              ][index % 7],
      }));
  }, [state, groupBy]);
  const history = useMemo(() => {
    if (period === "All") return state?.history ?? [];
    const date = new Date();
    date.setMonth(
      date.getMonth() - (period === "1M" ? 1 : period === "3M" ? 3 : 12),
    );
    return (state?.history ?? []).filter(
      (p) => new Date(`${p.day}T12:00:00`) >= date,
    );
  }, [state, period]);
  const complete =
    totals.complete && !!state?.lastSuccessAt && !state?.errors.length;
  const historyDomain = useMemo((): [number, number] => {
    const values = history.map((p) => p.netWorth);
    const low = values.length ? Math.min(...values) : 0;
    const high = values.length ? Math.max(...values) : 0;
    const padding = Math.max(
      10000,
      (high - low) * 0.1,
      Math.max(Math.abs(low), Math.abs(high)) * 0.02,
    );
    return [low - padding, high + padding];
  }, [history]);
  const first = history[0],
    last = history.at(-1);
  const change =
    first && last && first !== last ? last.netWorth - first.netWorth : null;
  const accounts = useMemo(
    () =>
      [...(state?.accounts ?? [])].sort(
        (a, b) =>
          Number(a.category === "debt") - Number(b.category === "debt") ||
          (b.amount ?? -Infinity) - (a.amount ?? -Infinity),
      ),
    [state],
  );
  return (
    <div className="h-full overflow-y-auto bg-white dark:bg-zinc-950">
      <div className="mx-auto max-w-[1240px] space-y-6 px-8 py-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Net Worth</h1>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Your savings, investments, and cash, less what you owe.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              className={BUTTON}
              onClick={() =>
                setEditor({
                  name: "",
                  institution: "",
                  category: "savings",
                  amount: 0,
                })
              }
            >
              Add manual account
            </button>
            <button
              className={BUTTON}
              disabled={busy}
              onClick={() => void refresh()}
            >
              {busy ? "Updating…" : "Refresh balances"}
            </button>
          </div>
        </header>
        {error ? (
          <div
            role="alert"
            className="rounded-xl bg-red-50 p-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
          >
            {error}
          </div>
        ) : null}
        {state?.errors.length ? (
          <div
            role="status"
            className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
          >
            <p className="font-semibold">
              Some balances could not be updated. The subtotal below excludes
              unavailable balances.
            </p>
            {state.errors.map((e, i) => (
              <p key={i} className="mt-1">
                {e}
              </p>
            ))}
          </div>
        ) : null}
        <section
          aria-label="Net worth totals"
          className="flex flex-wrap items-end gap-x-14 gap-y-5 border-b border-zinc-200 pb-6 dark:border-zinc-800"
        >
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
              {state && !complete ? "Available balance subtotal" : "Net worth"}
            </p>
            <p className="mt-1 text-4xl font-bold tracking-tight tabular-nums">
              {state ? formatCurrency(totals.netWorth) : "—"}
            </p>
            <p className="mt-2 text-xs text-zinc-500">
              {change !== null && complete
                ? `${change >= 0 ? "+" : "−"}${formatCurrency(Math.abs(change))} since ${dateLabel(first.day)}`
                : state?.history.length
                  ? `Tracking since ${dateLabel(state.history[0].day)}`
                  : "Your first snapshot will appear after balances update."}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
              Assets
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {state ? formatCurrency(totals.assets) : "—"}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-zinc-500">
              Debt
            </p>
            <p className="mt-1 text-2xl font-semibold tabular-nums text-zinc-600 dark:text-zinc-300">
              {state ? formatCurrency(totals.debt) : "—"}
            </p>
          </div>
        </section>
        {state && !totals.complete && !state.errors.length ? (
          <p
            role="status"
            className="text-xs text-amber-700 dark:text-amber-300"
          >
            Some accounts have an unavailable balance, unsupported currency, or
            unclassified account type. They are excluded from totals and history
            until resolved.
          </p>
        ) : null}
        <div className="grid grid-cols-1 gap-4 min-[1120px]:grid-cols-[1.5fr_1fr]">
          <Panel
            title="Net worth over time"
            action={
              <div
                className="inline-flex rounded-full bg-zinc-100 p-0.5 dark:bg-zinc-800"
                aria-label="History period"
              >
                {["1M", "3M", "1Y", "All"].map((p) => (
                  <button
                    key={p}
                    aria-pressed={period === p}
                    className={`rounded-full px-2.5 py-1 text-xs ${period === p ? "bg-white shadow-sm dark:bg-zinc-700" : "text-zinc-500"}`}
                    onClick={() => setPeriod(p)}
                  >
                    {p}
                  </button>
                ))}
              </div>
            }
          >
            <div
              className="h-[248px] min-w-0"
              role="img"
              aria-label={
                last
                  ? `Net worth history, latest ${formatCurrency(last.netWorth)} on ${last.day}`
                  : "No net worth history yet"
              }
            >
              {history.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={history}
                    margin={{ top: 20, right: 14, bottom: 0, left: 4 }}
                  >
                    <CartesianGrid
                      vertical={false}
                      stroke="var(--analytics-grid)"
                      strokeDasharray="3 3"
                    />
                    <XAxis
                      dataKey="day"
                      tickFormatter={dateLabel}
                      tick={{ fill: "var(--analytics-text)", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={36}
                    />
                    <YAxis
                      width={76}
                      tickFormatter={(v) =>
                        new Intl.NumberFormat("en-US", {
                          style: "currency",
                          currency: "USD",
                          maximumFractionDigits: 0,
                        }).format(Number(v) / 100)
                      }
                      tick={{ fill: "var(--analytics-text)", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      domain={historyDomain}
                    />
                    <Tooltip
                      contentStyle={{
                        borderRadius: 12,
                        background: "var(--analytics-tooltip)",
                        borderColor: "var(--analytics-grid)",
                        color: "var(--analytics-text)",
                        fontSize: 12,
                      }}
                      labelFormatter={(v) => dateLabel(String(v))}
                      formatter={(v) => [
                        formatCurrency(Number(v)),
                        "Net worth",
                      ]}
                    />
                    <Area
                      dataKey="netWorth"
                      type="linear"
                      stroke="#2a78d6"
                      fill="#2a78d6"
                      fillOpacity={0.09}
                      strokeWidth={2.5}
                      dot={
                        history.length === 1 ? { r: 5, fill: "#2a78d6" } : false
                      }
                      activeDot={{ r: 5 }}
                      isAnimationActive={false}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              ) : (
                <div className="flex h-full items-center justify-center text-sm text-zinc-500">
                  {busy
                    ? "Loading your first snapshot…"
                    : "No snapshots in this period yet."}
                </div>
              )}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
              {history.length === 1
                ? "Your first snapshot is saved. The line will grow as new days are recorded."
                : "One saved balance snapshot per day. Changes can include deposits, withdrawals, market movement, and accounts added or removed."}
            </p>
          </Panel>
          <Panel
            title="Your assets"
            action={
              <select
                aria-label="Group asset chart"
                value={groupBy}
                onChange={(e) =>
                  setGroupBy(e.target.value as "type" | "account")
                }
                className="rounded-full bg-zinc-100 px-2 py-1 text-xs dark:bg-zinc-800"
              >
                <option value="type">By type</option>
                <option value="account">By account</option>
              </select>
            }
          >
            <div
              className="relative mx-auto mb-[72px] h-[185px] w-full max-w-[250px]"
              role="img"
              aria-label={
                composition
                  .map((p) => `${p.name}: ${formatCurrency(p.value)}`)
                  .join(", ") || "No asset balances available"
              }
            >
              {composition.length ? (
                <>
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={composition}
                        dataKey="value"
                        nameKey="name"
                        innerRadius={59}
                        outerRadius={82}
                        paddingAngle={composition.length > 1 ? 2 : 0}
                        stroke="none"
                        isAnimationActive={false}
                      >
                        {composition.map((p, i) => (
                          <Cell key={i} fill={p.color} />
                        ))}
                      </Pie>
                      <Tooltip
                        position={{ x: 0, y: 190 }}
                        allowEscapeViewBox={{ x: false, y: true }}
                        wrapperStyle={{ width: "100%", zIndex: 10 }}
                        itemStyle={{ whiteSpace: "normal", margin: 0 }}
                        formatter={(v) => formatCurrency(Number(v))}
                        contentStyle={{
                          borderRadius: 12,
                          background: "var(--analytics-tooltip)",
                          borderColor: "var(--analytics-grid)",
                          color: "var(--analytics-text)",
                          fontSize: 12,
                        }}
                      />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Total assets
                    </span>
                    <span className="mt-1 text-lg font-semibold tabular-nums">
                      {formatCurrency(
                        composition.reduce((s, p) => s + p.value, 0),
                      )}
                    </span>
                  </div>
                </>
              ) : (
                <div className="flex h-full items-center justify-center text-xs text-zinc-500">
                  No assets available yet
                </div>
              )}
            </div>
            <div className="mt-2 space-y-2">
              {composition.map((p, i) => (
                <div key={i} className="flex items-center gap-2 text-xs">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ background: p.color }}
                  />
                  <span className="min-w-0 flex-1 truncate" title={p.name}>
                    {p.name}
                  </span>
                  <span className="text-zinc-500">
                    {Math.round((p.value / Math.max(totals.assets, 1)) * 100)}%
                  </span>
                  <span className="min-w-[80px] text-right font-medium tabular-nums">
                    {formatCurrency(p.value)}
                  </span>
                </div>
              ))}
            </div>
            <p className="mt-4 text-[11px] text-zinc-500">
              Assets only. Credit card debt is subtracted from net worth.
            </p>
          </Panel>
        </div>
        <Panel
          title="Accounts"
          meta={`${accounts.length} accounts`}
          action={
            <button className={BUTTON} onClick={() => setActiveNav("settings")}>
              Manage connections
            </button>
          }
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 text-[11px] uppercase tracking-wider text-zinc-500 dark:border-zinc-800">
                  <th className="pb-3 font-medium">Account</th>
                  <th className="pb-3 font-medium">Type</th>
                  <th className="pb-3 font-medium">Connection</th>
                  <th className="pb-3 text-right font-medium">Balance</th>
                  <th className="w-14">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((a) => (
                  <tr
                    key={a.id}
                    className="border-b border-zinc-100 last:border-0 dark:border-zinc-800/70"
                  >
                    <td className="py-3 pr-4">
                      <div className="font-medium">
                        {a.name}
                        {a.mask ? (
                          <span className="ml-2 text-xs font-normal text-zinc-500">
                            ••{a.mask}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-0.5 text-xs text-zinc-500">
                        {a.institution}
                      </div>
                    </td>
                    <td className="pr-4 text-xs text-zinc-500">
                      {a.category === "other"
                        ? "Unclassified"
                        : GROUPS[a.category].label}
                    </td>
                    <td className="pr-4 text-xs">
                      <span
                        className={
                          a.stale || a.amount === null
                            ? "text-amber-700 dark:text-amber-300"
                            : "text-zinc-500"
                        }
                      >
                        {a.source === "manual"
                          ? "Manual"
                          : a.stale
                            ? "Update failed"
                            : "Plaid · cached"}
                      </span>
                      <div className="mt-0.5 text-[10px] text-zinc-500">
                        {a.source === "manual"
                          ? a.balanceUpdatedAt
                            ? `Edited ${timeLabel(a.balanceUpdatedAt)}`
                            : "Your entered balance"
                          : a.balanceUpdatedAt
                            ? `Bank updated ${timeLabel(a.balanceUpdatedAt)}`
                            : "Bank update time unavailable"}
                      </div>
                    </td>
                    <td className="text-right font-medium tabular-nums">
                      {a.amount === null
                        ? "Unavailable"
                        : a.currency === "USD"
                          ? formatCurrency(a.amount)
                          : "Unsupported currency"}
                      {a.stale ? (
                        <div className="text-[10px] font-normal text-amber-700 dark:text-amber-300">
                          Last known · excluded
                        </div>
                      ) : null}
                    </td>
                    <td className="text-right">
                      {a.source === "manual" ? (
                        <button
                          aria-label={`Edit ${a.name}`}
                          className="rounded-full px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                          onClick={() => setEditor(a)}
                        >
                          Edit
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] leading-relaxed text-zinc-500">
            Retrieved {timeLabel(state?.lastAttemptAt ?? null)}. Plaid balances
            are cached, not live market prices. Updates run on launch and every
            4 hours while Scoop Money is open. Manual balances stay fixed until
            you edit them.
          </p>
        </Panel>
      </div>
      {editor ? (
        <ManualAccountEditor
          account={editor}
          onClose={() => setEditor(null)}
          onSaved={(next) => {
            setState(next);
            setEditor(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ManualAccountEditor({
  account,
  onClose,
  onSaved,
}: {
  account: Partial<WorthAccount>;
  onClose: () => void;
  onSaved: (state: NetWorthState) => void;
}): React.JSX.Element {
  const [name, setName] = useState(account.name ?? "");
  const [institution, setInstitution] = useState(account.institution ?? "");
  const [category, setCategory] = useState<WorthCategory>(
    account.category === "other"
      ? "investments"
      : (account.category ?? "savings"),
  );
  const [amount, setAmount] = useState(String((account.amount ?? 0) / 100));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  async function save(remove = false): Promise<void> {
    setSaving(true);
    setError("");
    try {
      if (!remove && !amount.trim()) throw new Error("Enter a balance.");
      const input: ManualWorthInput = {
        id: account.id,
        name,
        institution,
        category,
        amount: Math.round(Number(amount) * 100),
      };
      onSaved(
        remove
          ? await window.api.deleteManualWorth(account.id!)
          : await window.api.saveManualWorth(input),
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not save account.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <dialog
      ref={dialog}
      aria-labelledby="manual-account-title"
      onCancel={(e) => {
        e.preventDefault();
        if (!saving) onClose();
      }}
      className="fixed inset-0 m-auto w-[420px] max-w-[calc(100%-32px)] rounded-2xl border border-zinc-200 bg-white p-6 text-zinc-900 shadow-xl backdrop:bg-black/40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
    >
      <h2 id="manual-account-title" className="text-lg font-semibold">
        {account.id ? "Edit account" : "Add manual account"}
      </h2>
      <p className="mt-1 text-xs text-zinc-500">
        Use an entered balance for accounts without a bank connection.
      </p>
      <form
        className="mt-5 space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <label className="block text-xs font-medium">
          Account name
          <input
            autoFocus
            required
            maxLength={100}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className={FIELD}
          />
        </label>
        <label className="block text-xs font-medium">
          Institution
          <input
            maxLength={100}
            value={institution}
            onChange={(e) => setInstitution(e.target.value)}
            className={FIELD}
          />
        </label>
        <label className="block text-xs font-medium">
          Type
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as WorthCategory)}
            className={FIELD}
          >
            {Object.entries(GROUPS).map(([key, value]) => (
              <option key={key} value={key}>
                {value.label}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-xs font-medium">
          Balance (USD)
          <input
            required
            type="number"
            step="0.01"
            min={category === "debt" ? undefined : 0}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className={FIELD}
          />
        </label>
        {category === "debt" ? (
          <p className="text-xs text-zinc-500">
            Enter the amount owed as a positive number.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={saving}
            className={BUTTON}
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            disabled={saving}
            className="rounded-full bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            {saving ? "Saving…" : "Save balance"}
          </button>
        </div>
      </form>
      {account.id ? (
        <div className="mt-4 border-t border-zinc-200 pt-3 dark:border-zinc-700">
          {removing ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span>Remove this account?</span>
              <button
                disabled={saving}
                className="text-red-600 dark:text-red-400"
                onClick={() => void save(true)}
              >
                Remove
              </button>
              <button onClick={() => setRemoving(false)}>Keep</button>
            </div>
          ) : (
            <button
              disabled={saving}
              className="text-xs text-red-600 dark:text-red-400"
              onClick={() => setRemoving(true)}
            >
              Remove account
            </button>
          )}
        </div>
      ) : null}
    </dialog>
  );
}
