// Run in an isolated Electron Node process, bundled by esbuild. Never uses userData.
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  initDatabase,
  getAllAccounts,
  getAllTransactions,
  updateTransaction,
  backupDatabase,
  restoreDatabase,
  getAllIncomeEntries,
  updateIncomeEntry,
  createIncomeEntry,
  runPlaidDatabaseTransaction,
} from "../src/main/database";
import {
  saveAutoConfiguration,
  commitAutoBatch,
  autoStatus,
  getAutoCursor,
  resolveAutoReview,
  undoAutoReview,
} from "../src/main/plaidAutoStore";
import { parseLocalDateToUnix } from "../src/types/dateParsing";
import { previewCapitalOne } from "../src/main/plaidImportCore";
import type {
  AutoBinding,
  AutoRecord,
  AutoBatch,
} from "../src/types/plaidAuto";
async function run(): Promise<void> {
  const profile = mkdtempSync(join(tmpdir(), "scoop-auto-store-test-"));
  initDatabase(profile);
  const account = getAllAccounts().find((a) => a.type === "capital_one")!;
  const binding: AutoBinding = {
    accountId: "provider",
    itemId: "item",
    localAccountId: account.id,
    provider: "capital_one",
    startDate: "2026-11-01",
    name: "Fixture",
  };
  saveAutoConfiguration(true, [binding]);
  const record = (id: string, patch: Partial<AutoRecord> = {}): AutoRecord => ({
    transaction_id: id,
    account_id: "provider",
    name: "Fixture Cafe",
    amount: 10,
    date: "2026-11-04",
    iso_currency_code: "USD",
    pending: false,
    personal_finance_category: {
      primary: "FOOD_AND_DRINK",
      detailed: "FOOD_AND_DRINK_RESTAURANT",
    },
    ...patch,
  });
  const classify = (
    b: AutoBinding,
    r: AutoRecord,
    existing: ReturnType<typeof getAllTransactions>,
  ) =>
    previewCapitalOne({
      accountId: b.accountId,
      accountName: b.name,
      localAccountId: b.localAccountId,
      month: r.date.slice(0, 7),
      records: [r],
      existing: existing.filter((e) => !e.external_id),
      rules: [],
      applyRules: () => null,
    }).rows[0];
  const batch = (records: AutoRecord[], cursor: string): AutoBatch => ({
    added: records,
    modified: [],
    removed: [],
    next_cursor: cursor,
  });
  let result = commitAutoBatch(
    "provider",
    batch(
      [
        record("one"),
        record("two"),
        record("pending", { pending: true }),
        record("unknown", { personal_finance_category: null }),
        record("other", { account_id: "investment" }),
      ],
      "first",
    ),
    classify,
  );
  assert.equal(result.imported, 2);
  assert.equal(getAllTransactions().length, 2);
  assert.ok(getAllTransactions().every((row) => row.source === "plaid"));
  assert.equal(autoStatus().review.length, 1);
  assert.equal(getAutoCursor("provider"), "first");
  commitAutoBatch(
    "provider",
    batch([record("one"), record("two")], "second"),
    classify,
  );
  assert.equal(getAllTransactions().length, 2);
  commitAutoBatch(
    "provider",
    {
      ...batch(
        [record("posted", { pending_transaction_id: "pending" })],
        "third",
      ),
      removed: [{ transaction_id: "pending" }],
    },
    classify,
  );
  assert.equal(getAllTransactions().length, 3);
  commitAutoBatch(
    "provider",
    { ...batch([], "fourth"), modified: [record("one", { amount: 12 })] },
    classify,
  );
  let one = getAllTransactions().find((r) => r.external_id === "one")!;
  assert.equal(one.amount, -1200);
  updateTransaction(one.id, {
    mapped_category: "Business Expenses",
    notes: "User correction",
  });
  commitAutoBatch(
    "provider",
    { ...batch([], "fifth"), modified: [record("one", { amount: 14 })] },
    classify,
  );
  one = getAllTransactions().find((r) => r.external_id === "one")!;
  assert.equal(one.amount, -1200);
  assert.equal(one.notes, "User correction");
  assert.ok(autoStatus().review.some((r) => r.id === "one"));
  commitAutoBatch(
    "provider",
    { ...batch([], "sixth"), removed: [{ transaction_id: "two" }] },
    classify,
  );
  assert.ok(getAllTransactions().some((r) => r.external_id === "two"));
  assert.ok(autoStatus().review.some((r) => r.id === "two"));
  assert.throws(
    () =>
      commitAutoBatch(
        "provider",
        batch([record("rollback-a"), record("rollback-b")], "must-not-commit"),
        (b, r, existing) => {
          if (r.transaction_id === "rollback-b")
            throw new Error("forced failure");
          return classify(b, r, existing);
        },
      ),
    /forced failure/,
  );
  assert.equal(getAutoCursor("provider"), "sixth");
  assert.ok(!getAllTransactions().some((r) => r.external_id === "rollback-a"));
  resolveAutoReview({ id: "unknown", action: "import", category: "Shopping" });
  assert.equal(
    getAllTransactions().filter((r) => r.external_id === "unknown").length,
    1,
  );
  assert.throws(
    () =>
      resolveAutoReview({
        id: "unknown",
        action: "import",
        category: "Shopping",
      }),
    /no longer/,
  );
  commitAutoBatch(
    "provider",
    batch(
      [record("incoming", { amount: -10, personal_finance_category: null })],
      "seven",
    ),
    classify,
  );
  assert.throws(
    () =>
      resolveAutoReview({
        id: "incoming",
        action: "import",
        category: "Shopping",
      }),
    /Incoming/,
  );
  resolveAutoReview({ id: "incoming", action: "exclude" });
  const path = join(profile, "restore.db");
  await backupDatabase(path);
  const before = getAllTransactions().length;
  commitAutoBatch(
    "provider",
    batch([record("after-backup")], "eight"),
    classify,
  );
  assert.equal(getAllTransactions().length, before + 1);
  restoreDatabase(path);
  assert.equal(getAllTransactions().length, before);
  assert.equal(getAutoCursor("provider"), "seven");
  // Exercise the persistent action journal and incoming-money workflow independently
  // of production data or any live bank connection.
  const venmoAccount = getAllAccounts().find(
    (account) => account.type === "venmo",
  )!;
  const venmoBinding: AutoBinding = {
    ...binding,
    accountId: "venmo-provider",
    itemId: "venmo-item",
    localAccountId: venmoAccount.id,
    provider: "venmo",
    name: "Venmo fixture",
  };
  saveAutoConfiguration(true, [venmoBinding]);
  const receipt = (id: string, patch: Partial<AutoRecord> = {}) =>
    record(id, {
      account_id: "venmo-provider",
      name: 'Jamie Friend "Photos!"',
      amount: -25,
      personal_finance_category: null,
      ...patch,
    });
  const baseIncome = getAllIncomeEntries().length;
  const baseUndo = autoStatus().undoCount;
  commitAutoBatch(
    "venmo-provider",
    batch(
      [
        receipt("income-receipt"),
        receipt("tip-receipt"),
        receipt("zelle-receipt", {
          name: "Zelle payment from JUDITH MARQUEZ 31649058696",
        }),
        receipt("expense-undo", { name: "Unknown purpose", amount: 12 }),
      ],
      "v1",
    ),
    classify,
  );
  resolveAutoReview({ id: "income-receipt", action: "income" });
  assert.equal(getAllIncomeEntries().length, baseIncome + 1);
  let savedIncome = getAllIncomeEntries().find(
    (entry) => entry.company === "Jamie Friend",
  )!;
  assert.equal(savedIncome.amount, 2500);
  assert.equal(savedIncome.tip, null);
  assert.ok(
    !getAllTransactions().some((row) => row.external_id === "income-receipt"),
  );
  assert.throws(
    () => resolveAutoReview({ id: "income-receipt", action: "income" }),
    /no longer/,
  );
  commitAutoBatch(
    "venmo-provider",
    batch([receipt("income-receipt")], "v2"),
    classify,
  );
  assert.equal(getAllIncomeEntries().length, baseIncome + 1);
  assert.equal(autoStatus().incomeImported, 1);
  // Undo must leave this unrelated sync and its cursor in place.
  commitAutoBatch(
    "provider",
    batch([record("unrelated-later-sync")], "after-income"),
    classify,
  );
  undoAutoReview();
  assert.equal(getAllIncomeEntries().length, baseIncome);
  assert.ok(autoStatus().review.some((row) => row.id === "income-receipt"));
  assert.ok(
    getAllTransactions().some(
      (row) => row.external_id === "unrelated-later-sync",
    ),
  );
  assert.equal(getAutoCursor("provider"), "after-income");
  resolveAutoReview({ id: "tip-receipt", action: "tip" });
  savedIncome = getAllIncomeEntries().find(
    (entry) => entry.company === "Jamie Friend",
  )!;
  assert.equal(savedIncome.shoot_name, "Photos! tip");
  assert.equal(savedIncome.amount, 2500);
  assert.equal(savedIncome.tip, 2500);
  const originalNotes = savedIncome.notes;
  updateIncomeEntry(savedIncome.id, { notes: "Later manual edit" });
  const undoBeforeFailure = autoStatus().undoCount;
  assert.throws(() => undoAutoReview(), /income was edited/);
  assert.equal(autoStatus().undoCount, undoBeforeFailure);
  updateIncomeEntry(savedIncome.id, { notes: originalNotes });
  undoAutoReview();
  assert.equal(getAllIncomeEntries().length, baseIncome);
  // Provider changes to converted income must never insert a second entry.
  resolveAutoReview({ id: "income-receipt", action: "income" });
  commitAutoBatch(
    "venmo-provider",
    {
      ...batch([], "v3"),
      modified: [receipt("income-receipt", { amount: -30 })],
    },
    classify,
  );
  assert.equal(getAllIncomeEntries().length, baseIncome + 1);
  assert.ok(
    autoStatus().review.find((row) => row.id === "income-receipt")?.hasLedger,
  );
  assert.throws(
    () => resolveAutoReview({ id: "income-receipt", action: "income" }),
    /already has/,
  );
  resolveAutoReview({ id: "tip-receipt", action: "exclude" });
  resolveAutoReview({
    id: "expense-undo",
    action: "import",
    category: "Entertainment",
  });
  assert.ok(
    getAllTransactions().some((row) => row.external_id === "expense-undo"),
  );
  undoAutoReview();
  assert.ok(
    !getAllTransactions().some((row) => row.external_id === "expense-undo"),
  );
  undoAutoReview();
  assert.ok(autoStatus().review.some((row) => row.id === "tip-receipt"));
  assert.ok(autoStatus().undoCount > baseUndo);
  assert.throws(
    () => resolveAutoReview({ id: "expense-undo", action: "income" }),
    /Only incoming/,
  );
  const chaseAccount = getAllAccounts().find(
    (account) => account.type === "chase",
  )!;
  saveAutoConfiguration(true, [
    {
      ...binding,
      accountId: "chase-provider",
      itemId: "chase-item",
      localAccountId: chaseAccount.id,
      provider: "chase",
      name: "Chase fixture",
    },
  ]);
  commitAutoBatch(
    "chase-provider",
    batch(
      [
        record("zelle-tip", {
          account_id: "chase-provider",
          name: "Zelle payment from JUDITH MARQUEZ 31649058696",
          amount: -20,
          personal_finance_category: null,
        }),
      ],
      "c1",
    ),
    classify,
  );
  resolveAutoReview({ id: "zelle-tip", action: "tip" });
  const zelleIncome = getAllIncomeEntries().find(
    (entry) => entry.company === "JUDITH MARQUEZ",
  )!;
  assert.equal(zelleIncome.amount, 2000);
  assert.equal(zelleIncome.tip, 2000);
  undoAutoReview();
  assert.ok(
    !getAllIncomeEntries().some((entry) => entry.id === zelleIncome.id),
  );
  const payroll = (id: string, patch: Partial<AutoRecord> = {}) =>
    record(id, {
      account_id: "chase-provider",
      name: "Hornblower Yacht PAYROLL PPD ID: 1942699024",
      amount: -314.13,
      date: "2026-11-27",
      personal_finance_category: {
        primary: "INCOME",
        detailed: "INCOME_SALARY",
      },
      ...patch,
    });
  const payrollBefore = getAllIncomeEntries().length;
  commitAutoBatch(
    "chase-provider",
    batch([payroll("auto-payroll")], "pay1"),
    classify,
  );
  let payrollEntries = getAllIncomeEntries().filter(
    (entry) => entry.company === "Hornblower Yacht",
  );
  assert.equal(getAllIncomeEntries().length, payrollBefore + 1);
  assert.equal(payrollEntries[0].amount, 31413);
  assert.equal(payrollEntries[0].income_type, "Bartending");
  assert.ok(
    !getAllTransactions().some((row) => row.external_id === "auto-payroll"),
  );
  commitAutoBatch(
    "chase-provider",
    batch([payroll("auto-payroll")], "pay2"),
    classify,
  );
  assert.equal(getAllIncomeEntries().length, payrollBefore + 1);
  commitAutoBatch(
    "chase-provider",
    batch([payroll("distinct-payroll-id")], "pay3"),
    classify,
  );
  assert.equal(getAllIncomeEntries().length, payrollBefore + 2);
  createIncomeEntry({
    date: parseLocalDateToUnix("2026-11-13")!,
    amount: 152200,
    company: "Hornblower Yacht",
    shoot_name: "Hornblower Yacht Payroll",
    income_type: "Bartending",
  });
  commitAutoBatch(
    "chase-provider",
    batch(
      [
        payroll("manual-payroll-possible-duplicate", {
          date: "2026-11-13",
          amount: -1521.95,
        }),
      ],
      "pay4",
    ),
    classify,
  );
  assert.equal(getAllIncomeEntries().length, payrollBefore + 3);
  assert.match(
    autoStatus().review.find(
      (row) => row.id === "manual-payroll-possible-duplicate",
    )!.reason,
    /Possible existing Hornblower/,
  );
  const queuedPayroll = payroll("queued-payroll", {
    date: "2026-11-20",
    amount: -500,
  });
  runPlaidDatabaseTransaction((db) => {
    db.prepare(
      "INSERT INTO plaid_auto_records(provider_id,item_id,provider_account_id,payload,state,reason) VALUES(?,?,?,?,?,?)",
    ).run(
      "queued-payroll",
      "chase-item",
      "chase-provider",
      JSON.stringify(queuedPayroll),
      "review",
      "Incoming payroll awaiting review",
    );
  });
  commitAutoBatch("chase-provider", batch([], "pay5"), classify);
  assert.equal(getAllIncomeEntries().length, payrollBefore + 4);
  assert.ok(!autoStatus().review.some((row) => row.id === "queued-payroll"));
  commitAutoBatch(
    "chase-provider",
    batch([payroll("historical-payroll", { date: "2026-10-30" })], "pay6"),
    classify,
  );
  assert.equal(getAllIncomeEntries().length, payrollBefore + 4);
  resolveAutoReview({ id: "expense-undo", action: "exclude" });
  assert.ok(autoStatus().excluded.some((row) => row.id === "expense-undo"));
  resolveAutoReview({ id: "expense-undo", action: "restore" });
  assert.ok(autoStatus().review.some((row) => row.id === "expense-undo"));
  undoAutoReview();
  assert.ok(autoStatus().excluded.some((row) => row.id === "expense-undo"));
  undoAutoReview();
  assert.ok(autoStatus().review.some((row) => row.id === "expense-undo"));
  const undoBackup = join(profile, "undo-restore.db");
  await backupDatabase(undoBackup);
  const savedUndoCount = autoStatus().undoCount;
  resolveAutoReview({ id: "tip-receipt", action: "tip" });
  restoreDatabase(undoBackup);
  assert.equal(autoStatus().undoCount, savedUndoCount);
  assert.ok(autoStatus().review.some((row) => row.id === "tip-receipt"));
  console.log(
    "PASS: atomic imports/cursors, distinct repeats, replay, pending posting, local edit protection, removals, rollback, review resolution, income/tips, persistent scoped undo, edited-income protection, replay and backup restoration. Disposable profile: " +
      profile,
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
