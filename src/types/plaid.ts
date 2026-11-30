export type PlaidEnvironment = 'sandbox' | 'production'

export interface PlaidConnectionStatus {
  configured: boolean
  environment: PlaidEnvironment
  pending: boolean
  connections: Array<{
    itemId: string
    institution: string
    accounts: Array<{ id: string; name: string; mask: string | null }>
  }>
}

export interface PlaidCredentials {
  environment: PlaidEnvironment
  clientId: string
  secret: string
}

/** Cached institution balances. fetchedAt is retrieval time, not bank refresh time. */
export interface PlaidAccountSnapshot {
  environment: PlaidEnvironment
  fetchedAt: string
  balanceSource: 'cached'
  items: Array<{
    itemId: string
    institution: string
    error: string | null
    accounts: Array<{
      id: string
      name: string
      mask: string | null
      type: string
      subtype: string | null
      current: number | null
      available: number | null
      limit: number | null
      currency: string | null
      unofficialCurrency: string | null
      balanceUpdatedAt: string | null
    }>
  }>
}
