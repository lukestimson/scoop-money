import type { AutoBinding, AutoRecord } from "../types/plaidAuto.ts";
import type { IncomeEntry } from "../types/money.ts";
import { transactionFromPlaidReview } from "./plaidReviewCore.ts";

export function hornblowerPayrollIncome(
  binding: AutoBinding,
  record: AutoRecord,
): Partial<IncomeEntry> | null {
  const description = (record.original_description || record.name || "").trim();
  if (
    binding.provider !== "chase" ||
    record.account_id !== binding.accountId ||
    record.pending ||
    record.iso_currency_code !== "USD" ||
    !Number.isFinite(record.amount) ||
    record.amount >= 0 ||
    !/^Hornblower(?:\s+Yacht)?\s+PAYROLL\b/i.test(description)
  )
    return null;
  const transaction = transactionFromPlaidReview(binding, record);
  if (transaction.amount <= 0) return null;
  return {
    date: transaction.date,
    amount: transaction.amount,
    shoot_name: "Hornblower Yacht Payroll",
    company: "Hornblower Yacht",
    income_type: "Bartending",
    notes: transaction.notes,
  };
}

// Do not create a second receipt beside a manually entered or rounded paycheck.
// Income already linked to a different Plaid ID is excluded by the caller, so
// distinct genuine deposits with equal amounts can still be imported separately.
export function possibleExistingPayroll(
  candidate: Partial<IncomeEntry>,
  existing: IncomeEntry[],
): boolean {
  return existing.some(
    (entry) =>
      /\bhornblower\b/i.test(`${entry.company} ${entry.shoot_name}`) &&
      Math.abs(entry.date - candidate.date!) <= 3 * 86400 &&
      (Math.abs(entry.amount - candidate.amount!) <= 100 ||
        Math.abs(entry.date - candidate.date!) < 86400),
  );
}
