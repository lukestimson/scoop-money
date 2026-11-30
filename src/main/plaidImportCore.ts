import type {
  PlaidImportPreview,
  PlaidTransactionRecord
} from '../types/plaidImport.ts'
import type { ImportTransactionRule, Transaction } from '../types/money.ts'
import type { PlaidMerchantRule } from '../types/plaidImport.ts'
import { resolvePlaidCategory } from './plaidCategoryMapping.ts'
import { parseLocalDateToUnix } from '../types/dateParsing.ts'
import { mapCapitalOneCategory, importDuplicateKey } from './importerCore.ts'

export function previewCapitalOne(input: {
  accountId: string
  accountName: string
  localAccountId: number
  month: string
  records: PlaidTransactionRecord[]
  existing: Transaction[]
  rules: ImportTransactionRule[]
  applyRules: (raw: string, description: string) => string | null
  merchantRules?: PlaidMerchantRule[]
}): PlaidImportPreview {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month))
    throw new Error('Use YYYY-MM for the import month.')
  const existing = input.existing.filter(
    (row) => row.account_id === input.localAccountId
  )
  const known = new Map<string, Set<string>>()
  const merchantKey = (value: string): string =>
    value.trim().toLowerCase().replace(/\s+/g, ' ')
  for (const row of existing) {
    const key = merchantKey(row.description)
    const categories = known.get(key) ?? new Set<string>()
    if (row.mapped_category && row.mapped_category !== 'Uncategorized')
      categories.add(row.mapped_category)
    known.set(key, categories)
  }
  const seenIds = new Set<string>()
  const rows: PlaidImportPreview['rows'] = []
  for (const transaction of input.records) {
    // Savings and all other provider accounts are excluded before normalization.
    if (transaction.account_id !== input.accountId) continue
    // Posted date is the user-approved date basis for Plaid imports.
    const date = transaction.date
    if (!date.startsWith(`${input.month}-`)) continue
    const description = (
      transaction.original_description ||
      transaction.name ||
      ''
    ).trim()
    const row: PlaidImportPreview['rows'][number] = {
      externalId: transaction.transaction_id,
      date,
      authorizedDate: transaction.authorized_date ?? null,
      description,
      amount: -Math.round(transaction.amount * 100),
      category: 'Uncategorized',
      evidence: '',
      disposition: 'review',
      reason: '',
      plaidCategory: transaction.personal_finance_category?.detailed ?? ''
    }
    const stamp = /^\d{4}-\d{2}-\d{2}$/.test(date)
      ? parseLocalDateToUnix(date)
      : null
    if (
      !transaction.transaction_id ||
      !stamp ||
      !description ||
      !Number.isFinite(transaction.amount) ||
      !Number.isSafeInteger(row.amount)
    ) {
      row.reason = 'Invalid source date, description, amount, or provider ID'
      rows.push(row)
      continue
    }
    if (seenIds.has(transaction.transaction_id)) {
      row.disposition = 'skipped'
      row.reason = 'Repeated provider ID in response'
      rows.push(row)
      continue
    }
    seenIds.add(transaction.transaction_id)
    if (transaction.pending) {
      row.disposition = 'skipped'
      row.reason = 'Pending; wait for posted transaction'
      rows.push(row)
      continue
    }
    if (transaction.iso_currency_code !== 'USD') {
      row.reason = 'Currency is not confirmed USD'
      rows.push(row)
      continue
    }
    const linked = existing.find(
      (entry) => entry.external_id === transaction.transaction_id
    )
    if (linked) {
      if (
        linked.amount === row.amount &&
        linked.date === stamp &&
        linked.description === description
      ) {
        row.disposition = 'skipped'
        row.reason = 'Provider ID already imported'
      } else {
        row.reason =
          'Existing provider transaction changed; reconcile before applying'
      }
      rows.push(row)
      continue
    }
    if (
      row.plaidCategory === 'LOAN_PAYMENTS_CREDIT_CARD_PAYMENT' ||
      (transaction.amount < 0 &&
        /^(capital one|capitalone|cap one)\b.*\b(autopay|payment|pymt)\b/i.test(
          description
        ))
    ) {
      row.disposition = 'skipped'
      row.reason = 'Credit card payment excluded, matching CSV intent'
      rows.push(row)
      continue
    }
    const importMapped = mapCapitalOneCategory('', description, input.rules)
    const explicit = input.applyRules(
      importMapped === 'Uncategorized' ? '' : importMapped,
      description
    )
    const historical = known.get(merchantKey(description))
    const translated = resolvePlaidCategory(
      description,
      row.plaidCategory,
      input.merchantRules ?? []
    )
    if (explicit) {
      row.category = explicit
      row.evidence = 'Current category mapping rule'
    } else if (importMapped !== 'Uncategorized') {
      row.category = importMapped
      row.evidence = 'Current Capital One import rule'
    } else if (translated) {
      row.category =
        input.applyRules(translated.category, description) ||
        translated.category
      row.evidence = translated.evidence
    } else if (historical?.size === 1) {
      row.category = [...historical][0]
      row.evidence = 'Exact historical merchant match; proposed for review'
    }
    const fingerprint = importDuplicateKey({
      date: stamp,
      description,
      amount: row.amount,
      raw_category: '',
      notes: ''
    })
    if (existing.some((entry) => importDuplicateKey(entry) === fingerprint))
      row.reason = 'Possible existing ledger duplicate; do not silently merge'
    else if (!explicit && importMapped === 'Uncategorized' && !translated)
      row.reason =
        historical?.size === 1
          ? 'Historical category proposed; confirm it matches current import rules'
          : 'CSV bank category unavailable; category needs review'
    else {
      row.disposition = 'candidate'
      row.reason = 'Matched an existing rule'
    }
    rows.push(row)
  }
  return {
    account: input.accountName,
    localAccountId: input.localAccountId,
    month: input.month,
    fetchedAt: new Date().toISOString(),
    rows,
    totals: {
      candidates: rows.filter((row) => row.disposition === 'candidate').length,
      review: rows.filter((row) => row.disposition === 'review').length,
      skipped: rows.filter((row) => row.disposition === 'skipped').length,
      netCents: rows
        .filter(
          (row) =>
            row.disposition !== 'skipped' && Number.isSafeInteger(row.amount)
        )
        .reduce((sum, row) => sum + row.amount, 0)
    }
  }
}

export async function fetchAccountTransactions(
  request: (offset: number) => Promise<{
    transactions: PlaidTransactionRecord[]
    total_transactions: number
  }>
): Promise<PlaidTransactionRecord[]> {
  const rows: PlaidTransactionRecord[] = []
  let total: number | undefined
  for (let page = 0; page < 100; page++) {
    const result = await request(rows.length)
    if (
      !Number.isSafeInteger(result.total_transactions) ||
      result.total_transactions < 0 ||
      !Array.isArray(result.transactions)
    )
      throw new Error('Invalid Plaid pagination response.')
    if (total != null && total !== result.total_transactions)
      throw new Error(
        'Transactions changed during preview. Retry to fetch a consistent snapshot.'
      )
    total = result.total_transactions
    rows.push(...result.transactions)
    if (rows.length === total) return rows
    if (!result.transactions.length || rows.length > total)
      throw new Error('Incomplete Plaid pagination; preview was not saved.')
  }
  throw new Error(
    'Preview exceeded the pagination limit; no transactions were imported.'
  )
}
