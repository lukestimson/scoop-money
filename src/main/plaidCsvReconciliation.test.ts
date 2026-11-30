import test from 'node:test'
import assert from 'node:assert/strict'
import { reconcileCapitalOneCsv } from './plaidCsvReconciliation.ts'
import { previewCapitalOne } from './plaidImportCore.ts'
import { resolvePlaidCategory, mergePlaidMerchantRules } from './plaidCategoryMapping.ts'
import type { PlaidTransactionRecord } from '../types/plaidImport.ts'

const header =
  'Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n'
const record = (
  patch: Partial<PlaidTransactionRecord> = {}
): PlaidTransactionRecord => ({
  transaction_id: 'fixture-one',
  account_id: 'venture',
  name: 'FIXTURE MERCHANT',
  amount: 10,
  date: '2026-11-08',
  pending: false,
  iso_currency_code: 'USD',
  ...patch
})
const base = (records: PlaidTransactionRecord[]) => ({
  accountId: 'venture',
  accountName: 'Venture X',
  localAccountId: 5,
  month: '2026-11',
  records,
  rules: [],
  existing: [],
  applyRules: () => null
})
const compare = (csv: string, records: PlaidTransactionRecord[]) =>
  reconcileCapitalOneCsv({
    csv: header + csv,
    cardMask: '9518',
    month: '2026-11',
    preview: previewCapitalOne(base(records)),
    rules: [],
    applyRules: () => null,
    provenance: 'synthetic fixture'
  })

test('matches posted-date variations conservatively and translates masked merchant names', () => {
  const result = compare(
    '2026-11-07,2026-11-07,9518,FIXTURE MERCHANT 123,Professional Services,10,',
    [
      record({
        name: 'FIXTURE MERCHANT ********',
        personal_finance_category: {
          primary: 'HOME_IMPROVEMENT',
          detailed: 'HOME_IMPROVEMENT_REPAIR_AND_MAINTENANCE'
        }
      })
    ]
  )
  assert.equal(result.reconciliation.matchedRows, 1)
  assert.equal(result.reconciliation.dateDifferences, 1)
  assert.equal(result.rules[0].mapped_category, 'Business Expenses')
  const after = previewCapitalOne({
    ...base([record({ name: 'FIXTURE MERCHANT ********' })]),
    merchantRules: result.rules
  })
  assert.equal(after.rows[0].category, 'Business Expenses')
  assert.equal(after.rows[0].disposition, 'candidate')
})
test('same-amount collisions never become many-to-many matches or get zipped by position', () => {
  const result = compare(
    '2026-11-08,2026-11-08,9518,FIXTURE MERCHANT,Dining,10,\n2026-11-08,2026-11-08,9518,FIXTURE MERCHANT,Merchandise,10,',
    [record(), record({ transaction_id: 'two' })]
  )
  assert.equal(result.reconciliation.csvOnly, 2)
  assert.equal(result.reconciliation.plaidOnly, 2)
  assert.equal(result.rules.length, 0)
})
test('equal repeated purchases with one category reconcile as a multiset without merging identities', () => {
  const csv = '2026-11-08,2026-11-08,9518,FIXTURE MERCHANT,Dining,10,'
  const result = compare(csv + '\n' + csv, [record(), record({ transaction_id: 'two' })])
  assert.equal(result.reconciliation.matchedRows, 2)
  assert.equal(result.reconciliation.csvOnly, 0)
  assert.equal(result.rules.length, 1)
  const unequal = compare(csv + '\n' + csv, [record()])
  assert.equal(unequal.reconciliation.matchedRows, 0)
  assert.equal(unequal.reconciliation.csvOnly, 2)
})
test('history merging preserves prior provenance and rejects cross-month category conflicts', () => {
  const prior = { match_text: 'merchant', mapped_category: 'Dining', provenance: 'November' }
  const same = { ...prior, provenance: 'October' }
  const next = { match_text: 'newmerchant', mapped_category: 'Shopping', provenance: 'October' }
  assert.deepEqual(mergePlaidMerchantRules([prior], [same, next]), [prior, next])
  assert.throws(() => mergePlaidMerchantRules([prior], [{ ...same, mapped_category: 'Shopping' }]), /Conflicting CSV categories/)
  assert.equal(prior.mapped_category, 'Dining')
})
test('conflicting merchant categories produce no reusable merchant rule', () => {
  const result = compare(
    '2026-11-08,2026-11-08,9518,FIXTURE MERCHANT,Dining,10,\n2026-11-09,2026-11-09,9518,FIXTURE MERCHANT,Merchandise,20,',
    [
      record(),
      record({ transaction_id: 'two', date: '2026-11-09', amount: 20 })
    ]
  )
  assert.equal(result.reconciliation.matchedRows, 2)
  assert.equal(result.rules.length, 0)
})
test('CSV mapping is scoped to the exact card and posted month', () => {
  assert.throws(
    () =>
      compare('2026-11-08,2026-11-08,9999,FIXTURE MERCHANT,Dining,10,', [
        record()
      ]),
    /no matching/
  )
  assert.throws(
    () =>
      compare('2026-10-08,2026-10-08,9518,FIXTURE MERCHANT,Dining,10,', [
        record()
      ]),
    /no matching/
  )
})
test('direct Plaid defaults are overridden by calibrated merchants and current description rules', () => {
  assert.equal(resolvePlaidCategory('New shop', 'GENERAL_MERCHANDISE_GIFTS_AND_NOVELTIES', []), null)
  assert.equal(resolvePlaidCategory('New shop', 'GENERAL_MERCHANDISE_OTHER_GENERAL_MERCHANDISE', []), null)
  assert.equal(resolvePlaidCategory('New parking', 'TRANSPORTATION_PARKING', []), null)
  assert.equal(resolvePlaidCategory('New burger shop', 'FOOD_AND_DRINK_FAST_FOOD', [])?.category, 'Dining')
  assert.equal(
    resolvePlaidCategory('Example', 'TRANSPORTATION_PUBLIC_TRANSIT', [])
      ?.category,
    'Transportation'
  )
  assert.equal(
    resolvePlaidCategory(
      'Example',
      'GENERAL_SERVICES_OTHER_GENERAL_SERVICES',
      []
    ),
    null
  )
  assert.equal(
    resolvePlaidCategory(
      'Example',
      'HOME_IMPROVEMENT_REPAIR_AND_MAINTENANCE',
      []
    ),
    null
  )
  const merchantRules = [
    {
      match_text: 'fixturemerchant',
      mapped_category: 'Dining',
      provenance: 'CSV'
    }
  ]
  const result = previewCapitalOne({
    ...base([
      record({
        personal_finance_category: {
          primary: 'FOOD_AND_DRINK',
          detailed: 'FOOD_AND_DRINK_COFFEE'
        }
      })
    ]),
    merchantRules,
    applyRules: () => 'Custom category'
  })
  assert.equal(result.rows[0].category, 'Custom category')
})
test('posted month governs inclusion even when original purchase was in the previous month', () => {
  const result = previewCapitalOne(
    base([record({ date: '2026-11-02', authorized_date: '2026-10-31' })])
  )
  assert.equal(result.rows.length, 1)
  assert.equal(result.rows[0].date, '2026-11-02')
  assert.equal(result.rows[0].authorizedDate, '2026-10-31')
})
