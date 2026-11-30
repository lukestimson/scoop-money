import {
  runPlaidDatabaseTransaction,
  getAllTransactions,
  createTransaction,
  updateTransaction,
  updateAccount,
} from "./database";
import { ledgerFingerprint, finalBatchRecords } from "./plaidAutoCore";
import { parseLocalDateToUnix } from "../types/dateParsing";
import { parsePlaidVenmoNote } from "./plaidSpendingCore";
import type {
  AutoBinding,
  AutoBatch,
  AutoRecord,
  AutoStatus,
} from "../types/plaidAuto";
import type { PlaidImportPreview } from "../types/plaidImport";
import type { Transaction } from "../types/money";
interface Cached {
  provider_id: string;
  payload: string;
  state: string;
  reason: string;
  transaction_id: number | null;
  applied_fingerprint: string | null;
  proposed_category: string;
}
export function getAutoBindings(): AutoBinding[] {
  return runPlaidDatabaseTransaction(
    (db) =>
      db
        .prepare(
          "SELECT provider_account_id AS accountId,item_id AS itemId,local_account_id AS localAccountId,provider,start_date AS startDate,name FROM plaid_auto_bindings",
        )
        .all() as AutoBinding[],
  );
}
export function autoEnabled(): boolean {
  return runPlaidDatabaseTransaction(
    (db) =>
      (
        db
          .prepare("SELECT value FROM app_meta WHERE key='plaid_auto_enabled'")
          .get() as { value: string } | undefined
      )?.value === "true",
  );
}
export function getAutoCursor(accountId: string): string | null {
  return runPlaidDatabaseTransaction(
    (db) =>
      (
        db
          .prepare(
            "SELECT cursor FROM plaid_auto_streams WHERE provider_account_id=?",
          )
          .get(accountId) as { cursor: string | null } | undefined
      )?.cursor ?? null,
  );
}
export function saveAutoConfiguration(
  enabled: boolean,
  bindings: AutoBinding[],
): void {
  runPlaidDatabaseTransaction((db) => {
    for (const binding of bindings) {
      const existing = db
        .prepare(
          "SELECT * FROM plaid_auto_bindings WHERE provider_account_id=?",
        )
        .get(binding.accountId) as
        | { local_account_id: number; start_date: string }
        | undefined;
      if (
        existing &&
        (existing.local_account_id !== binding.localAccountId ||
          existing.start_date !== binding.startDate)
      )
        throw new Error(
          "Changing an established account or import start date requires reconciliation.",
        );
      db.prepare(
        "INSERT OR IGNORE INTO plaid_auto_bindings VALUES (?,?,?,?,?,?)",
      ).run(
        binding.accountId,
        binding.itemId,
        binding.localAccountId,
        binding.provider,
        binding.startDate,
        binding.name,
      );
      db.prepare(
        "INSERT OR IGNORE INTO plaid_auto_streams(provider_account_id) VALUES(?)",
      ).run(binding.accountId);
      updateAccount(binding.localAccountId, {
        plaid_cutover_date: parseLocalDateToUnix(binding.startDate)!,
      });
    }
    db.prepare(
      "INSERT INTO app_meta(key,value) VALUES('plaid_auto_enabled',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    ).run(String(enabled));
  });
}
export function autoStatus(): AutoStatus {
  const bindings = getAutoBindings();
  return runPlaidDatabaseTransaction((db) => ({
    enabled: autoEnabled(),
    intervalHours: 4,
    bindings,
    items: db
      .prepare(
        "SELECT b.item_id AS itemId,b.provider_account_id AS accountId,s.last_sync AS lastSync,s.error FROM plaid_auto_streams s JOIN plaid_auto_bindings b ON b.provider_account_id=s.provider_account_id",
      )
      .all() as AutoStatus["items"],
    imported: (
      db
        .prepare(
          "SELECT count(*) AS n FROM plaid_auto_records WHERE state='imported'",
        )
        .get() as { n: number }
    ).n,
    review: (
      db
        .prepare(
          "SELECT * FROM plaid_auto_records WHERE state='review' ORDER BY provider_id",
        )
        .all() as Array<Cached & { provider_account_id: string }>
    ).map((r) => {
      const source = JSON.parse(r.payload) as AutoRecord;
      const binding = bindings.find(
        (b) => b.accountId === r.provider_account_id,
      );
      return {
        id: r.provider_id,
        account: binding?.name ?? "",
        date: source.date,
        description: source.original_description || source.name,
        amount: -Math.round(source.amount * 100),
        category: r.proposed_category,
        reason: r.reason,
        hasLedger: !!r.transaction_id,
      };
    }),
  }));
}
export function setAutoError(accountId: string, error: string): void {
  runPlaidDatabaseTransaction((db) => {
    db.prepare(
      "UPDATE plaid_auto_streams SET error=? WHERE provider_account_id=?",
    ).run(error, accountId);
  });
}
const notesFor = (record: AutoRecord): string =>
  `Plaid posted transaction | ${record.personal_finance_category?.detailed ?? ""}`;
export function commitAutoBatch(
  accountId: string,
  batch: AutoBatch,
  classify: (
    binding: AutoBinding,
    record: AutoRecord,
    existing: Transaction[],
  ) => PlaidImportPreview["rows"][number],
): { imported: number; updated: number } {
  const bindings = getAutoBindings().filter((b) => b.accountId === accountId);
  return runPlaidDatabaseTransaction((db) => {
    let imported = 0,
      updated = 0;
    const records = finalBatchRecords(batch);
    const removed = new Set(batch.removed.map((r) => r.transaction_id));
    for (const id of removed) {
      if (records.has(id)) continue;
      const cached = db
        .prepare(
          "SELECT * FROM plaid_auto_records WHERE provider_id=? AND provider_account_id=?",
        )
        .get(id, accountId) as Cached | undefined;
      if (cached)
        db.prepare(
          "UPDATE plaid_auto_records SET state=?,reason=? WHERE provider_id=?",
        ).run(
          cached.transaction_id ? "review" : "removed",
          cached.transaction_id
            ? "Provider removed this transaction; review the saved record before changing it"
            : "Removed before import",
          id,
        );
    }
    for (const record of records.values()) {
      const binding = bindings.find((b) => b.accountId === record.account_id);
      if (!binding) continue;
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(record.date) ||
        !parseLocalDateToUnix(record.date)
      )
        throw new Error("Invalid provider date; batch rolled back.");
      const cached = db
        .prepare("SELECT * FROM plaid_auto_records WHERE provider_id=?")
        .get(record.transaction_id) as Cached | undefined;
      if (cached?.state === "ignored") continue;
      const existing = getAllTransactions({
        accountId: binding.localAccountId,
      });
      const linked = cached?.transaction_id
        ? existing.find((r) => r.id === cached.transaction_id)
        : undefined;
      let proposal = classify(
        binding,
        record,
        existing.filter((r) => r.id !== linked?.id),
      );
      let state: string =
        proposal.disposition === "candidate"
          ? "ready"
          : proposal.disposition === "skipped"
            ? "skipped"
            : "review";
      let reason = proposal.reason;
      let localId = cached?.transaction_id ?? null,
        fingerprint = cached?.applied_fingerprint ?? null;
      if (record.date < binding.startDate) {
        state = "skipped";
        reason = "Before automatic import start date";
      } else if (record.pending) {
        state = "pending";
        reason = "Pending; wait for posting";
      } else if (
        cached?.transaction_id &&
        (!linked || ledgerFingerprint(linked) !== cached.applied_fingerprint)
      ) {
        state = "review";
        reason =
          "Saved transaction was edited or deleted; keep local changes until reviewed";
      } else if (removed.has(record.transaction_id)) {
        state = localId ? "review" : "removed";
        reason = "Provider removed transaction";
      } else if (linked && state === "ready") {
        // Ordinary provider updates preserve the original category. Local edits are guarded above.
        const saved = updateTransaction(linked.id, {
          date: parseLocalDateToUnix(record.date)!,
          description: proposal.description,
          amount: proposal.amount,
        });
        state = "imported";
        fingerprint = ledgerFingerprint(saved);
        updated++;
      } else if (linked) {
        state = "review";
        reason =
          "Provider update needs review before changing the saved transaction";
      } else if (state === "ready") {
        const byId = existing.find(
          (r) => r.external_id === record.transaction_id,
        );
        if (byId) {
          state = "review";
          reason = "Existing provider ID needs reconciliation";
          localId = byId.id;
        } else {
          const saved = createTransaction({
            date: parseLocalDateToUnix(record.date)!,
            description: proposal.description,
            amount: proposal.amount,
            raw_category: record.personal_finance_category?.detailed ?? "",
            mapped_category: proposal.category,
            account_id: binding.localAccountId,
            source: "plaid",
            external_id: record.transaction_id,
            notes: notesFor(record),
          });
          localId = saved.id;
          fingerprint = ledgerFingerprint(saved);
          state = "imported";
          imported++;
        }
      }
      db.prepare(
        `INSERT INTO plaid_auto_records(provider_id,item_id,provider_account_id,payload,state,reason,proposed_category,transaction_id,applied_fingerprint) VALUES(?,?,?,?,?,?,?,?,?)
        ON CONFLICT(provider_id) DO UPDATE SET payload=excluded.payload,state=excluded.state,reason=excluded.reason,proposed_category=excluded.proposed_category,transaction_id=excluded.transaction_id,applied_fingerprint=excluded.applied_fingerprint`,
      ).run(
        record.transaction_id,
        binding.itemId,
        binding.accountId,
        JSON.stringify(record),
        state,
        reason,
        proposal.category,
        localId,
        fingerprint,
      );
    }
    db.prepare(
      "UPDATE plaid_auto_streams SET cursor=?,last_sync=?,error=NULL WHERE provider_account_id=?",
    ).run(batch.next_cursor, Math.floor(Date.now() / 1000), accountId);
    return { imported, updated };
  });
}
export function resolveAutoReview(input: {
  id: string;
  action: "import" | "exclude";
  category?: string;
}): void {
  runPlaidDatabaseTransaction((db) => {
    const cached = db
      .prepare(
        "SELECT * FROM plaid_auto_records WHERE provider_id=? AND state='review'",
      )
      .get(input.id) as (Cached & { provider_account_id: string }) | undefined;
    if (!cached) throw new Error("This review item is no longer available.");
    if (input.action === "exclude") {
      db.prepare(
        "UPDATE plaid_auto_records SET state='ignored',reason='Excluded by user' WHERE provider_id=?",
      ).run(input.id);
      return;
    }
    if (
      input.action !== "import" ||
      !input.category?.trim() ||
      input.category === "Uncategorized"
    )
      throw new Error("Choose a category before importing.");
    if (cached.transaction_id)
      throw new Error(
        "This is a changed existing record. Keep it here for reconciliation or exclude to preserve the saved record.",
      );
    if (/removed/i.test(cached.reason))
      throw new Error("A removed provider transaction cannot be imported.");
    const record = JSON.parse(cached.payload) as AutoRecord;
    if (
      record.pending ||
      record.iso_currency_code !== "USD" ||
      !Number.isFinite(record.amount)
    )
      throw new Error("Only posted USD transactions can be imported.");
    if (record.amount <= 0)
      throw new Error(
        "Incoming funds need the separate income/reimbursement workflow; exclude once reconciled.",
      );
    const binding = getAutoBindings().find(
      (b) => b.accountId === cached.provider_account_id,
    )!;
    const original = record.original_description || record.name;
    const note =
      binding.provider === "venmo" ? parsePlaidVenmoNote(original) : null;
    const saved = createTransaction({
      date: parseLocalDateToUnix(record.date)!,
      description: note ? `${note.note} (${note.counterparty})` : original,
      amount: -Math.round(record.amount * 100),
      raw_category: record.personal_finance_category?.detailed ?? "",
      mapped_category: input.category.trim(),
      account_id: binding.localAccountId,
      source: "plaid",
      external_id: input.id,
      notes: notesFor(record),
    });
    db.prepare(
      "UPDATE plaid_auto_records SET state='imported',transaction_id=?,applied_fingerprint=?,proposed_category=?,reason='Categorized by user' WHERE provider_id=?",
    ).run(saved.id, ledgerFingerprint(saved), input.category.trim(), input.id);
  });
}
