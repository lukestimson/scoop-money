import type { AutoBinding, AutoRecord } from "../types/plaidAuto.ts";
import type { IncomeEntry, Transaction } from "../types/money.ts";
import { parseLocalDateToUnix } from "../types/dateParsing.ts";
import { parsePlaidVenmoNote } from "./plaidSpendingCore.ts";

export function transactionFromPlaidReview(
  binding: AutoBinding,
  record: AutoRecord,
): Transaction {
  if (!record.transaction_id || record.account_id !== binding.accountId)
    throw new Error("The payment does not belong to this linked account.");
  const stamp = parseLocalDateToUnix(record.date);
  const amount = -Math.round(record.amount * 100);
  if (
    !stamp ||
    !Number.isSafeInteger(amount) ||
    record.pending ||
    record.iso_currency_code !== "USD"
  )
    throw new Error("Only valid posted USD transactions can be imported.");
  const original = (record.original_description || record.name || "").trim();
  if (!original) throw new Error("The payment description is unavailable.");
  const venmo =
    binding.provider === "venmo" ? parsePlaidVenmoNote(original) : null;
  // Zelle supplies a person and reference rather than a Venmo-style note. Format
  // the person for the existing income converter; retain the bank text in notes.
  const zelle =
    binding.provider === "chase" && amount > 0
      ? /^Zelle payment from (.+\s.+) ([A-Z0-9]{10,})$/.exec(original)
      : null;
  return {
    id: 0,
    account_id: binding.localAccountId,
    date: stamp,
    amount,
    description: venmo
      ? `${venmo.note} (${venmo.counterparty})`
      : zelle
        ? `Zelle payment (${zelle[1]})`
        : original,
    raw_category: record.personal_finance_category?.detailed ?? "",
    mapped_category: "Uncategorized",
    source: "plaid",
    external_id: record.transaction_id,
    income_candidate: amount > 0,
    notes: `Plaid transaction ID: ${record.transaction_id} | Original description: ${original}`,
    created_at: 0,
    updated_at: 0,
  };
}
export function incomeFingerprint(row: Partial<IncomeEntry>): string {
  return JSON.stringify([
    row.date,
    row.shoot_name,
    row.company,
    row.income_type,
    row.amount,
    row.tip ?? null,
    row.notes,
  ]);
}
