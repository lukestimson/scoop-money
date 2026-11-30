import { app, dialog, safeStorage, shell } from 'electron'
import { existsSync, readFileSync, renameSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import type { AutoBatch, AutoBinding } from '../types/plaidAuto'
import { fetchSyncBatch } from './plaidAutoCore'
import type { PlaidCredentials, PlaidConnectionStatus, PlaidAccountSnapshot } from '../types/plaid'
import { getAllAccounts, getAllTransactions, getImportTransactionRules, applyRulesToCategory, getPlaidMerchantRules, savePlaidMerchantRules, backupDatabase } from './database'
import { runBackup } from './backup'
import { reconcileCapitalOneCsv } from './plaidCsvReconciliation'
import { fetchAccountTransactions, previewCapitalOne } from './plaidImportCore'
import type { PlaidImportPreview, PlaidMerchantRule, PlaidTransactionRecord } from '../types/plaidImport'
import { mergePlaidMerchantRules } from './plaidCategoryMapping'
import { previewSpendingAccount, validateSpendingAccountBinding } from './plaidSpendingCore'
import {
  completeHostedSession,
  connectionStatus,
  plaidErrorMessage,
  successfulLinkResults,
  validateCredentials,
  validateHostedUrl,
  type PlaidVault
} from './plaidConnectionCore'

// This personal-installation vault never enters the renderer, logs, or database backups.
// macOS safeStorage uses Keychain. No plaintext fallback is allowed.
function activePath(): string {
  return join(app.getPath('userData'), 'plaid-environment')
}
function activeEnvironment(): 'sandbox' | 'production' {
  return existsSync(activePath()) &&
    readFileSync(activePath(), 'utf8') === 'production'
    ? 'production'
    : 'sandbox'
}
function vaultPath(environment = activeEnvironment()): string {
  return join(app.getPath('userData'), `plaid-${environment}-connections.enc`)
}
function requireEncryption(): void {
  if (process.platform !== 'darwin' || !safeStorage.isEncryptionAvailable())
    throw new Error(
      'Plaid connection storage requires macOS Keychain encryption.'
    )
}
function readVault(environment = activeEnvironment()): PlaidVault {
  requireEncryption()
  if (!existsSync(vaultPath(environment)))
    return { userId: randomUUID(), items: [] }
  return JSON.parse(
    safeStorage.decryptString(readFileSync(vaultPath(environment)))
  ) as PlaidVault
}
function saveVault(vault: PlaidVault): void {
  requireEncryption()
  const destination = vaultPath(vault.credentials?.environment)
  const temporary = `${destination}.${randomUUID()}.tmp`
  writeFileSync(temporary, safeStorage.encryptString(JSON.stringify(vault)), {
    mode: 0o600
  })
  renameSync(temporary, destination)
}

// Serialize configuration, start, and completion: two clicks cannot exchange one token twice.
let queue: Promise<unknown> = Promise.resolve()
function exclusive<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work)
  queue = result.catch(() => undefined)
  return result
}

async function plaidRequest<T>(
  vault: PlaidVault,
  endpoint: string,
  data: object
): Promise<T> {
  const credentials = vault.credentials
  if (!credentials) throw new Error('Save your Plaid credentials first.')
  const response = await fetch(
    `https://${credentials.environment}.plaid.com${endpoint}`,
    {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(30000),
      headers: {
        'Content-Type': 'application/json',
        'Plaid-Version': '2020-09-14'
      },
      body: JSON.stringify({
        client_id: credentials.clientId,
        secret: credentials.secret,
        ...data
      })
    }
  )
  const result = await response.json()
  if (!response.ok) {
    // Do not forward provider bodies, which can contain credentials and financial data.
    throw new Error(plaidErrorMessage(result.error_code))
  }
  return result as T
}

export function getPlaidConnectionStatus(): PlaidConnectionStatus {
  return connectionStatus(readVault())
}

// Only the free cached endpoint: no product activation or paid balance refresh.
export function getPlaidAccountSnapshot(): Promise<PlaidAccountSnapshot> {
  return exclusive(async () => {
    const vault = readVault()
    const items: PlaidAccountSnapshot['items'] = []
    for (const item of vault.items) {
      try {
        const response = await plaidRequest<{ accounts: Array<{
          account_id: string; name: string; mask: string | null
          type: string; subtype: string | null
          balances: { current: number | null; available: number | null; limit: number | null
            iso_currency_code: string | null; unofficial_currency_code: string | null
            last_updated_datetime?: string | null }
        }> }>(vault, '/accounts/get', { access_token: item.accessToken })
        items.push({ itemId: item.itemId, institution: item.institution, error: null,
          accounts: response.accounts.map(account => ({
            id: account.account_id, name: account.name, mask: account.mask,
            type: account.type, subtype: account.subtype,
            current: account.balances.current, available: account.balances.available,
            limit: account.balances.limit, currency: account.balances.iso_currency_code,
            unofficialCurrency: account.balances.unofficial_currency_code,
            balanceUpdatedAt: account.balances.last_updated_datetime ?? null
          })) })
      } catch (error) {
        items.push({ itemId: item.itemId, institution: item.institution,
          error: error instanceof Error && error.message.startsWith('Plaid:')
            ? error.message : 'Unable to retrieve cached account balances.', accounts: [] })
      }
    }
    return { environment: vault.credentials?.environment ?? activeEnvironment(),
      fetchedAt: new Date().toISOString(), balanceSource: 'cached', items }
  })
}

export async function verifyAutoBinding(input: { accountId:string; localAccountId:number; startDate:string }): Promise<AutoBinding> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.startDate)) throw new Error('Use a YYYY-MM-DD start date.')
  const local=getAllAccounts().find(account=>account.id===input.localAccountId)
  const status=getPlaidConnectionStatus()
  if(status.environment!=='production') throw new Error('Automatic imports require the saved Production environment.')
  const item=status.connections.find(connection=>connection.accounts.some(account=>account.id===input.accountId))
  const account=item?.accounts.find(account=>account.id===input.accountId)
  if(!item||!account||!local||!['capital_one','chase','venmo'].includes(local.type)) throw new Error('Select a supported linked spending account.')
  // Reuse live account-type verification before persisting an automatic binding.
  if(local.type==='capital_one') await previewPlaidCapitalOne({...input,month:input.startDate.slice(0,7)})
  else await inspectPlaidSpendingAccount({...input,month:input.startDate.slice(0,7)})
  return {...input,itemId:item.itemId,provider:local.type as AutoBinding['provider'],name:`${local.name}${account.mask?` •••• ${account.mask}`:''}`}
}
export function fetchPlaidAutomaticBatch(itemId:string,accountId:string,cursor:string|null):Promise<AutoBatch> {
  return exclusive(async()=>{
    const vault=readVault()
    if(vault.credentials?.environment!=='production')throw new Error('Automatic imports require Production.')
    const item=vault.items.find(item=>item.itemId===itemId)
    if(!item || !item.accounts.some(account=>account.id===accountId) || !/^(Capital One|Chase|Venmo - Personal|Venmo)$/i.test(item.institution))throw new Error('This institution is excluded from automatic spending imports.')
    return fetchSyncBatch(cursor,(next)=>plaidRequest(vault,'/transactions/sync',{
      access_token:item.accessToken,...(next?{cursor:next}:{}),count:500,options:{include_original_description:true,account_id:accountId}
    }))
  })
}

// Read-only history inspection. Investment accounts are outside this route.
export function inspectPlaidSpendingAccount(input: { accountId: string; localAccountId: number; month: string }): Promise<{ provider: 'chase' | 'venmo'; account: string; month: string; records: PlaidTransactionRecord[] }> {
  return exclusive(async () => {
    if (!input || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) || !Number.isSafeInteger(input.localAccountId)) throw new Error('Select an account and YYYY-MM month.')
    const vault = readVault()
    if (vault.credentials?.environment !== 'production') throw new Error('Select the saved Production environment first.')
    const item = vault.items.find((candidate) => candidate.accounts.some((account) => account.id === input.accountId))
    const account = item?.accounts.find((candidate) => candidate.id === input.accountId)
    const local = getAllAccounts().find((candidate) => candidate.id === input.localAccountId)
    const provider = local?.type
    if (!item || !account || (provider !== 'chase' && provider !== 'venmo') ||
      (provider === 'chase' ? !/^chase$/i.test(item.institution) : !/^venmo(?: - personal)?$/i.test(item.institution))) throw new Error('Select the linked Chase or Venmo account and its matching existing ledger.')
    const details = await plaidRequest<{ accounts: Array<{ account_id: string; type: string; subtype: string | null }> }>(vault, '/accounts/get', { access_token: item.accessToken })
    const verified = details.accounts.find((candidate) => candidate.account_id === input.accountId)
    if (!verified) throw new Error('The selected linked account is unavailable.')
    validateSpendingAccountBinding({ localType: provider, institution: item.institution, accountType: verified.type, subtype: verified.subtype })
    const [year, month] = input.month.split('-').map(Number)
    const start = new Date(Date.UTC(year, month - 1, -6)).toISOString().slice(0, 10)
    const requestedEnd = new Date(Date.UTC(year, month, 7)).toISOString().slice(0, 10)
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
    const end = requestedEnd < today ? requestedEnd : today
    if (start > end) throw new Error('Cannot preview a future month.')
    const records = await fetchAccountTransactions((offset) => plaidRequest(vault, '/transactions/get', {
      access_token: item.accessToken, start_date: start, end_date: end,
      options: { account_ids: [input.accountId], count: 500, offset, include_original_description: true }
    }))
    return { provider, account: `${account.name}${account.mask ? ` •••• ${account.mask}` : ''}`, month: input.month,
      records: records.filter((record) => record.account_id === input.accountId).map((record) => ({
        transaction_id: record.transaction_id, account_id: record.account_id, name: record.name,
        original_description: record.original_description, merchant_name: record.merchant_name,
        amount: record.amount, iso_currency_code: record.iso_currency_code, date: record.date,
        authorized_date: record.authorized_date, pending: record.pending,
        personal_finance_category: record.personal_finance_category,
        payment_meta: record.payment_meta ? { reason: record.payment_meta.reason, payee: record.payment_meta.payee, payer: record.payment_meta.payer, reference_number: record.payment_meta.reference_number } : undefined
      })) }
  })
}

export async function previewPlaidSpendingAccount(input: { accountId: string; localAccountId: number; month: string }): Promise<PlaidImportPreview> {
  const history = await inspectPlaidSpendingAccount(input)
  return previewSpendingAccount({ ...input, accountName: history.account, provider: history.provider, records: history.records,
    existing: getAllTransactions({ accountId: input.localAccountId }), applyRules: applyRulesToCategory })
}

export function previewPlaidCapitalOne(input: { accountId: string; localAccountId: number; month: string }, calibration?: { csvPath: string; save: boolean }): Promise<PlaidImportPreview> {
  return exclusive(() => previewPlaidCapitalOneInternal(input, calibration))
}

async function previewPlaidCapitalOneInternal(input: { accountId: string; localAccountId: number; month: string }, calibration?: { csvPath: string; save: boolean; merchantRules?: PlaidMerchantRule[]; collectRules?: (rules: PlaidMerchantRule[]) => void }): Promise<PlaidImportPreview> {
    if (!input || !/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month) || !Number.isSafeInteger(input.localAccountId)) throw new Error('Select an account and YYYY-MM month.')
    const vault = readVault()
    if (vault.credentials?.environment !== 'production') throw new Error('Select the saved Production environment first.')
    const item = vault.items.find((candidate) => candidate.accounts.some((account) => account.id === input.accountId))
    const account = item?.accounts.find((candidate) => candidate.id === input.accountId)
    const local = getAllAccounts().find((candidate) => candidate.id === input.localAccountId)
    if (!item || !account || !local || local.type !== 'capital_one') throw new Error('Select the linked Venture X and your existing Capital One ledger account.')
    const details = await plaidRequest<{ accounts: Array<{ account_id: string; name: string; type: string; subtype: string | null }> }>(vault, '/accounts/get', { access_token: item.accessToken })
    const verified = details.accounts.find((candidate) => candidate.account_id === input.accountId)
    if (verified?.type !== 'credit' || !/venture\s*x/i.test(account.name)) throw new Error('This preview is restricted to the Venture X credit card. Savings is excluded.')
    const [year, month] = input.month.split('-').map(Number)
    // Posted dates are the approved date basis; the buffer supports reconciliation.
    const start = new Date(Date.UTC(year, month - 1, -6)).toISOString().slice(0, 10)
    const requestedEnd = new Date(Date.UTC(year, month, 7)).toISOString().slice(0, 10)
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
    const end = requestedEnd < today ? requestedEnd : today
    if (start > end) throw new Error('Cannot preview a future month.')
    const records = await fetchAccountTransactions((offset) => plaidRequest(vault, '/transactions/get', {
      access_token: item.accessToken, start_date: start, end_date: end,
      options: { account_ids: [input.accountId], count: 500, offset, include_original_description: true }
    }))
    const previewInput = { accountId: input.accountId, accountName: `${account.name}${account.mask ? ` •••• ${account.mask}` : ''}`,
      localAccountId: local.id, month: input.month, records, existing: getAllTransactions({ accountId: local.id }),
      rules: getImportTransactionRules('capital_one'), applyRules: applyRulesToCategory,
      merchantRules: calibration?.merchantRules ?? getPlaidMerchantRules(local.id, input.accountId) }
    let preview = previewCapitalOne(previewInput)
    if (calibration) {
      if (typeof calibration.csvPath !== 'string' || !calibration.csvPath.endsWith('.csv') || statSync(calibration.csvPath).size > 5 * 1024 * 1024) throw new Error('Select a Capital One CSV under 5 MB.')
      const csv = readFileSync(calibration.csvPath, 'utf8')
      const provenance = `Capital One CSV ${input.month} sha256:${createHash('sha256').update(csv).digest('hex')}`
      const compared = reconcileCapitalOneCsv({ csv, cardMask: account.mask ?? '', month: input.month, preview, rules: previewInput.rules, applyRules: applyRulesToCategory, provenance })
      const mergedRules = mergePlaidMerchantRules(previewInput.merchantRules, compared.rules)
      calibration.collectRules?.(mergedRules)
      preview = previewCapitalOne({ ...previewInput, merchantRules: mergedRules })
      preview.reconciliation = reconcileCapitalOneCsv({ csv, cardMask: account.mask ?? '', month: input.month, preview, rules: previewInput.rules, applyRules: applyRulesToCategory, provenance }).reconciliation
      if (calibration.save) {
        if (preview.reconciliation.csvOnly || preview.reconciliation.categoryMatches !== preview.reconciliation.matchedSpendingRows)
          throw new Error('CSV reconciliation is incomplete or categories still differ. No calibration rules were saved.')
        await runBackup()
        await backupDatabase(join(app.getPath('userData'), 'money-agent-undo.db'))
        const saved = savePlaidMerchantRules(local.id, input.accountId, compared.rules)
        if (compared.rules.some((rule) => !saved.some((actual) => actual.match_text === rule.match_text && actual.mapped_category === rule.mapped_category && actual.provenance === rule.provenance))) throw new Error('Category calibration readback failed.')
      }
    }
    return preview
}

// Audit every month before a single atomic write. Incomplete historical coverage
// is reported separately; only matched CSV evidence may teach a category.
export function calibratePlaidHistory(input: { accountId: string; localAccountId: number; sources: Array<{ month: string; csvPath: string }> }): Promise<{ savedRuleCount: number; addedRuleCount: number; months: PlaidImportPreview[] }> {
  return exclusive(async () => {
    if (!Array.isArray(input.sources) || !input.sources.length || input.sources.length > 12) throw new Error('Select between one and twelve historical CSV months.')
    if (new Set(input.sources.map((source) => source.month)).size !== input.sources.length) throw new Error('Select each month once.')
    const existing = getPlaidMerchantRules(input.localAccountId, input.accountId)
    let accumulated = existing
    const months: PlaidImportPreview[] = []
    for (const source of input.sources) {
      const preview = await previewPlaidCapitalOneInternal({ ...input, month: source.month }, { csvPath: source.csvPath, save: false, merchantRules: accumulated, collectRules: (rules) => { accumulated = rules } })
      if (!preview.reconciliation?.matchedSpendingRows || preview.reconciliation.categoryMatches !== preview.reconciliation.matchedSpendingRows) throw new Error('Historical CSV categories do not agree. No rules saved.')
      months.push(preview)
    }
    await runBackup()
    await backupDatabase(join(app.getPath('userData'), 'money-agent-undo.db'))
    const saved = savePlaidMerchantRules(input.localAccountId, input.accountId, accumulated)
    if (accumulated.some((rule) => !saved.some((actual) => actual.match_text === rule.match_text && actual.mapped_category === rule.mapped_category && actual.provenance === rule.provenance))) throw new Error('Historical category readback failed.')
    return { savedRuleCount: saved.length, addedRuleCount: saved.length - existing.length, months }
  })
}

export function savePlaidCredentials(
  input: PlaidCredentials
): Promise<PlaidConnectionStatus> {
  return exclusive(async () => {
    const credentials = validateCredentials(input)
    const vault = readVault(credentials.environment)
    if (
      (vault.items.length || vault.pending) &&
      JSON.stringify(vault.credentials) !== JSON.stringify(credentials)
    )
      throw new Error(
        'Credentials are locked while connections or a pending Link session exist.'
      )
    vault.credentials = credentials
    // Verify without creating an Item or exposing keys back to the renderer.
    await plaidRequest(vault, '/institutions/search', {
      query: 'Chase',
      products: ['transactions'],
      country_codes: ['US']
    })
    saveVault(vault)
    writeFileSync(activePath(), credentials.environment, { mode: 0o600 })
    return connectionStatus(vault)
  })
}

export function openPlaidLink(): Promise<PlaidConnectionStatus> {
  return exclusive(async () => {
    const vault = readVault()
    if (!vault.credentials)
      throw new Error('Save your Plaid credentials first.')
    if (vault.exchangeInProgress)
      throw new Error(
        'Connection recovery is required. Check Plaid Dashboard before linking again.'
      )
    if (vault.pending && Date.parse(vault.pending.expiration) > Date.now()) {
      await shell.openExternal(validateHostedUrl(vault.pending.url))
      return connectionStatus(vault)
    }
    if (vault.pending)
      throw new Error(
        'Check the previous connection result before starting another session.'
      )
    const result = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Cancel', 'Open Plaid connection'],
      defaultId: 0,
      cancelId: 0,
      message:
        vault.credentials.environment === 'production'
          ? 'Connect a real bank to Scoop Money?'
          : 'Open a Sandbox test connection?',
      detail:
        vault.credentials.environment === 'production'
          ? 'Plaid will request read access to your selected accounts and transactions. Your bank will ask you to authorize sharing. Your Plaid plan may charge per connected Item. Transaction import is not enabled yet.'
          : 'Use Plaid test credentials. No real bank data is accessed.'
    })
    if (result.response !== 1) return connectionStatus(vault)
    const link = await plaidRequest<{
      link_token: string
      hosted_link_url: string
      expiration: string
    }>(vault, '/link/token/create', {
      user: { client_user_id: vault.userId },
      client_name: 'Scoop Money',
      products: ['transactions'],
      country_codes: ['US'],
      language: 'en',
      hosted_link: {}
    })
    const url = validateHostedUrl(link.hosted_link_url)
    if (!link.link_token || !Number.isFinite(Date.parse(link.expiration)))
      throw new Error('Plaid returned an invalid Link session.')
    vault.pending = {
      token: link.link_token,
      url,
      expiration: link.expiration
    }
    saveVault(vault)
    await shell.openExternal(url)
    return connectionStatus(vault)
  })
}

export function finishPlaidLink(): Promise<PlaidConnectionStatus> {
  return exclusive(async () => {
    const vault = readVault()
    if (!vault.pending) return connectionStatus(vault)
    const response = await plaidRequest<
      Parameters<typeof successfulLinkResults>[0]
    >(vault, '/link/token/get', { link_token: vault.pending.token })
    const results = successfulLinkResults(response)
    await completeHostedSession(
      vault,
      results,
      (publicToken) =>
        plaidRequest(vault, '/item/public_token/exchange', {
          public_token: publicToken
        }),
      async (accessToken) => {
        const data = await plaidRequest<{
          accounts: Array<{
            account_id: string
            name: string
            mask: string | null
          }>
        }>(vault, '/accounts/get', { access_token: accessToken })
        return data.accounts
      },
      saveVault
    )
    return connectionStatus(vault)
  })
}

export function archivePlaidLink(): Promise<PlaidConnectionStatus> {
  return exclusive(async () => {
    const vault = readVault()
    if (vault.exchangeInProgress)
      throw new Error(
        'This session needs token recovery and cannot be archived. Check Plaid Dashboard for the created Item.'
      )
    if (!vault.pending) return connectionStatus(vault)
    const answer = await dialog.showMessageBox({
      type: 'warning',
      buttons: ['Keep session', 'Archive session'],
      defaultId: 0,
      cancelId: 0,
      message: 'Archive this unfinished connection session?',
      detail:
        'Check for a completed connection first. Archiving does not disconnect a bank or stop any Plaid charges. The session is retained encrypted for recovery, but you should check Plaid Dashboard for an already-created Item before linking again.'
    })
    if (answer.response === 1) {
      vault.archivedSessions = [
        ...(vault.archivedSessions ?? []),
        vault.pending
      ]
      delete vault.pending
      saveVault(vault)
    }
    return connectionStatus(vault)
  })
}

export function searchPlaidInstitutions(
  query: string
): Promise<Array<{ name: string; id: string }>> {
  return exclusive(async () => {
    if (
      typeof query !== 'string' ||
      query.trim().length < 2 ||
      query.length > 80
    )
      throw new Error('Enter an institution name.')
    const data = await plaidRequest<{
      institutions: Array<{ institution_id: string; name: string }>
    }>(readVault(), '/institutions/search', {
      query: query.trim(),
      products: ['transactions'],
      country_codes: ['US']
    })
    return data.institutions.map((institution) => ({
      id: institution.institution_id,
      name: institution.name
    }))
  })
}
