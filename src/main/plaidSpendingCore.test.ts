import test from 'node:test'
import assert from 'node:assert/strict'
import { parsePlaidVenmoNote, previewSpendingAccount, validateSpendingAccountBinding } from './plaidSpendingCore.ts'
import type { PlaidTransactionRecord } from '../types/plaidImport.ts'
import type { Transaction } from '../types/money.ts'
import { parseLocalDateToUnix } from '../types/dateParsing.ts'
const record = (patch: Partial<PlaidTransactionRecord> = {}): PlaidTransactionRecord => ({transaction_id:'one',account_id:'linked',name:'Friend "Beer 🍻"',amount:10,date:'2026-10-04',iso_currency_code:'USD',pending:false,...patch})
const preview = (records: PlaidTransactionRecord[], provider: 'chase'|'venmo'='venmo', existing: Transaction[] = []) => previewSpendingAccount({provider,accountId:'linked',accountName:provider,localAccountId:4,month:'2026-10',records,existing,applyRules:()=>null})
test('bank bindings reject investments, mismatched ledgers, and Chase savings',()=>{
 assert.equal(validateSpendingAccountBinding({localType:'chase',institution:'Chase',accountType:'depository',subtype:'checking'}),'chase')
 assert.equal(validateSpendingAccountBinding({localType:'venmo',institution:'Venmo - Personal',accountType:'depository',subtype:'prepaid'}),'venmo')
 for (const patch of [{institution:'Robinhood',accountType:'investment'}, {localType:'venmo'}, {subtype:'savings'}]) assert.throws(()=>validateSpendingAccountBinding({localType:'chase',institution:'Chase',accountType:'depository',subtype:'checking',...patch}),/excluded/)
})
test('Venmo preserves nested quotes and uses payment note rules rather than generic transfer categories',()=>{
 assert.deepEqual(parsePlaidVenmoNote('Friend "partiful for "LUAU PARTY" 🎉"'),{counterparty:'Friend',note:'partiful for "LUAU PARTY" 🎉'})
 const p=preview([record({personal_finance_category:{primary:'TRANSFER_OUT',detailed:'TRANSFER_OUT_TRANSFER_OUT_FROM_APPS'}})])
 assert.equal(p.rows[0].description,'Beer 🍻 (Friend)');assert.equal(p.rows[0].category,'Bar/ Alcohol');assert.equal(p.totals.candidates,1)
})
test('inbound Venmo and Chase deposits require review; missing notes never become ready',()=>{
 assert.equal(preview([record({amount:-10,name:'Client "Photos!"'})]).rows[0].disposition,'review')
 assert.match(preview([record({amount:-10,name:'Client "Photos!"'})]).rows[0].reason,/income/)
 assert.equal(preview([record({name:'Unknown person'})]).totals.review,1)
 assert.equal(preview([record({amount:-100,name:'PAYROLL'})],'chase').totals.review,1)
})
test('explicit cashouts and credit card payments are excluded, while Zelle stays reviewable',()=>{
 assert.equal(preview([record({name:'Standard transfer',amount:4000})]).totals.skipped,1)
 assert.equal(preview([record({name:'VENMO CASHOUT',amount:-4000})],'chase').totals.skipped,1)
 assert.equal(preview([record({name:'CAPITAL ONE CRCARDPMT',amount:300})],'chase').totals.skipped,1)
 assert.equal(preview([record({name:'Zelle payment to friend',amount:300})],'chase').totals.review,1)
})
test('distinct provider IDs preserve identical purchases and repeated IDs are skipped',()=>{
 const p=preview([record(),record({transaction_id:'two'}),record()]);assert.equal(p.totals.candidates,2);assert.equal(p.totals.skipped,1)
})
test('existing ledger occurrences trigger review rather than merging or skipping provider purchases',()=>{
 const existing=[{id:1,account_id:4,date:parseLocalDateToUnix('2026-10-04'),description:'Beer 🍻 (Friend)',amount:-1000,mapped_category:'Bar/ Alcohol',external_id:null}] as Transaction[]
 const p=preview([record(),record({transaction_id:'two'})],'venmo',existing)
 assert.equal(p.totals.review,2);assert.equal(p.totals.skipped,0);assert.ok(p.rows.every(r=>r.reason.includes('occurrence counts')))
})
test('only exact linked account and month are included; pending/currency failures cannot be ready',()=>{
 const p=preview([record({account_id:'investment'}),record({date:'2026-09-30'}),record({pending:true}),record({transaction_id:'two',iso_currency_code:'EUR'})])
 assert.equal(p.rows.length,2);assert.equal(p.totals.skipped,1);assert.equal(p.totals.review,1)
})
test('historical Zelle reference exposes date or amount discrepancies without learning recipient-wide categories',()=>{
 const existing=[{id:1,account_id:4,date:parseLocalDateToUnix('2026-10-01'),description:'Zelle payment to Friend 31038622662',amount:-1775,mapped_category:'Groceries',external_id:null}] as Transaction[]
 const p=preview([record({name:'Zelle payment to Friend 31038622662',amount:17.75,date:'2026-10-23'})],'chase',existing)
 assert.equal(p.rows[0].category,'Groceries');assert.match(p.rows[0].reason,/different amount or date/);assert.equal(p.totals.review,1)
})
test('Venmo reuses an unambiguous historical note-and-person category without applying person-wide rules',()=>{
 const existing=[{account_id:4,date:parseLocalDateToUnix('2026-09-01'),description:'Unusual note (Friend)',amount:-1000,mapped_category:'Dining',external_id:null}] as Transaction[]
 assert.equal(preview([record({name:'Friend "Unusual note"'})],'venmo',existing).rows[0].category,'Dining')
 assert.equal(preview([record({name:'Friend "Different note"'})],'venmo',existing).rows[0].category,'Uncategorized')
})
test('a separate duplicate-candidate set lets distinct Plaid IDs reuse note categories without collapsing purchases',()=>{
 const existing=[{id:1,account_id:4,date:parseLocalDateToUnix('2026-10-04'),description:'Unusual note (Friend)',amount:-1000,mapped_category:'Dining',external_id:'prior-plaid-id'}] as Transaction[]
 const p=previewSpendingAccount({provider:'venmo',accountId:'linked',accountName:'Venmo',localAccountId:4,month:'2026-10',records:[record({name:'Friend "Unusual note"'})],existing,duplicateCandidates:[],applyRules:()=>null})
 assert.equal(p.rows[0].category,'Dining');assert.equal(p.totals.candidates,1)
})
