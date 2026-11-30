import test from "node:test";
import assert from "node:assert/strict";
import {
  hornblowerPayrollIncome,
  possibleExistingPayroll,
} from "./plaidPayrollCore.ts";
import { parseLocalDateToUnix } from "../types/dateParsing.ts";
import type { AutoBinding, AutoRecord } from "../types/plaidAuto.ts";
import type { IncomeEntry } from "../types/money.ts";
const binding: AutoBinding = {
  accountId: "checking",
  itemId: "chase",
  localAccountId: 1,
  provider: "chase",
  startDate: "2026-11-01",
  name: "Chase",
};
const record: AutoRecord = {
  account_id: "checking",
  transaction_id: "payroll",
  name: "Hornblower Yacht PAYROLL PPD ID: 1942699024",
  amount: -314.13,
  date: "2026-11-27",
  pending: false,
  iso_currency_code: "USD",
};
test("incoming Hornblower payroll becomes explicit Hornblower/Bartending income with exact cents", () => {
  const income = hornblowerPayrollIncome(binding, record)!;
  assert.equal(income.company, "Hornblower Yacht");
  assert.equal(income.income_type, "Bartending");
  assert.equal(income.shoot_name, "Hornblower Yacht Payroll");
  assert.equal(income.amount, 31413);
  assert.match(income.notes!, /payroll/);
  assert.equal(income.tip, undefined);
});
test("rule excludes unrelated payroll, reimbursements, outgoing money, pending and non-USD entries", () => {
  for (const patch of [
    { name: "Other company PAYROLL" },
    { name: "Hornblower Yacht reimbursement" },
    { amount: 314.13 },
    { pending: true },
    { iso_currency_code: "EUR" },
  ])
    assert.equal(
      hornblowerPayrollIncome(binding, { ...record, ...patch }),
      null,
    );
  assert.equal(
    hornblowerPayrollIncome({ ...binding, provider: "venmo" }, record),
    null,
  );
  assert.equal(
    hornblowerPayrollIncome(binding, {
      ...record,
      account_id: "other-account",
    }),
    null,
  );
});
test("previous manually entered or rounded paychecks are duplicate warnings, without changing them", () => {
  const candidate = hornblowerPayrollIncome(binding, record)!;
  const existing = {
    ...candidate,
    id: 1,
    amount: 31400,
    created_at: 1,
    updated_at: 1,
  } as IncomeEntry;
  assert.equal(possibleExistingPayroll(candidate, [existing]), true);
  assert.equal(
    possibleExistingPayroll(candidate, [
      { ...existing, company: "Another employer", shoot_name: "Other payroll" },
    ]),
    false,
  );
  assert.equal(
    possibleExistingPayroll(candidate, [
      { ...existing, date: parseLocalDateToUnix("2026-10-30")! },
    ]),
    false,
  );
});
