import { app } from "electron";
import { join } from "node:path";
import {
  getAllTransactions,
  getImportTransactionRules,
  getPlaidMerchantRules,
  applyRulesToCategory,
  backupDatabase,
} from "./database";
import { runBackup } from "./backup";
import { fetchPlaidAutomaticBatch, verifyAutoBinding } from "./plaidConnection";
import {
  autoEnabled,
  autoStatus,
  getAutoBindings,
  getAutoCursor,
  saveAutoConfiguration,
  commitAutoBatch,
  setAutoError,
  resolveAutoReview,
  undoAutoReview,
} from "./plaidAutoStore";
import { previewCapitalOne } from "./plaidImportCore";
import { previewSpendingAccount } from "./plaidSpendingCore";
import { parseLocalDateToUnix } from "../types/dateParsing";
import type {
  AutoBinding,
  AutoRecord,
  AutoStatus,
  ReviewResolution,
} from "../types/plaidAuto";
import type { Transaction } from "../types/money";
let inFlight: Promise<AutoStatus> | null = null;
let mutationQueue: Promise<unknown> = Promise.resolve();
let notify = (): void => {};
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const task = mutationQueue.then(work);
  mutationQueue = task.catch(() => undefined);
  return task;
}
async function snapshot(): Promise<void> {
  await runBackup();
  await backupDatabase(join(app.getPath("userData"), "money-agent-undo.db"));
}
export { autoStatus };
export function configureAutoImports(input: {
  enabled: boolean;
  accounts?: Array<{
    accountId: string;
    localAccountId: number;
    startDate: string;
  }>;
}): Promise<AutoStatus> {
  return exclusive(async () => {
    if (typeof input?.enabled !== "boolean")
      throw new Error("Choose whether automatic imports are enabled.");
    const bindings: AutoBinding[] = [];
    for (const account of input.accounts ?? []) {
      if (
        !parseLocalDateToUnix(account.startDate) ||
        !Number.isSafeInteger(account.localAccountId)
      )
        throw new Error("Invalid account or start date.");
      const stamp = parseLocalDateToUnix(account.startDate)!;
      // An established ledger may have future-date or manually entered transactions.
      // Never enable overlapping ownership without a separate reconciliation.
      if (
        getAllTransactions({ accountId: account.localAccountId }).some(
          (row) => row.date >= stamp && row.source !== "plaid",
        )
      )
        throw new Error(
          "Existing entries overlap this start date. Reconcile them before enabling imports.",
        );
      bindings.push(await verifyAutoBinding(account));
    }
    if (input.enabled && !bindings.length && !getAutoBindings().length)
      throw new Error("Select at least one account and its import start date.");
    if (
      new Set(bindings.map((b) => b.accountId)).size !== bindings.length ||
      new Set(bindings.map((b) => b.localAccountId)).size !== bindings.length
    )
      throw new Error("Each account can be mapped only once.");
    await snapshot();
    saveAutoConfiguration(input.enabled, bindings);
    notify();
    return autoStatus();
  });
}
function classify(
  binding: AutoBinding,
  record: AutoRecord,
  existing: Transaction[],
) {
  // Legacy fingerprints are warnings; distinct Plaid IDs remain distinct purchases.
  const legacy = existing.filter((row) => !row.external_id);
  const common = {
    accountId: binding.accountId,
    accountName: binding.name,
    localAccountId: binding.localAccountId,
    month: record.date.slice(0, 7),
    records: [record],
    existing: legacy,
    applyRules: applyRulesToCategory,
  };
  // New Venmo payments may reuse the user's category for an identical note/person,
  // while duplicate warnings remain restricted to legacy history.
  const venmoRecord =
    binding.provider === "venmo"
      ? previewSpendingAccount({
          ...common,
          provider: "venmo",
          existing,
          duplicateCandidates: legacy,
        }).rows[0]
      : null;
  return binding.provider === "capital_one"
    ? previewCapitalOne({
        ...common,
        rules: getImportTransactionRules("capital_one"),
        merchantRules: getPlaidMerchantRules(
          binding.localAccountId,
          binding.accountId,
        ),
      }).rows[0]
    : (venmoRecord ??
        previewSpendingAccount({ ...common, provider: binding.provider })
          .rows[0]);
}
export function syncAutomaticImports(): Promise<AutoStatus> {
  if (inFlight) return inFlight;
  inFlight = exclusive(async () => {
    if (!autoEnabled()) throw new Error("Automatic imports are paused.");
    const bindings = getAutoBindings();
    let backedUp = false;
    for (const binding of bindings) {
      try {
        const batch = await fetchPlaidAutomaticBatch(
          binding.itemId,
          binding.accountId,
          getAutoCursor(binding.accountId),
        );
        if (!backedUp) {
          await snapshot();
          backedUp = true;
        }
        commitAutoBatch(binding.accountId, batch, classify);
      } catch (error) {
        setAutoError(
          binding.accountId,
          error instanceof Error ? error.message : "Sync failed; retry later",
        );
      }
    }
    notify();
    return autoStatus();
  }).finally(() => {
    inFlight = null;
  });
  return inFlight;
}
export function resolveAutomaticReview(
  input: ReviewResolution,
): Promise<AutoStatus> {
  return exclusive(async () => {
    await snapshot();
    resolveAutoReview(input);
    notify();
    return autoStatus();
  });
}
export function undoAutomaticReview(): Promise<AutoStatus> {
  return exclusive(async () => {
    await snapshot();
    undoAutoReview();
    notify();
    return autoStatus();
  });
}
export function initAutomaticImports(onChanged: () => void): void {
  notify = onChanged;
  const run = (): void => {
    if (autoEnabled()) void syncAutomaticImports().catch(() => undefined);
  };
  setTimeout(run, 5000).unref();
  setInterval(run, 4 * 60 * 60 * 1000).unref();
}
