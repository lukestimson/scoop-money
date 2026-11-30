import type { Transaction } from '../types/money.ts'
const normalized = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '')
export function summarizeSpending(transactions: Pick<Transaction,'date'|'amount'|'description'|'mapped_category'|'account_id'>[], input: { period?: unknown; category?: unknown; description_contains?: unknown; account_id?: unknown }, now = new Date()): unknown {
  let period = String(input.period ?? 'all').trim().toLowerCase()
  if (period === 'this_month') period = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`
  if (period === 'last_month') { const date = new Date(now.getFullYear(),now.getMonth()-1,1);period = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}` }
  let start=-Infinity,end=Infinity
  if (period !== 'all') {
    if (!/^\d{4}(?:-(?:0[1-9]|1[0-2]))?$/.test(period)) return { error: 'Use period YYYY-MM, YYYY, this_month, last_month, or all.' }
    const [year,month]=period.split('-').map(Number)
    start=new Date(year,month?month-1:0,1).getTime()/1000
    end=new Date(month?year:year+1,month||0,1).getTime()/1000
  }
  const category=typeof input.category==='string'?input.category.trim():''
  const terms = Array.isArray(input.description_contains)?input.description_contains.filter((term):term is string=>typeof term==='string'&&normalized(term).length>0):[]
  if (input.description_contains!==undefined && (!Array.isArray(input.description_contains)||!terms.length)) return {error:'description_contains must be a non-empty array of merchant/name fragments.'}
  const accountId=input.account_id==null?null:Number(input.account_id)
  if(accountId!==null&&(!Number.isSafeInteger(accountId)||accountId<=0))return {error:'account_id must be a known account ID.'}
  const matched=transactions.filter(row=>row.date>=start&&row.date<end&&(!category||row.mapped_category.toLowerCase()===category.toLowerCase())&&(accountId===null||row.account_id===accountId)&&(!terms.length||terms.some(term=>normalized(row.description).includes(normalized(term)))))
  const spent=matched.reduce((sum,row)=>sum-row.amount,0)
  return {period,category:category||null,description_contains:terms,account_id:accountId,spent,count:matched.length,outflows:matched.filter(row=>row.amount<0).reduce((sum,row)=>sum-row.amount,0),offsets:matched.filter(row=>row.amount>0).reduce((sum,row)=>sum+row.amount,0),units:'integer cents',date_basis:'saved transaction dates'}
}
