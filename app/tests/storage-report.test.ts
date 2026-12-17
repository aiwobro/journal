import assert from 'node:assert/strict'
import test from 'node:test'
import { capacity } from '../src/storageSpace.ts'
import { day, trend } from '../src/storageReport.ts'

test('space warnings match strict media admission thresholds', () => {
  for (const [kind, margin] of [['photo',64], ['audio',128], ['video',300]] as const) {
    const boundary = BigInt(3072 + margin) * 1024n ** 2n
    assert.equal(capacity(boundary)[kind], false)
    assert.equal(capacity(boundary + 1n)[kind], true)
    assert.equal(capacity(0n)[kind], false)
  }
})

test('growth requires a full day of observations, handles shrinkage and irregular intervals', () => {
  const start = { at: 100, total: 1024, categories: {} }
  assert.equal(trend(start), null)
  assert.equal(trend({ ...start, at: day }, start), null)
  assert.deepEqual(trend({ ...start, at: 100 + 2.5 * day, total: 2024 }, start), { delta: 1000, daily: 400 })
  assert.deepEqual(trend({ ...start, at: 100 + day, total: 1000 }, start), { delta: -24, daily: -24 })
})
