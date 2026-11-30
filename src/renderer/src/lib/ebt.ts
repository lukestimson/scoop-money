import type { Account, Transaction } from '../../../types/money'

/** EBT spending is government aid; it drops out of spending totals when the government aid filter is on. */
export function isEbtAccount(account: Account | undefined): boolean {
  if (!account) return false
  return account.type === 'ebt' || account.name.toLowerCase().includes('ebt')
}

export function isEbtTransaction(tx: Pick<Transaction, 'account_id'>, accountsById: Map<number, Account>): boolean {
  return tx.account_id != null && isEbtAccount(accountsById.get(tx.account_id))
}
