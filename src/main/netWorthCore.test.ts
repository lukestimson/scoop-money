import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mergeWorthSnapshot,
  recordWorthPoint,
  validateManualWorth,
  worthTotals,
} from "./netWorthCore.ts";
import type { NetWorthState, WorthAccount } from "../types/netWorth.ts";
import type { PlaidAccountSnapshot } from "../types/plaid.ts";
const account = (overrides: Partial<WorthAccount> = {}): WorthAccount => ({
  id: "manual:roth",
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
  ...overrides,
});
const state = (): NetWorthState => ({
  accounts: [account()],
  history: [],
  errors: [],
  lastAttemptAt: null,
  lastSuccessAt: null,
});
const provider = (overrides = {}) => ({
  id: "broker",
  name: "Brokerage",
  mask: "1234",
  type: "investment",
  subtype: "brokerage",
  current: 10000.12,
  available: 12,
  limit: null,
  currency: "USD",
  unofficialCurrency: null,
  balanceUpdatedAt: null,
  ...overrides,
});
const snapshot = (accounts = [provider()]): PlaidAccountSnapshot => ({
  environment: "production",
  fetchedAt: "2026-11-30T20:00:00Z",
  balanceSource: "cached",
  items: [{ itemId: "item", institution: "Robinhood", error: null, accounts }],
});

test("investment valuation uses total current value, not cash available; deduplicates provider IDs", () => {
  const result = mergeWorthSnapshot(
    state(),
    snapshot([provider(), provider()]),
  );
  assert.equal(result.accounts.length, 2);
  assert.equal(result.accounts[1].amount, 1000012);
  assert.equal(worthTotals(result.accounts).netWorth, 1300012);
  assert.equal(result.accounts[1].balanceUpdatedAt, null);
});
test("cash, savings, crypto, and signed credit balances classify correctly", () => {
  const next = mergeWorthSnapshot(
    state(),
    snapshot([
      provider({
        id: "savings",
        type: "depository",
        subtype: "savings",
        current: 100,
      }),
      provider({
        id: "cash",
        type: "depository",
        subtype: "checking",
        current: 20,
      }),
      provider({ id: "crypto", subtype: "crypto exchange", current: 30 }),
      provider({
        id: "debt",
        type: "credit",
        subtype: "credit card",
        current: 10,
      }),
    ]),
  );
  assert.deepEqual(
    next.accounts.map((a) => a.category),
    ["investments", "savings", "cash", "crypto", "debt"],
  );
  assert.deepEqual(worthTotals(next.accounts), {
    assets: 315000,
    debt: 1000,
    netWorth: 314000,
    complete: true,
  });
  assert.equal(
    worthTotals([account({ category: "debt", amount: -1000 })]).netWorth,
    1000,
  );
});
test("failed institution preserves last-known account and prevents misleading history", () => {
  const previous = recordWorthPoint(
    mergeWorthSnapshot(state(), snapshot()),
    new Date("2026-11-30T20:00:00Z"),
  );
  const failed = snapshot();
  failed.items[0].error = "Plaid: ITEM_LOGIN_REQUIRED";
  failed.items[0].accounts = [];
  const result = mergeWorthSnapshot(previous, failed);
  assert.equal(result.accounts[1].stale, true);
  assert.equal(result.accounts[1].amount, 1000012);
  assert.equal(worthTotals(result.accounts).complete, false);
  assert.equal(
    recordWorthPoint(result, new Date("2026-12-01T20:00:00Z")).history.length,
    1,
  );
  assert.equal(result.lastSuccessAt, previous.lastSuccessAt);
});
test("null, unsupported currency and unknown account types prevent a complete snapshot", () => {
  for (const overrides of [
    { current: null },
    { currency: "EUR" },
    { type: "other" },
  ]) {
    const result = mergeWorthSnapshot(state(), snapshot([provider(overrides)]));
    assert.equal(worthTotals(result.accounts).complete, false);
    assert.equal(recordWorthPoint(result).history.length, 0);
  }
});
test("daily history uses Los Angeles date, replaces same day, and never backfills", () => {
  let next = recordWorthPoint(state(), new Date("2026-12-01T00:15:00Z"));
  assert.equal(next.history[0].day, "2026-11-30");
  next.accounts[0].amount = 400000;
  next = recordWorthPoint(next, new Date("2026-12-01T07:59:00Z"));
  assert.equal(next.history.length, 1);
  assert.equal(next.history[0].netWorth, 400000);
  next = recordWorthPoint(next, new Date("2026-12-01T08:01:00Z"));
  assert.deepEqual(
    next.history.map((p) => p.day),
    ["2026-11-30", "2026-12-01"],
  );
});
test("manual account validation rejects invalid balances, categories, and provider ID edits", () => {
  const input = {
    name: " Roth IRA ",
    institution: " Fidelity ",
    category: "investments" as const,
    amount: 300000,
  };
  assert.equal(validateManualWorth(input).name, "Roth IRA");
  for (const value of [NaN, Infinity, 3.5, -100, 1e15])
    assert.throws(() => validateManualWorth({ ...input, amount: value }));
  assert.throws(() =>
    validateManualWorth({ ...input, id: "provider-account" }),
  );
  assert.throws(() => validateManualWorth({ ...input, name: " " }));
});
test("successful recovery removes stale state and permits a new snapshot", () => {
  const before = mergeWorthSnapshot(state(), snapshot());
  before.accounts[1].stale = true;
  before.errors = ["failed"];
  const next = mergeWorthSnapshot(before, snapshot());
  assert.equal(next.errors.length, 0);
  assert.equal(worthTotals(next.accounts).complete, true);
  assert.equal(recordWorthPoint(next).history.length, 1);
});

test("a failed duplicate institution Item does not duplicate or mark a healthy account stale", () => {
  const previous = mergeWorthSnapshot(state(), snapshot());
  const next = snapshot();
  next.items.unshift({
    itemId: "second-item",
    institution: "Robinhood",
    error: "Plaid: ITEM_LOGIN_REQUIRED",
    accounts: [],
  });
  const result = mergeWorthSnapshot(previous, next);
  assert.equal(result.accounts.filter((a) => a.id === "broker").length, 1);
  assert.equal(result.accounts.find((a) => a.id === "broker")!.stale, false);
  assert.equal(worthTotals(result.accounts).netWorth, 1300012);
  assert.equal(recordWorthPoint(result).history.length, 0);
});
