import { randomUUID } from "node:crypto";
import { getAppMetaValue, setAppMetaValue } from "./database";
import { runBackup } from "./backup";
import { getPlaidAccountSnapshot } from "./plaidConnection";
import {
  mergeWorthSnapshot,
  recordWorthPoint,
  validateManualWorth,
} from "./netWorthCore";
import type { ManualWorthInput, NetWorthState } from "../types/netWorth";

const KEY = "net_worth_v1";
let queue: Promise<unknown> = Promise.resolve();
let refresh: Promise<NetWorthState> | null = null;
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work);
  queue = next.catch(() => undefined);
  return next;
}
export function getNetWorth(): NetWorthState {
  const saved = getAppMetaValue(KEY);
  if (saved) return JSON.parse(saved);
  return {
    accounts: [
      {
        id: "manual:fidelity-roth",
        name: "Roth IRA",
        institution: "Fidelity",
        category: "investments",
        amount: 300000,
        currency: "USD",
        source: "manual",
        mask: null,
        fetchedAt: null,
        balanceUpdatedAt: null,
        stale: false,
        error: null,
      },
    ],
    history: [],
    lastAttemptAt: null,
    lastSuccessAt: null,
    errors: [],
  };
}
function save(state: NetWorthState): NetWorthState {
  setAppMetaValue(KEY, JSON.stringify(state));
  return state;
}
export function refreshNetWorth(): Promise<NetWorthState> {
  if (refresh) return refresh;
  refresh = exclusive(async () => {
    const previous = getNetWorth();
    try {
      const snapshot = await getPlaidAccountSnapshot();
      // Sandbox fixtures must never become the user's net worth.
      if (snapshot.environment !== "production")
        throw new Error("Switch Plaid to Production to update net worth.");
      if (!snapshot.items.length)
        throw new Error(
          "No connected accounts returned. Your previous balances have been kept.",
        );
      return save(recordWorthPoint(mergeWorthSnapshot(previous, snapshot)));
    } catch (error) {
      return save({
        ...previous,
        lastAttemptAt: new Date().toISOString(),
        errors: [
          error instanceof Error ? error.message : "Account refresh failed.",
        ],
        accounts: previous.accounts.map((a) =>
          a.source === "plaid" ? { ...a, stale: true } : a,
        ),
      });
    }
  }).finally(() => {
    refresh = null;
  });
  return refresh;
}
export function saveManualWorth(raw: ManualWorthInput): Promise<NetWorthState> {
  return exclusive(async () => {
    const input = validateManualWorth(raw);
    const state = getNetWorth();
    if (
      input.id &&
      !state.accounts.some((a) => a.id === input.id && a.source === "manual")
    )
      throw new Error("Manual account no longer exists.");
    await runBackup();
    const id = input.id ?? `manual:${randomUUID()}`;
    return save(
      recordWorthPoint({
        ...state,
        accounts: [
          ...state.accounts.filter((a) => a.id !== id),
          {
            ...input,
            id,
            mask: null,
            source: "manual",
            currency: "USD",
            fetchedAt: new Date().toISOString(),
            balanceUpdatedAt: new Date().toISOString(),
            stale: false,
            error: null,
          },
        ],
      }),
    );
  });
}
export function deleteManualWorth(id: string): Promise<NetWorthState> {
  return exclusive(async () => {
    const state = getNetWorth();
    if (!state.accounts.some((a) => a.id === id && a.source === "manual"))
      throw new Error("Choose a manual account to remove.");
    await runBackup();
    return save(
      recordWorthPoint({
        ...state,
        accounts: state.accounts.filter((a) => a.id !== id),
      }),
    );
  });
}
export function initNetWorth(): void {
  const update = (): void => {
    void refreshNetWorth().catch(() => undefined);
  };
  const timer = setTimeout(update, 12000);
  timer.unref();
  const interval = setInterval(update, 4 * 60 * 60 * 1000);
  interval.unref();
}
