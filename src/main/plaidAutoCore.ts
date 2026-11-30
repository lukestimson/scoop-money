import type { AutoBatch, AutoRecord } from "../types/plaidAuto.ts";
import type { Transaction } from "../types/money.ts";
export function ledgerFingerprint(row: Partial<Transaction>): string {
  return JSON.stringify([
    row.date,
    row.description,
    row.amount,
    row.mapped_category,
    row.raw_category,
    row.notes,
    row.account_id,
    row.external_id,
    row.source,
    row.income_candidate,
  ]);
}
export async function fetchSyncBatch(
  cursor: string | null,
  request: (
    cursor: string | undefined,
  ) => Promise<AutoBatch & { has_more: boolean }>,
): Promise<AutoBatch> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let current = cursor ?? undefined;
    const result: AutoBatch = {
      added: [],
      modified: [],
      removed: [],
      next_cursor: cursor ?? "",
    };
    const seen = new Set<string>();
    try {
      for (let page = 0; page < 100; page++) {
        const response = await request(current);
        if (
          !Array.isArray(response.added) ||
          !Array.isArray(response.modified) ||
          !Array.isArray(response.removed) ||
          typeof response.next_cursor !== "string" ||
          typeof response.has_more !== "boolean"
        )
          throw new Error("Invalid Plaid sync response.");
        result.added.push(...response.added);
        result.modified.push(...response.modified);
        result.removed.push(...response.removed);
        result.next_cursor = response.next_cursor;
        if (!response.has_more) return result;
        if (
          !response.next_cursor ||
          response.next_cursor === current ||
          seen.has(response.next_cursor)
        )
          throw new Error("Plaid cursor did not advance.");
        seen.add(response.next_cursor);
        current = response.next_cursor;
      }
      throw new Error("Plaid sync exceeded pagination limit.");
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !error.message.includes(
          "TRANSACTIONS_SYNC_MUTATION_DURING_PAGINATION",
        ) ||
        attempt === 2
      )
        throw error;
      // Discard every page and restart from the original persisted cursor.
    }
  }
  throw new Error("Plaid sync could not obtain a consistent batch.");
}
export function finalBatchRecords(batch: AutoBatch): Map<string, AutoRecord> {
  const records = new Map<string, AutoRecord>();
  for (const record of [...batch.added, ...batch.modified]) {
    if (!record.transaction_id || !record.account_id)
      throw new Error("Invalid Plaid transaction identity.");
    records.set(record.transaction_id, record);
  }
  return records;
}
