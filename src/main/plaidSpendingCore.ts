import type { PlaidImportPreview, PlaidTransactionRecord } from '../types/plaidImport.ts'
import type { Transaction } from '../types/money.ts'
import { mapVenmoCategory, isVenmoIncomeCandidate } from './importerCore.ts'
import { parseLocalDateToUnix } from '../types/dateParsing.ts'
import { resolvePlaidCategory } from './plaidCategoryMapping.ts'

export function parsePlaidVenmoNote(description: string): { counterparty: string; note: string } | null {
  const match = /^(.+?) "([\s\S]*)"$/.exec(description.trim())
  return match && match[1].trim() && match[2].trim()
    ? { counterparty: match[1].trim(), note: match[2].trim() }
    : null
}
const key = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim()

export function validateSpendingAccountBinding(input: { localType: string; institution: string; accountType: string; subtype: string | null }): 'chase' | 'venmo' {
  if (input.localType === 'chase' && /^chase$/i.test(input.institution) && input.accountType === 'depository' && input.subtype === 'checking') return 'chase'
  if (input.localType === 'venmo' && /^venmo(?: - personal)?$/i.test(input.institution) && input.accountType !== 'investment') return 'venmo'
  throw new Error('Only the linked Chase checking or Venmo personal account and its matching ledger are supported. Investments are excluded.')
}

// Proposals only. Unknown transfers and incoming payments require review;
// historical coincidences never authorize inserting or merging records.
export function previewSpendingAccount(input: {
  provider: 'chase' | 'venmo'
  accountId: string
  accountName: string
  localAccountId: number
  month: string
  records: PlaidTransactionRecord[]
  existing: Transaction[]
  duplicateCandidates?: Transaction[]
  applyRules: (raw: string, description: string) => string | null
}): PlaidImportPreview {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) throw new Error('Use YYYY-MM.')
  const existing = input.existing.filter((row) => row.account_id === input.localAccountId)
  const duplicateIds = new Set((input.duplicateCandidates ?? existing).map(row => row.id))
  const seen = new Set<string>()
  const rows: PlaidImportPreview['rows'] = []
  for (const transaction of input.records) {
    if (transaction.account_id !== input.accountId || !transaction.date.startsWith(`${input.month}-`)) continue
    const original = (transaction.original_description || transaction.name || '').trim()
    const note = input.provider === 'venmo' ? parsePlaidVenmoNote(original) : null
    const description = note ? `${note.note} (${note.counterparty})` : original
    const amount = -Math.round(transaction.amount * 100)
    const stamp = /^\d{4}-\d{2}-\d{2}$/.test(transaction.date) ? parseLocalDateToUnix(transaction.date) : null
    const row: PlaidImportPreview['rows'][number] = {
      externalId: transaction.transaction_id, date: transaction.date,
      authorizedDate: transaction.authorized_date ?? null,
      description, amount, category: 'Uncategorized', evidence: '', disposition: 'review', reason: '',
      plaidCategory: transaction.personal_finance_category?.detailed ?? ''
    }
    rows.push(row)
    if (!transaction.transaction_id || !stamp || !description || !Number.isFinite(transaction.amount) || !Number.isSafeInteger(amount)) {
      row.reason = 'Invalid source transaction'; continue
    }
    if (seen.has(transaction.transaction_id)) {
      row.disposition = 'skipped'; row.reason = 'Repeated provider ID in response'; continue
    }
    seen.add(transaction.transaction_id)
    if (transaction.pending) { row.disposition = 'skipped'; row.reason = 'Pending; wait for posting'; continue }
    if (transaction.iso_currency_code !== 'USD') { row.reason = 'Currency is not confirmed USD'; continue }
    const linked = existing.find((entry) => entry.external_id === transaction.transaction_id)
    if (linked) {
      if (linked.amount === amount && linked.date === stamp && key(linked.description) === key(description)) {
        row.disposition = 'skipped'; row.reason = 'Provider ID already imported'
      } else row.reason = 'Existing provider transaction changed; reconcile before applying'
      continue
    }
    const selfTransfer = input.provider === 'venmo'
      ? /^(standard|instant) transfer$/i.test(original)
      : /\bCAPITAL ONE\b.*\bCRCARDPMT\b|\bVENMO CASHOUT\b/i.test(original) ||
        ['LOAN_PAYMENTS_CREDIT_CARD_PAYMENT', 'TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS', 'TRANSFER_OUT_SAVINGS'].includes(row.plaidCategory)
    if (selfTransfer) {
      row.disposition = 'skipped'; row.reason = 'Account transfer or card payment excluded from spending'; continue
    }
    const mapped = input.provider === 'venmo'
      ? note ? mapVenmoCategory(note.note) : 'Uncategorized'
      : resolvePlaidCategory(original, row.plaidCategory, [])?.category ?? 'Uncategorized'
    row.category = input.applyRules(mapped, description) || mapped
    row.evidence = input.provider === 'venmo' && note ? 'Existing Venmo note category rules' : row.category !== 'Uncategorized' ? 'Plaid category translation; proposed for review' : ''
    const sameDescription = existing.filter((entry) => key(entry.description) === key(description))
    const priorCategories = new Set(sameDescription.map((entry) => entry.mapped_category).filter((category) => category && category !== 'Uncategorized'))
    if (input.provider === 'venmo' && note && priorCategories.size === 1) {
      row.category = [...priorCategories][0]
      row.evidence = 'Existing category for the same Venmo note and person'
    }
    const referenceNumbers = original.match(/\b\d{8,}\b/g) ?? []
    const referenced = existing.filter((entry) => duplicateIds.has(entry.id) && referenceNumbers.some((reference) => entry.description.includes(reference)))
    const closeMatch = sameDescription.filter((entry) => duplicateIds.has(entry.id) && entry.amount === amount && Math.abs(entry.date - stamp) <= 3 * 86400)
    if (closeMatch.length || referenced.length) {
      const source = closeMatch.length ? closeMatch : referenced
      const categories = new Set(source.map((entry) => entry.mapped_category))
      if (categories.size === 1) row.category = source[0].mapped_category
      row.reason = source.some((entry) => entry.amount !== amount || Math.abs(entry.date - stamp) > 3 * 86400)
        ? 'Historical reference found with different amount or date; reconcile before applying'
        : 'Possible existing ledger duplicate; compare occurrence counts before applying'
      row.evidence = 'Existing ledger match; no records merged'
      continue
    }
    if (input.provider === 'chase') {
      row.reason = amount > 0
        ? 'Incoming money: review income versus reimbursement or transfer'
        : 'Review Chase category and transfer purpose before importing'
    } else if (!note) row.reason = 'Venmo note unavailable; review before importing'
    else if (amount > 0) {
      row.reason = isVenmoIncomeCandidate(note.note)
        ? 'Possible income: review against existing income records'
        : 'Incoming Venmo payment: review reimbursement, income, or transfer'
    } else if (row.category === 'Uncategorized') row.reason = 'Venmo note is not covered by existing category rules'
    else { row.disposition = 'candidate'; row.reason = 'Matched existing Venmo note rules' }
  }
  return { account: input.accountName, localAccountId: input.localAccountId, month: input.month, fetchedAt: new Date().toISOString(), rows,
    totals: { candidates: rows.filter((row) => row.disposition === 'candidate').length,
      review: rows.filter((row) => row.disposition === 'review').length,
      skipped: rows.filter((row) => row.disposition === 'skipped').length,
      netCents: rows.filter((row) => row.disposition !== 'skipped' && Number.isSafeInteger(row.amount)).reduce((sum, row) => sum + row.amount, 0) } }
}
