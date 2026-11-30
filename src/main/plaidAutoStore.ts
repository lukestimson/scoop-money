import {
  runPlaidDatabaseTransaction,
  getAllTransactions,
  createTransaction,
  updateTransaction,
  updateAccount,
  createIncomeEntry,
  getAllIncomeEntries,
  deleteIncomeEntry,
  deleteTransaction,
} from "./database";
import { ledgerFingerprint, finalBatchRecords } from "./plaidAutoCore";
import { parseLocalDateToUnix } from "../types/dateParsing";
import {
  transactionFromPlaidReview,
  incomeFingerprint,
} from "./plaidReviewCore";
import { incomeDataFromPositiveTransaction } from "./transactionIncomeTransfer";
import type {
  AutoBinding,
  AutoBatch,
  AutoRecord,
  AutoStatus,
  ReviewResolution,
} from "../types/plaidAuto";
import type { PlaidImportPreview } from "../types/plaidImport";
import type { Transaction, IncomeEntry } from "../types/money";
import {
  hornblowerPayrollIncome,
  possibleExistingPayroll,
} from "./plaidPayrollCore";
interface Cached {
  provider_id: string;
  payload: string;
  state: string;
  reason: string;
  transaction_id: number | null;
  applied_fingerprint: string | null;
  proposed_category: string;
  income_entry_id: number | null;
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
    incomeImported: (
      db
        .prepare(
          "SELECT count(*) AS n FROM plaid_auto_records WHERE income_entry_id IS NOT NULL",
        )
        .get() as { n: number }
    ).n,
    undoCount: (
      db
        .prepare(
          "SELECT count(*) AS n FROM plaid_review_actions WHERE undone=0",
        )
        .get() as { n: number }
    ).n,
    excluded: (
      db
        .prepare(
          "SELECT * FROM plaid_auto_records WHERE state='ignored' ORDER BY provider_id",
        )
        .all() as Array<Cached & { provider_account_id: string }>
    ).flatMap((r) => {
      const source = JSON.parse(r.payload) as AutoRecord;
      const binding = bindings.find(
        (b) => b.accountId === r.provider_account_id,
      );
      if (!binding || source.date < binding.startDate) return [];
      return [
        {
          id: r.provider_id,
          account: binding.name,
          date: source.date,
          description: source.original_description || source.name,
          amount: -Math.round(source.amount * 100),
          category: r.proposed_category,
          reason: r.reason,
          hasLedger: !!r.transaction_id || !!r.income_entry_id,
        },
      ];
    }),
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
        hasLedger: !!r.transaction_id || !!r.income_entry_id,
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
    // A new payroll rule also applies to payments already waiting in review,
    // without rewinding the provider cursor or revisiting explicit exclusions.
    for (const cached of db
      .prepare(
        "SELECT * FROM plaid_auto_records WHERE provider_account_id=? AND state='review' AND transaction_id IS NULL AND income_entry_id IS NULL",
      )
      .all(accountId) as Cached[]) {
      const record = JSON.parse(cached.payload) as AutoRecord;
      const binding = bindings.find((b) => b.accountId === record.account_id);
      if (
        binding &&
        !records.has(record.transaction_id) &&
        !removed.has(record.transaction_id) &&
        hornblowerPayrollIncome(binding, record)
      )
        records.set(record.transaction_id, record);
    }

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
          cached.transaction_id || cached.income_entry_id
            ? "review"
            : "removed",
          cached.transaction_id || cached.income_entry_id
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
      if (cached?.income_entry_id) {
        const previous = JSON.parse(cached.payload) as AutoRecord;
        const unchanged =
          previous.amount === record.amount &&
          previous.date === record.date &&
          previous.iso_currency_code === record.iso_currency_code &&
          previous.pending === record.pending &&
          (previous.original_description || previous.name) ===
            (record.original_description || record.name) &&
          !removed.has(record.transaction_id);
        const savedIncome = getAllIncomeEntries().find(
          (entry) => entry.id === cached.income_entry_id,
        );
        const keepResolved =
          unchanged &&
          !!savedIncome &&
          (cached.state === "income" || cached.state === "tip");
        db.prepare(
          "UPDATE plaid_auto_records SET payload=?,state=?,reason=? WHERE provider_id=?",
        ).run(
          JSON.stringify(record),
          keepResolved ? cached.state : "review",
          keepResolved
            ? cached.reason
            : "Provider changed a payment already recorded as income; reconcile the saved income entry",
          record.transaction_id,
        );
        continue;
      }

      const payroll =
        record.date >= binding.startDate &&
        !removed.has(record.transaction_id) &&
        !cached?.transaction_id
          ? hornblowerPayrollIncome(binding, record)
          : null;
      let payrollDuplicate = false;
      if (payroll) {
        const linkedIncomeIds = new Set(
          (
            db
              .prepare(
                "SELECT income_entry_id FROM plaid_auto_records WHERE income_entry_id IS NOT NULL",
              )
              .all() as Array<{ income_entry_id: number }>
          ).map((row) => row.income_entry_id),
        );
        payrollDuplicate = possibleExistingPayroll(
          payroll,
          getAllIncomeEntries().filter(
            (entry) => !linkedIncomeIds.has(entry.id),
          ),
        );
        if (!payrollDuplicate) {
          const income = createIncomeEntry(payroll);
          db.prepare(
            `INSERT INTO plaid_auto_records(provider_id,item_id,provider_account_id,payload,state,reason,proposed_category,income_entry_id) VALUES(?,?,?,?,?,?,?,?)
            ON CONFLICT(provider_id) DO UPDATE SET payload=excluded.payload,state=excluded.state,reason=excluded.reason,proposed_category=excluded.proposed_category,income_entry_id=excluded.income_entry_id`,
          ).run(
            record.transaction_id,
            binding.itemId,
            binding.accountId,
            JSON.stringify(record),
            "income",
            "Hornblower payroll automatically imported as Bartending income",
            "Bartending",
            income.id,
          );
          continue;
        }
      }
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
      if (payrollDuplicate) {
        state = "review";
        reason =
          "Possible existing Hornblower income entry; compare the saved paycheck before importing again";
      }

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
export function resolveAutoReview(input: ReviewResolution): void {
  runPlaidDatabaseTransaction((db) => {
    const cached = db
      .prepare(
        "SELECT * FROM plaid_auto_records WHERE provider_id=? AND state=?",
      )
      .get(input.id, input.action === "restore" ? "ignored" : "review") as
      | (Cached & { provider_account_id: string })
      | undefined;
    if (!cached) throw new Error("This review item is no longer available.");
    let createdTransaction: Transaction | null = null;
    let createdIncome: IncomeEntry | null = null;
    if (input.action === "restore") {
      db.prepare(
        "UPDATE plaid_auto_records SET state='review',reason='Returned to review by user' WHERE provider_id=?",
      ).run(input.id);
    } else if (input.action === "exclude") {
      db.prepare(
        "UPDATE plaid_auto_records SET state='ignored',reason='Excluded by user' WHERE provider_id=?",
      ).run(input.id);
    } else {
      if (!["import", "income", "tip"].includes(input.action))
        throw new Error("Choose an import or exclude action.");
      if (cached.transaction_id || cached.income_entry_id)
        throw new Error(
          "This payment already has a saved record. Reconcile it before creating another.",
        );
      if (/removed/i.test(cached.reason))
        throw new Error("A removed provider transaction cannot be imported.");
      const record = JSON.parse(cached.payload) as AutoRecord;
      const binding = getAutoBindings().find(
        (b) => b.accountId === cached.provider_account_id,
      );
      if (!binding) throw new Error("This account mapping is unavailable.");
      const transaction = transactionFromPlaidReview(binding, record);
      if (input.action === "income" || input.action === "tip") {
        if (transaction.amount <= 0)
          throw new Error(
            "Only incoming payments can be imported as income or tips.",
          );
        createdIncome = createIncomeEntry(
          (input.action === "income"
            ? hornblowerPayrollIncome(binding, record)
            : null) ??
            incomeDataFromPositiveTransaction(transaction, {
              isTip: input.action === "tip",
            }),
        );
        db.prepare(
          "UPDATE plaid_auto_records SET state=?,income_entry_id=?,reason=? WHERE provider_id=?",
        ).run(
          input.action,
          createdIncome.id,
          input.action === "tip"
            ? "Imported as tip income"
            : "Imported as income",
          input.id,
        );
      } else {
        if (transaction.amount >= 0)
          throw new Error(
            "Incoming funds must be imported as income or tip, or excluded as a reimbursement/transfer.",
          );
        if (
          typeof input.category !== "string" ||
          !input.category.trim() ||
          input.category.trim() === "Uncategorized"
        )
          throw new Error("Choose a category before importing.");
        createdTransaction = createTransaction({
          ...transaction,
          mapped_category: input.category.trim(),
          income_candidate: false,
        });
        db.prepare(
          "UPDATE plaid_auto_records SET state='imported',transaction_id=?,applied_fingerprint=?,proposed_category=?,reason='Categorized by user' WHERE provider_id=?",
        ).run(
          createdTransaction.id,
          ledgerFingerprint(createdTransaction),
          input.category.trim(),
          input.id,
        );
      }
    }
    const after = db
      .prepare("SELECT * FROM plaid_auto_records WHERE provider_id=?")
      .get(input.id);
    db.prepare(
      `INSERT INTO plaid_review_actions(provider_id,before_record,after_record,transaction_id,transaction_fingerprint,income_id,income_fingerprint,created_at)
      VALUES(?,?,?,?,?,?,?,?)`,
    ).run(
      input.id,
      JSON.stringify(cached),
      JSON.stringify(after),
      createdTransaction?.id ?? null,
      createdTransaction ? ledgerFingerprint(createdTransaction) : null,
      createdIncome?.id ?? null,
      createdIncome ? incomeFingerprint(createdIncome) : null,
      Math.floor(Date.now() / 1000),
    );
  });
}

// Scoped undo leaves cursors, unrelated syncs, and other records alone. It never
// discards a history entry on failure, and refuses to erase later user edits.
export function undoAutoReview(): void {
  runPlaidDatabaseTransaction((db) => {
    const action = db
      .prepare(
        "SELECT * FROM plaid_review_actions WHERE undone=0 ORDER BY id DESC LIMIT 1",
      )
      .get() as
      | {
          id: number;
          provider_id: string;
          before_record: string;
          after_record: string;
          transaction_id: number | null;
          transaction_fingerprint: string | null;
          income_id: number | null;
          income_fingerprint: string | null;
        }
      | undefined;
    if (!action) throw new Error("No review actions to undo.");
    const current = db
      .prepare("SELECT * FROM plaid_auto_records WHERE provider_id=?")
      .get(action.provider_id);
    if (JSON.stringify(current) !== action.after_record)
      throw new Error(
        "This payment changed after review. Its newer changes were preserved; reconcile it before undoing.",
      );
    if (action.transaction_id) {
      const transaction = getAllTransactions().find(
        (row) => row.id === action.transaction_id,
      );
      if (
        !transaction ||
        ledgerFingerprint(transaction) !== action.transaction_fingerprint
      )
        throw new Error(
          "The imported transaction was edited or deleted. Its changes were preserved; undo is still available after reconciliation.",
        );
    }
    if (action.income_id) {
      const income = getAllIncomeEntries().find(
        (row) => row.id === action.income_id,
      );
      if (!income || incomeFingerprint(income) !== action.income_fingerprint)
        throw new Error(
          "The imported income was edited or deleted. Its changes were preserved; undo is still available after reconciliation.",
        );
    }
    if (action.transaction_id) deleteTransaction(action.transaction_id);
    if (action.income_id) deleteIncomeEntry(action.income_id);
    const before = JSON.parse(action.before_record) as Cached;
    db.prepare(
      "UPDATE plaid_auto_records SET payload=?,state=?,reason=?,proposed_category=?,transaction_id=?,applied_fingerprint=?,income_entry_id=? WHERE provider_id=?",
    ).run(
      before.payload,
      before.state,
      before.reason,
      before.proposed_category,
      before.transaction_id,
      before.applied_fingerprint,
      before.income_entry_id,
      action.provider_id,
    );
    db.prepare("UPDATE plaid_review_actions SET undone=1 WHERE id=?").run(
      action.id,
    );
  });
}
