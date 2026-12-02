import { test } from 'node:test'
import assert from 'node:assert/strict'
import { unrecoveredAdvance } from '../src/lib/finance/settlement'

test('advances after the period end are not deducted, prior deductions are subtracted, never below zero', () => {
  const advances = [
    { date: new Date('2026-08-01'), amount: 5000 },
    { date: new Date('2026-08-20'), amount: 3000 },
    { date: new Date('2026-09-05'), amount: 4000 }, // after period
  ]
  const through = new Date('2026-08-31T23:59:59')
  assert.equal(unrecoveredAdvance(advances, through, 0), 8000)
  assert.equal(unrecoveredAdvance(advances, through, 5000), 3000)
  assert.equal(unrecoveredAdvance(advances, through, 9000), 0)
  assert.equal(unrecoveredAdvance(advances, new Date('2026-09-30'), 8000), 4000)
})
