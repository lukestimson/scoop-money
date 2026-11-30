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
} from "../src/main/database";
import {
  saveAutoConfiguration,
  commitAutoBatch,
  autoStatus,
  getAutoCursor,
  resolveAutoReview,
} from "../src/main/plaidAutoStore";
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
  assert.ok(getAllTransactions().every(row=>row.source==='plaid'));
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
  console.log(
    "PASS: atomic imports/cursors, distinct repeats, replay, pending posting, local edit protection, removals, rollback, review resolution, incoming guard, and backup restoration. Disposable profile: " +
      profile,
  );
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
