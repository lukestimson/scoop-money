import assert from 'node:assert/strict'
import test from 'node:test'
import { magnitudeColors } from './magnitudeColors.ts'

const parse = (value) => {
  const [l, c, h] = value.slice(6, -1).split(' ').map(Number)
  return { l, c, h }
}

test('largest value is the deep, saturated end in light mode', () => {
  const top = parse(magnitudeColors('green', 1).light)
  const small = parse(magnitudeColors('green', 0.1).light)
  assert.ok(top.l < small.l, 'top is darker')
  assert.ok(top.c > small.c, 'top is more vivid')
  assert.equal(top.h, small.h, 'one hue')
})

test('color moves in proportion to the ratio', () => {
  const at = (ratio) => parse(magnitudeColors('red', ratio).light).l
  const step1 = at(0.25) - at(0.5)
  const step2 = at(0.5) - at(0.75)
  assert.ok(Math.abs(step1 - step2) < 0.002)
})

test('dark mode fades small values toward the surface and clamps out-of-range ratios', () => {
  const top = parse(magnitudeColors('red', 1).dark)
  const small = parse(magnitudeColors('red', 0.1).dark)
  assert.ok(top.l > small.l && top.c > small.c)
  assert.deepEqual(magnitudeColors('green', 3), magnitudeColors('green', 1))
  assert.deepEqual(magnitudeColors('green', Number.NaN), magnitudeColors('green', 0))
})
