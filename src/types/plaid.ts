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
