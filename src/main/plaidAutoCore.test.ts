import test from "node:test";
import assert from "node:assert/strict";
import {
  fetchSyncBatch,
  ledgerFingerprint,
  finalBatchRecords,
} from "./plaidAutoCore.ts";
import { normalizeRows } from "./importerCore.ts";
import { parseLocalDateToUnix } from "../types/dateParsing.ts";
import type { AutoRecord } from "../types/plaidAuto.ts";
const record = (id: string) =>
  ({
    transaction_id: id,
    account_id: "account",
    name: "Cafe",
    amount: 10,
    date: "2026-11-04",
    pending: false,
    iso_currency_code: "USD",
  }) as AutoRecord;
const page = (id: string, cursor: string, more = false) => ({
  added: [record(id)],
  modified: [],
  removed: [],
  next_cursor: cursor,
  has_more: more,
});
test("sync collects all pages including modifications and removals before exposing a cursor", async () => {
  const requests: Array<string | undefined> = [];
  const result = await fetchSyncBatch("old", async (cursor) => {
    requests.push(cursor);
    return cursor === "old"
      ? page("a", "next", true)
      : {
          ...page("b", "done"),
          modified: [record("c")],
          removed: [{ transaction_id: "pending" }],
        };
  });
  assert.deepEqual(requests, ["old", "next"]);
  assert.equal(result.added.length, 2);
  assert.equal(result.modified.length, 1);
  assert.equal(result.removed.length, 1);
  assert.equal(result.next_cursor, "done");
});
test("mutation pagination retry discards partial results and restarts from original cursor", async () => {
  const requests: Array<string | undefined> = [];
  let attempt = 0;
  const result = await fetchSyncBatch("old", async (cursor) => {
    requests.push(cursor);
    if (cursor === "old")
      return page(++attempt === 1 ? "discard" : "retain", "next", true);
    if (attempt === 1)
      throw new Error("Plaid: TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION");
    return page("tail", "done");
  });
  assert.deepEqual(requests, ["old", "next", "old", "next"]);
  assert.deepEqual(
    result.added.map((r) => r.transaction_id),
    ["retain", "tail"],
  );
});
test("non-mutation errors and non-advancing cursors fail the batch", async () => {
  await assert.rejects(
    fetchSyncBatch("old", async () => {
      throw new Error("offline");
    }),
    /offline/,
  );
  await assert.rejects(
    fetchSyncBatch("old", async () => page("a", "old", true)),
    /advance/,
  );
});
test("modified versions replace added versions by ID without collapsing distinct identical payments", () => {
  const latest = { ...record("a"), amount: 12 };
  const result = finalBatchRecords({
    added: [record("a"), record("b")],
    modified: [latest],
    removed: [],
    next_cursor: "c",
  });
  assert.equal(result.size, 2);
  assert.equal(result.get("a")?.amount, 12);
});
test("manual category and notes edits change the imported ledger fingerprint", () => {
  const r = {
    date: 1,
    amount: -1000,
    mapped_category: "Dining",
    notes: "original",
  };
  assert.notEqual(
    ledgerFingerprint(r),
    ledgerFingerprint({ ...r, mapped_category: "Business Expenses" }),
  );
  assert.notEqual(
    ledgerFingerprint(r),
    ledgerFingerprint({ ...r, notes: "my correction" }),
  );
});
test("Capital One CSV ownership uses posted date at cutover while preserving ordinary CSV imports", () => {
  const row = {
    __provider: "capital_one",
    "Transaction Date": "2026-10-31",
    "Posted Date": "2026-11-02",
    "Card No.": "9518",
    Description: "Cafe",
    Category: "Dining",
    Debit: "10",
    Credit: "",
  };
  const deps = {
    applyRules: () => null,
    transactionExists: () => false,
    capitalOneImportRules: [],
  };
  assert.equal(normalizeRows([row], deps).toCreate.length, 1);
  const result = normalizeRows([row], {
    ...deps,
    cutoverDate: parseLocalDateToUnix("2026-11-01")!,
  });
  assert.equal(result.toCreate.length, 0);
  assert.equal(result.skipped, 1);
});
