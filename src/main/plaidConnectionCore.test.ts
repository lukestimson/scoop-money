import test from 'node:test'
import assert from 'node:assert/strict'
import {
  completeHostedSession,
  connectionStatus,
  plaidErrorMessage,
  successfulLinkResults,
  validateCredentials,
  validateHostedUrl,
  type PlaidVault
} from './plaidConnectionCore.ts'

test('Link customization errors explain the Production consent setup rather than blaming credentials', () => {
  const message = plaidErrorMessage('INVALID_LINK_CUSTOMIZATION')
  assert.match(message, /Data Transparency Messaging/)
  assert.match(message, /default customization/)
  assert.match(message, /Publish changes/)
  assert.doesNotMatch(
    message,
    /Check your selected environment and product access/
  )
})

test('provider error text cannot expose arbitrary credentials or response bodies', () => {
  assert.match(plaidErrorMessage('INVALID_API_KEYS'), /INVALID_API_KEYS/)
  assert.equal(
    plaidErrorMessage('secret=private-value'),
    'Plaid: REQUEST_FAILED. Check your selected environment and product access.'
  )
})

const vault = (): PlaidVault => ({
  userId: 'test-user',
  credentials: {
    environment: 'sandbox',
    clientId: 'a'.repeat(24),
    secret: 'b'.repeat(30)
  },
  items: [],
  pending: {
    token: 'link-sandbox-fixture',
    url: 'https://secure.plaid.com/hl/fixture',
    expiration: '2030-01-01T00:00:00Z'
  }
})
const results = [
  {
    public_token: 'public-sandbox-fixture',
    institution: { name: 'Fixture Bank' }
  }
]
const exchange = async () => ({
  item_id: 'fixture-item',
  access_token: 'access-sandbox-fixture'
})
const accounts = async () => [
  { account_id: 'fixture-account', name: 'Checking', mask: '1234' }
]

test('only an HTTPS Hosted Link on the exact Plaid origin can open externally', () => {
  assert.equal(
    validateHostedUrl('https://secure.plaid.com/hl/fixture'),
    'https://secure.plaid.com/hl/fixture'
  )
  for (const url of [
    'http://secure.plaid.com/hl/x',
    'https://secure.plaid.com.evil.test/hl/x',
    'https://evil.test/hl/x',
    'file:///tmp/key',
    'https://user:password@secure.plaid.com/hl/x',
    'https://secure.plaid.com/not-link'
  ])
    assert.throws(() => validateHostedUrl(url))
})
test('invalid environment or malformed credentials cannot select a network destination', () => {
  const credentials = vault().credentials!
  assert.deepEqual(validateCredentials(credentials), credentials)
  assert.throws(() =>
    validateCredentials({
      ...credentials,
      environment: 'evil.test' as 'sandbox'
    })
  )
  assert.throws(() =>
    validateCredentials({ ...credentials, secret: 'not-a-secret' })
  )
})
test('status cannot leak access tokens, client credentials, Link tokens, or hosted URLs', async () => {
  const state = vault()
  await completeHostedSession(
    state,
    results,
    exchange,
    accounts,
    () => undefined
  )
  const serialized = JSON.stringify(connectionStatus(state))
  for (const value of [
    'access-sandbox-fixture',
    'public-sandbox-fixture',
    'link-sandbox-fixture',
    state.credentials!.secret,
    state.credentials!.clientId,
    'secure.plaid.com'
  ])
    assert.ok(!serialized.includes(value))
  assert.equal(connectionStatus(state).connections[0].accounts[0].mask, '1234')
})
test('reads current Hosted Link item_add_results and ignores exited or unfinished sessions', () => {
  assert.deepEqual(
    successfulLinkResults({
      link_sessions: [{ results: { item_add_results: results } }, {}]
    }),
    results
  )
  assert.deepEqual(successfulLinkResults({}), [])
})
test('metadata failure preserves the exchanged token and recheck never exchanges twice', async () => {
  let stored = vault()
  let exchanges = 0
  const exchangeOnce = async () => {
    exchanges++
    return exchange()
  }
  const save = (state: PlaidVault): void => {
    stored = structuredClone(state)
  }
  await assert.rejects(
    completeHostedSession(
      stored,
      results,
      exchangeOnce,
      async () => {
        throw new Error('offline')
      },
      save
    ),
    /offline/
  )
  assert.equal(stored.items[0].accessToken, 'access-sandbox-fixture')
  assert.ok(stored.pending)
  await completeHostedSession(stored, results, exchangeOnce, accounts, save)
  assert.equal(exchanges, 1)
  assert.equal(stored.items.length, 1)
  assert.equal(stored.pending, undefined)
})
test('unfinished sessions cannot be reported as connected or discarded', async () => {
  const state = vault()
  await assert.rejects(
    completeHostedSession(state, [], exchange, accounts, () =>
      assert.fail('must not write')
    ),
    /No completed/
  )
  assert.ok(state.pending)
  assert.equal(state.items.length, 0)
})
test('a failure in the second exchange preserves the first Item for retry', async () => {
  let stored = vault()
  await assert.rejects(
    completeHostedSession(
      stored,
      [...results, { public_token: 'public-sandbox-second' }],
      async (token) => {
        if (token === 'public-sandbox-second') throw new Error('offline')
        return exchange()
      },
      accounts,
      (state) => {
        stored = structuredClone(state)
      }
    ),
    /offline/
  )
  assert.equal(stored.items.length, 1)
  assert.equal(stored.items[0].accessToken, 'access-sandbox-fixture')
  assert.ok(stored.pending)
  assert.equal(stored.exchangeInProgress, 'public-sandbox-second')
  await assert.rejects(
    completeHostedSession(
      stored,
      results,
      async () => assert.fail('uncertain exchange must not be repeated'),
      accounts,
      () => undefined
    ),
    /recovery is required/
  )
})
