import { useCallback, useEffect, useRef, useState } from "react";
import { PlaidAutomaticImports } from "./PlaidAutomaticImports";
import type {
  PlaidConnectionStatus,
  PlaidEnvironment,
} from "../../../types/plaid";

export function PlaidConnections(): React.JSX.Element {
  const [status, setStatus] = useState<PlaidConnectionStatus | null>(null);
  const [environment, setEnvironment] = useState<PlaidEnvironment>("sandbox");
  const [clientId, setClientId] = useState("");
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const busyRef = useRef(false);
  useEffect(() => {
    window.api
      .getPlaidConnectionStatus()
      .then((next) => {
        setStatus(next);
        setEnvironment(next.environment);
      })
      .catch((reason) => setError(String(reason)));
  }, []);
  async function run(work: () => Promise<void>): Promise<void> {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await work();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }
  // Hosted Link finishes in a browser. Returning to Scoop checks it automatically.
  const checkConnection = useCallback(() => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    void window.api
      .finishPlaidLink()
      .then((next) => {
        setStatus(next);
        if (!next.pending) setSuccess("Account connected.");
      })
      .catch((reason) => {
        const message =
          reason instanceof Error ? reason.message : String(reason);
        if (!message.includes("No completed connection yet")) setError(message);
      })
      .finally(() => {
        busyRef.current = false;
        setBusy(false);
      });
  }, []);
  useEffect(() => {
    if (!status?.pending) return;
    checkConnection();
    window.addEventListener("focus", checkConnection);
    return () => window.removeEventListener("focus", checkConnection);
  }, [status?.pending, checkConnection]);
  async function addAccount(): Promise<void> {
    if (status?.pending) {
      try {
        const next = await window.api.finishPlaidLink();
        setStatus(next);
        setSuccess("Account connected.");
        return;
      } catch (reason) {
        if (!String(reason).includes("No completed connection yet"))
          throw reason;
      }
    }
    const next = await window.api.openPlaidLink();
    setStatus(next);
    if (next.pending)
      setSuccess(
        "Complete authorization in your browser. Your account will appear when you return.",
      );
  }
  const field =
    "rounded-md border border-zinc-300 bg-transparent px-3 py-2 text-sm dark:border-zinc-600";
  const button =
    "rounded-full bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900";
  return (
    <section className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-700 dark:bg-zinc-900">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">Connected accounts</h2>
        {status?.configured && (
          <button
            className={button}
            disabled={busy}
            onClick={() => void run(addAccount)}
          >
            {busy ? "Working…" : "Add Account"}
          </button>
        )}
      </div>
      {!status && !error && (
        <p className="mt-2 text-xs text-zinc-500">Loading accounts…</p>
      )}
      {status?.configured && (
        <ul className="mt-3 divide-y divide-zinc-100 dark:divide-zinc-800">
          {status.connections.map((connection) => (
            <li
              key={connection.itemId}
              className="flex flex-wrap items-baseline gap-x-4 gap-y-1 py-2 text-xs"
            >
              <span className="w-32 shrink-0 font-medium">
                {connection.institution}
              </span>
              <span className="min-w-0 flex-1 text-zinc-500 dark:text-zinc-400">
                {connection.accounts
                  .map(
                    (account) =>
                      `${account.name}${account.mask ? ` ••${account.mask}` : ""}`,
                  )
                  .join(" · ")}
              </span>
            </li>
          ))}
          {!status.connections.length && (
            <li className="py-2 text-xs text-zinc-500">
              No connected accounts yet.
            </li>
          )}
        </ul>
      )}
      {status?.configured && status.environment === "production" && (
        <PlaidAutomaticImports connections={status} />
      )}
      {success && (
        <p
          className="mt-2 text-xs text-emerald-700 dark:text-emerald-400"
          role="status"
        >
          {success}
        </p>
      )}
      {error && (
        <p className="mt-2 text-xs text-red-600 dark:text-red-400" role="alert">
          {error}
        </p>
      )}
      {status && (
        <details
          className="mt-3 border-t border-zinc-100 pt-2 dark:border-zinc-800"
          open={!status.configured || undefined}
        >
          <summary className="cursor-pointer text-xs text-zinc-500">
            {status.configured ? "Connection settings" : "Set up Plaid"}
          </summary>
          <p className="mt-2 text-xs text-zinc-500">
            {status.environment === "production"
              ? "Production · credentials saved securely"
              : "Sandbox · test accounts only"}
          </p>
          <form
            className="mt-4 flex max-w-xl flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void run(async () => {
                const saved = await window.api.savePlaidCredentials({
                  environment,
                  clientId,
                  secret,
                });
                setStatus(saved);
                setEnvironment(saved.environment);
                setClientId("");
                setSecret("");
                setSuccess(
                  `${saved.environment === "production" ? "Production" : "Sandbox"} credentials verified and saved securely. You can now connect a bank.`,
                );
              });
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Environment
              <select
                className={field}
                disabled={busy}
                value={environment}
                onChange={(e) => {
                  setEnvironment(e.target.value as PlaidEnvironment);
                  setSuccess("");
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
              {environment === "sandbox" ? "Sandbox" : "Production"} secret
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
          {status.pending && (
            <div className="mt-3 flex flex-wrap items-center gap-3 text-xs">
              <span className="text-zinc-500">
                An unfinished sign-in is saved.
              </span>
              <button
                className="underline disabled:opacity-40"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setStatus(await window.api.openPlaidLink());
                  })
                }
              >
                Continue sign-in
              </button>
              <button
                className="underline disabled:opacity-40"
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setStatus(await window.api.archivePlaidLink());
                  })
                }
              >
                Cancel unfinished setup
              </button>
            </div>
          )}
        </details>
      )}
    </section>
  );
}
