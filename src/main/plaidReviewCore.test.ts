import test from "node:test";
import assert from "node:assert/strict";
import {
  transactionFromPlaidReview,
  incomeFingerprint,
} from "./plaidReviewCore.ts";
import { incomeDataFromPositiveTransaction } from "./transactionIncomeTransfer.ts";
import type { AutoBinding, AutoRecord } from "../types/plaidAuto.ts";
const binding: AutoBinding = {
  accountId: "venmo",
  itemId: "item",
  localAccountId: 4,
  provider: "venmo",
  startDate: "2026-11-01",
  name: "Venmo",
};
const record = (patch: Partial<AutoRecord> = {}): AutoRecord => ({
  transaction_id: "receipt",
  account_id: "venmo",
  date: "2026-11-16",
  name: 'Jamie Friend "Portrait session tip"',
  amount: -25,
  pending: false,
  iso_currency_code: "USD",
  ...patch,
});
test("Plaid Venmo conversion reuses the CSV income and tip mapper, preserving amount and evidence", () => {
  const transaction = transactionFromPlaidReview(binding, record());
  const income = incomeDataFromPositiveTransaction(transaction);
  const tip = incomeDataFromPositiveTransaction(transaction, { isTip: true });
  assert.equal(income.amount, 2500);
  assert.equal(income.company, "Jamie Friend");
  assert.equal(income.shoot_name, "Portrait session tip");
  assert.equal(tip.shoot_name, "Portrait session tip");
  assert.equal(tip.tip, 2500);
  assert.equal(tip.amount, 2500);
  assert.match(tip.notes!, /Plaid transaction ID: receipt/);
  assert.equal(income.date, transaction.date);
});
test("Zelle receipts get a readable person name and keep their bank reference in notes", () => {
  const transaction = transactionFromPlaidReview(
    { ...binding, provider: "chase" },
    record({ name: "Zelle payment from JUDITH MARQUEZ 31649058696" }),
  );
  const tip = incomeDataFromPositiveTransaction(transaction, { isTip: true });
  assert.equal(tip.company, "JUDITH MARQUEZ");
  assert.equal(tip.shoot_name, "Zelle payment tip");
  assert.equal(tip.tip, 2500);
  assert.match(tip.notes!, /31649058696/);
});
test("invalid dates, currencies, pending entries and unsafe amounts cannot create records", () => {
  for (const patch of [
    { date: "2026-02-31" },
    { iso_currency_code: "EUR" },
    { pending: true },
    { amount: NaN },
  ])
    assert.throws(
      () => transactionFromPlaidReview(binding, record(patch)),
      /valid posted/,
    );
});
test("income undo fingerprint detects financial and note edits without blocking timestamp-only changes", () => {
  const entry = {
    date: 1,
    shoot_name: "Tip",
    company: "Friend",
    income_type: "Other",
    amount: 2500,
    tip: 2500,
    notes: "original",
  };
  assert.notEqual(
    incomeFingerprint(entry),
    incomeFingerprint({ ...entry, amount: 3000 }),
  );
  assert.notEqual(
    incomeFingerprint(entry),
    incomeFingerprint({ ...entry, notes: "edited" }),
  );
  assert.equal(
    incomeFingerprint(entry),
    incomeFingerprint({ ...entry, updated_at: 200 }),
  );
});
