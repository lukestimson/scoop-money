import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeSpending } from './aiSpendingSummary.ts'
const row=(date:string,description:string,amount:number,account_id=5)=>({date:Date.parse(date)/1000,description,amount,account_id,mapped_category:'Transportation'})
const data=[row('2026-11-01T00:00:00-07:00','LYFTBIK*2 RIDES',-210),row('2026-11-30T23:59:59-08:00','LYFT *LYFT BIKE',-350),row('2026-11-14T12:00:00-08:00','LYFTBIK credit',50),row('2026-11-14T12:00:00-08:00','LYFT XL RIDE',-1299),row('2026-10-31T23:59:59-07:00','LYFTBIK*2 RIDES',-500),row('2026-12-01T00:00:00-08:00','LYFTBIK*2 RIDES',-999)]
test('monthly merchant summary excludes cars and neighboring months and nets offsets once',()=>{
 const s=summarizeSpending(data,{period:'2026-11',description_contains:['LYFTBIK','LYFT BIKE']}) as {spent:number;count:number;outflows:number;offsets:number}
 assert.equal(s.spent,510);assert.equal(s.outflows,560);assert.equal(s.offsets,50);assert.equal(s.count,3)
})
test('account/category filters and zero matches do not leak other spending',()=>{
 const s=summarizeSpending(data,{period:'2026-11',account_id:1}) as {spent:number;count:number};assert.equal(s.spent,0);assert.equal(s.count,0)
 assert.equal((summarizeSpending(data,{period:'2026-11',category:'Groceries'}) as {spent:number}).spent,0)
})
test('relative periods use the supplied date and ambiguous periods return errors',()=>{
 assert.equal((summarizeSpending(data,{period:'this_month'},new Date(2026,10,30)) as {period:string}).period,'2026-11')
 assert.equal((summarizeSpending(data,{period:'last_month'},new Date(2027,0,2)) as {period:string}).period,'2026-12')
 assert.ok((summarizeSpending(data,{period:'November'}) as {error:string}).error)
 assert.ok((summarizeSpending(data,{period:'2026-13'}) as {error:string}).error)
 assert.ok((summarizeSpending(data,{period:'2026-11',description_contains:[]}) as {error:string}).error)
})
