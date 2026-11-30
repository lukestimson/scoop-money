import assert from 'node:assert/strict'
import test from 'node:test'
import { BASE_ROWS, MIN_ROW_HEIGHT, ROW_HEIGHT, STEP, expandLayout } from './expandableRows.ts'

test('collapsed list shows the top four plus Other at full height', () => {
  const layout = expandLayout(12, 0)
  assert.equal(layout.visible, BASE_ROWS)
  assert.equal(layout.hasRest, true)
  assert.equal(layout.rowHeight, ROW_HEIGHT)
  assert.equal(layout.maxExtra, 8 * STEP)
})

test('dragging reveals one row per step and rows never grow as they appear', () => {
  let previous = expandLayout(12, 0)
  for (let extra = STEP; extra <= 8 * STEP; extra += STEP) {
    const layout = expandLayout(12, extra)
    assert.equal(layout.visible, previous.visible + 1)
    assert.ok(layout.rowHeight <= previous.rowHeight)
    assert.ok(layout.listHeight >= previous.listHeight)
    previous = layout
  }
  assert.equal(previous.visible, 12)
  assert.equal(previous.hasRest, false)
  assert.ok(previous.rowHeight >= MIN_ROW_HEIGHT)
})

test('drag is clamped, and short lists do not expand', () => {
  assert.deepEqual(expandLayout(12, 9999), expandLayout(12, 8 * STEP))
  assert.deepEqual(expandLayout(12, -50), expandLayout(12, 0))
  const short = expandLayout(3, 200)
  assert.equal(short.maxExtra, 0)
  assert.equal(short.visible, 3)
  assert.equal(short.hasRest, false)
})

test('long lists stop shrinking at the minimum row height', () => {
  const layout = expandLayout(40, 36 * STEP)
  assert.equal(layout.visible, 40)
  assert.equal(layout.rowHeight, MIN_ROW_HEIGHT)
})
