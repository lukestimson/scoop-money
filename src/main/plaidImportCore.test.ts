import test from 'node:test'
import assert from 'node:assert/strict'
import {
  previewCapitalOne,
  fetchAccountTransactions
} from './plaidImportCore.ts'
import { normalizeRows } from './importerCore.ts'
import { parseLocalDateToUnix } from '../types/dateParsing.ts'
import type { PlaidTransactionRecord } from '../types/plaidImport.ts'
import type { ImportTransactionRule, Transaction } from '../types/money.ts'

const record = (
  patch: Partial<PlaidTransactionRecord> = {}
): PlaidTransactionRecord => ({
  transaction_id: 'one',
  account_id: 'venture',
  name: 'ADOBE',
  amount: 39.99,
  date: '2026-11-08',
  authorized_date: '2026-11-07',
  iso_currency_code: 'USD',
  pending: false,
  ...patch
})
const rules = [
  { match_text: 'adobe', mapped_category: 'Subscriptions' }
] as ImportTransactionRule[]
const preview = (
  records: PlaidTransactionRecord[],
  existing: Transaction[] = []
) =>
  previewCapitalOne({
    accountId: 'venture',
    accountName: 'Venture X',
    localAccountId: 5,
    month: '2026-11',
    records,
    existing,
    rules,
    applyRules: () => null
  })
const existingRow = (patch: Partial<Transaction> = {}): Transaction => ({
  id: 1,
  account_id: 5,
  date: parseLocalDateToUnix('2026-11-08')!,
  amount: -3999,
  description: 'ADOBE',
  raw_category: 'Subscriptions',
  mapped_category: 'Subscriptions',
  notes: '',
  income_candidate: false,
  source: 'csv_import',
  external_id: null,
  created_at: 1,
  updated_at: 1,
  ...patch
})

test('same Capital One description rule and amount as CSV, using approved posted dates', () => {
  const csv = normalizeRows(
    [
      {
        __provider: 'capital_one',
        'Transaction Date': '2026-11-07',
        Description: 'ADOBE',
        Debit: '39.99',
        Category: 'Merchandise'
      }
    ],
    {
      capitalOneImportRules: rules,
      applyRules: () => null,
      transactionExists: () => false
    }
  ).toCreate[0]
  const row = preview([record()]).rows[0]
  assert.equal(row.amount, csv.amount)
  assert.equal(row.category, csv.mapped_category)
  assert.equal(row.date, '2026-11-08')
  assert.equal(row.disposition, 'candidate')
})
test('Savings and prior-month posted transactions never enter the preview', () => {
  assert.equal(
    preview([record({ account_id: 'savings' }), record({ date: '2026-10-31' })])
      .rows.length,
    0
  )
})
test('refunds stay positive, payments and pending transactions are skipped', () => {
  const rows = preview([
    record({ transaction_id: 'refund', amount: -10 }),
    record({
      transaction_id: 'payment',
      amount: -500,
      name: 'CAPITAL ONE AUTOPAY PYMT'
    }),
    record({ transaction_id: 'pending', pending: true })
  ]).rows
  assert.equal(rows[0].amount, 1000)
  assert.equal(rows[1].disposition, 'skipped')
  assert.equal(rows[2].disposition, 'skipped')
})
test('existing provider IDs are idempotent, changed provider records require reconciliation', () => {
  assert.equal(
    preview([record()], [existingRow({ source: 'plaid', external_id: 'one' })])
      .rows[0].disposition,
    'skipped'
  )
  assert.equal(
    preview(
      [record({ amount: 20 })],
      [existingRow({ source: 'plaid', external_id: 'one' })]
    ).rows[0].disposition,
    'review'
  )
})
test('distinct provider IDs with same merchant/date/amount are preserved; existing CSV collisions require review', () => {
  assert.equal(
    preview([record(), record({ transaction_id: 'two' })]).totals.candidates,
    2
  )
  assert.equal(
    preview([record()], [existingRow()]).rows[0].disposition,
    'review'
  )
  assert.equal(
    preview([record()], [existingRow({ account_id: 1 })]).rows[0].disposition,
    'candidate'
  )
})
test('missing bank category is never silently treated as a Plaid-to-CSV category match', () => {
  const unknown = record({
    name: 'NEW SHOP',
    personal_finance_category: {
      primary: 'GENERAL_SERVICES',
      detailed: 'GENERAL_SERVICES_OTHER_GENERAL_SERVICES'
    }
  })
  assert.equal(preview([unknown]).rows[0].category, 'Uncategorized')
  assert.equal(preview([unknown]).rows[0].disposition, 'review')
  const historical = preview(
    [unknown],
    [
      existingRow({
        description: 'NEW SHOP',
        mapped_category: 'Groceries',
        date: parseLocalDateToUnix('2026-10-02')!
      })
    ]
  ).rows[0]
  assert.equal(historical.category, 'Groceries')
  assert.equal(historical.disposition, 'review')
})
test('posted dates are accepted; invalid posted dates and non-USD require review', () => {
  assert.equal(
    preview([record({ authorized_date: null })]).rows[0].disposition,
    'candidate'
  )
  for (const patch of [
    { date: '2026-11-31' },
    { iso_currency_code: 'EUR' },
    { transaction_id: '' }
  ])
    assert.equal(preview([record(patch)]).rows[0].disposition, 'review')
})
test('all pages must complete before returning a snapshot', async () => {
  const offsets: number[] = []
  const rows = await fetchAccountTransactions(async (offset) => {
    offsets.push(offset)
    return {
      total_transactions: 2,
      transactions: [record({ transaction_id: String(offset) })]
    }
  })
  assert.equal(rows.length, 2)
  assert.deepEqual(offsets, [0, 1])
  await assert.rejects(
    fetchAccountTransactions(async () => ({
      total_transactions: 2,
      transactions: []
    })),
    /Incomplete/
  )
  await assert.rejects(
    fetchAccountTransactions(async (offset) => ({
      total_transactions: offset ? 3 : 2,
      transactions: [record()]
    })),
    /changed during/
  )
})
