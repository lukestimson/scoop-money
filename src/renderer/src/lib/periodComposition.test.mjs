import assert from 'node:assert/strict'
import test from 'node:test'
import { buildPeriodComposition } from './periodComposition.ts'

test('aggregates cents, ranks types, and reconciles shares and total', () => {
  const result = buildPeriodComposition([
    { label: 'Snappr', cents: 2000 },
    { label: 'Snappr ', cents: 1000 },
    { label: 'Bartending', cents: 7000 }
  ])
  assert.equal(result.total, 10000)
  assert.equal(result.items[0].label, 'Bartending')
  assert.equal(result.items[0].share, 0.7)
  assert.equal(result.items[1].cents, 3000)
  assert.equal(
    result.items.reduce((sum, item) => sum + item.share, 0),
    1
  )
})
test('refunds reduce their own category before shares, without hiding offsets', () => {
  const result = buildPeriodComposition([
    { label: 'Shopping', cents: 10000 },
    { label: 'Shopping', cents: -2500 },
    { label: 'Dining', cents: 2500 },
    { label: 'Travel', cents: -2000 }
  ])
  assert.equal(result.total, 8000)
  assert.equal(result.positiveTotal, 10000)
  assert.equal(result.items[0].cents, 7500)
  assert.equal(result.items[0].share, 0.75)
  assert.equal(result.items[2].share, 0)
  assert.equal(result.hasOffsets, true)
})
test('empty, zero, blank types and offsets-only periods have finite shares', () => {
  assert.deepEqual(buildPeriodComposition([]), {
    items: [],
    positiveTotal: 0,
    total: 0,
    hasOffsets: false
  })
  const result = buildPeriodComposition([
    { label: ' ', cents: -100 },
    { label: 'Zero', cents: 0 }
  ])
  assert.equal(result.items[0].label, 'Uncategorized')
  assert.equal(result.items[0].share, 0)
  assert.equal(result.items.length, 1)
  assert.equal(result.total, -100)
})
