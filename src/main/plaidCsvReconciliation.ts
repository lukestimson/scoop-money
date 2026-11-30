import type { ImportTransactionRule } from '../types/money.ts'
import type {
  PlaidImportPreview,
  PlaidMerchantRule
} from '../types/plaidImport.ts'
import { parseCapitalOneRow, readCapitalOneRows } from './importerCore.ts'
import { plaidMerchantKey } from './plaidCategoryMapping.ts'

export function reconcileCapitalOneCsv(input: {
  csv: string
  cardMask: string
  month: string
  preview: PlaidImportPreview
  rules: ImportTransactionRule[]
  applyRules: (raw: string, description: string) => string | null
  provenance: string
}): {
  rules: PlaidMerchantRule[]
  reconciliation: NonNullable<PlaidImportPreview['reconciliation']>
} {
  const csvRows = readCapitalOneRows(input.csv)
    .filter(
      (row) =>
        String(row['Card No.']) === input.cardMask &&
        String(row['Posted Date']).startsWith(`${input.month}-`)
    )
    .map((raw) => {
      const normalized = parseCapitalOneRow(raw, input.rules)
      const amount = raw.Debit
        ? -Math.round(Number(raw.Debit) * 100)
        : Math.round(Number(raw.Credit) * 100)
      if (!Number.isSafeInteger(amount))
        throw new Error('Invalid CSV currency amount.')
      return {
        description: String(raw.Description),
        posted: String(raw['Posted Date']),
        amount,
        category: normalized.description
          ? input.applyRules(normalized.raw_category, normalized.description) ||
            normalized.raw_category ||
            'Uncategorized'
          : null
      }
    })
  if (!csvRows.length)
    throw new Error('The CSV has no matching card and posted month.')
  const remaining = new Set(csvRows.map((_, index) => index))
  const matches: Array<{
    csv: (typeof csvRows)[number]
    plaid: PlaidImportPreview['rows'][number]
  }> = []
  const extras: PlaidImportPreview['rows'] = []
  for (const [position, row] of input.preview.rows.entries()) {
    const sameAmount = [...remaining].filter(
      (index) => csvRows[index].amount === row.amount
    )
    const sameMerchant = (index: number): boolean => {
      const actual = plaidMerchantKey(row.description),
        expected = plaidMerchantKey(csvRows[index].description)
      return (
        actual === expected ||
        (/\*{3,}/.test(row.description) &&
          actual.length >= 4 &&
          expected.startsWith(actual))
      )
    }
    const exact = sameAmount.filter(
      (index) => csvRows[index].posted === row.date && sameMerchant(index)
    )
    const tolerant = sameAmount.filter(
      (index) =>
        sameMerchant(index) &&
        Math.abs(Date.parse(csvRows[index].posted) - Date.parse(row.date)) <=
          3 * 86400000
    )
    const candidates = exact.length ? exact : tolerant
    // Never pair same-amount collisions by row position or accept a many-to-many join.
    const identicalCsvGroup = exact.length > 1 && exact.every((index) =>
      csvRows[index].category === csvRows[exact[0]].category &&
      plaidMerchantKey(csvRows[index].description) === plaidMerchantKey(csvRows[exact[0]].description)
    )
    const identicalPlaidCount = input.preview.rows.slice(position).filter((other) =>
      other.date === row.date && other.amount === row.amount &&
      plaidMerchantKey(other.description) === plaidMerchantKey(row.description)
    ).length
    // Equal multisets of indistinguishable purchases prove category/count parity,
    // not individual transaction identity. Never use this to merge ledger entries.
    const categoryEquivalentGroup = identicalCsvGroup && identicalPlaidCount === exact.length
    if (candidates.length !== 1 && !categoryEquivalentGroup) {
      extras.push(row)
      continue
    }
    const index = candidates[0]
    remaining.delete(index)
    matches.push({ csv: csvRows[index], plaid: row })
  }
  const groups = new Map<string, Set<string>>()
  for (const pair of matches) {
    if (!pair.csv.category) continue
    const key = plaidMerchantKey(pair.plaid.description)
    const categories = groups.get(key) ?? new Set<string>()
    categories.add(pair.csv.category)
    groups.set(key, categories)
  }
  const rules = [...groups]
    .filter(([, categories]) => categories.size === 1)
    .map(([match_text, categories]) => ({
      match_text,
      mapped_category: [...categories][0],
      provenance: input.provenance
    }))
  const spending = matches.filter((pair) => pair.csv.category !== null)
  return {
    rules,
    reconciliation: {
      csvRows: csvRows.length,
      matchedRows: matches.length,
      csvOnly: remaining.size,
      plaidOnly: extras.length,
      matchedSpendingRows: spending.length,
      matchedSpendingCents: -spending.reduce(
        (sum, pair) => sum + pair.csv.amount,
        0
      ),
      categoryMatches: spending.filter(
        (pair) => pair.csv.category === pair.plaid.category
      ).length,
      dateDifferences: matches.filter(
        (pair) => pair.csv.posted !== pair.plaid.date
      ).length,
      csvOnlyRows: [...remaining].map((index) => ({
        description: csvRows[index].description,
        date: csvRows[index].posted,
        amount: csvRows[index].amount
      })),
      extraPlaid: extras.map(({ description, amount, date }) => ({
        description,
        amount,
        date
      }))
    }
  }
}
