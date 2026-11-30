import type { PlaidCredentials, PlaidConnectionStatus } from '../types/plaid.ts'

export function plaidErrorMessage(errorCode: unknown): string {
  if (errorCode === 'INVALID_LINK_CUSTOMIZATION')
    return 'Plaid Link setup is incomplete. In Plaid Dashboard, open Customize → Link, select the default customization, then Data Transparency Messaging. Select the personal finance / budgeting use case and click Publish changes. Return here and try Connect a bank again. If already published, check that the default customization matches English and United States.'
  const code =
    typeof errorCode === 'string' && /^[A-Z_]+$/.test(errorCode)
      ? errorCode
      : 'REQUEST_FAILED'
  return `Plaid: ${code}. Check your selected environment and product access.`
}

export interface PlaidVault {
  credentials?: PlaidCredentials
  userId: string
  pending?: { token: string; url: string; expiration: string }
  archivedSessions?: Array<{ token: string; url: string; expiration: string }>
  exchangeInProgress?: string
  items: Array<{
    itemId: string
    accessToken: string
    publicToken: string
    institution: string
    accounts: Array<{ id: string; name: string; mask: string | null }>
  }>
}

export function connectionStatus(vault: PlaidVault): PlaidConnectionStatus {
  return {
    configured: !!vault.credentials,
    environment: vault.credentials?.environment ?? 'sandbox',
    pending: !!vault.pending,
    connections: vault.items.map(({ itemId, institution, accounts }) => ({
      itemId,
      institution,
      accounts
    }))
  }
}

export function validateCredentials(input: PlaidCredentials): PlaidCredentials {
  if (!input || !['sandbox', 'production'].includes(input.environment))
    throw new Error('Choose Sandbox or Production.')
  if (
    typeof input.clientId !== 'string' ||
    !/^[a-f0-9]{24}$/i.test(input.clientId.trim())
  )
    throw new Error('Enter the client ID from your Plaid Keys page.')
  if (
    typeof input.secret !== 'string' ||
    !/^[a-f0-9]{30}$/i.test(input.secret.trim())
  )
    throw new Error('Enter the matching secret from your Plaid Keys page.')
  return {
    environment: input.environment,
    clientId: input.clientId.trim(),
    secret: input.secret.trim()
  }
}

export function validateHostedUrl(value: unknown): string {
  if (typeof value !== 'string')
    throw new Error('Plaid did not return a connection URL.')
  const url = new URL(value)
  if (
    url.origin !== 'https://secure.plaid.com' ||
    !url.pathname.startsWith('/hl/') ||
    url.username ||
    url.password
  )
    throw new Error('Plaid returned an unexpected connection URL.')
  return url.href
}

export interface LinkResult {
  public_token: string
  institution?: { name?: string }
}

export function successfulLinkResults(response: {
  link_sessions?: Array<{ results?: { item_add_results?: LinkResult[] } }>
}): LinkResult[] {
  return (response.link_sessions ?? [])
    .flatMap((session) => session.results?.item_add_results ?? [])
    .filter(
      (result) =>
        typeof result.public_token === 'string' &&
        result.public_token.startsWith('public-')
    )
}

// Save each exchanged token before fetching optional account metadata. Rechecking a
// partially completed session must reuse that token, even after an app restart.
export async function completeHostedSession(
  vault: PlaidVault,
  results: LinkResult[],
  exchange: (
    token: string
  ) => Promise<{ item_id: string; access_token: string }>,
  getAccounts: (
    token: string
  ) => Promise<
    Array<{ account_id: string; name: string; mask: string | null }>
  >,
  persist: (vault: PlaidVault) => void
): Promise<void> {
  if (vault.exchangeInProgress)
    throw new Error(
      'A previous token exchange did not finish safely. Check Plaid Dashboard before retrying or creating another connection; recovery is required to avoid losing an Item.'
    )
  if (!results.length)
    throw new Error(
      'No completed connection yet. Finish Plaid in your browser, then check again.'
    )
  for (const result of results) {
    if (vault.items.some((item) => item.publicToken === result.public_token))
      continue
    vault.exchangeInProgress = result.public_token
    persist(vault)
    const exchanged = await exchange(result.public_token)
    if (!exchanged.item_id || !exchanged.access_token)
      throw new Error('Plaid did not return a bank connection.')
    vault.items.push({
      itemId: exchanged.item_id,
      accessToken: exchanged.access_token,
      publicToken: result.public_token,
      institution: result.institution?.name ?? 'Linked institution',
      accounts: []
    })
    delete vault.exchangeInProgress
    persist(vault)
  }
  for (const item of vault.items.filter((entry) => !entry.accounts.length)) {
    const accounts = await getAccounts(item.accessToken)
    item.accounts = accounts.map((account) => ({
      id: account.account_id,
      name: account.name,
      mask: account.mask
    }))
    persist(vault)
  }
  delete vault.pending
  persist(vault)
}
