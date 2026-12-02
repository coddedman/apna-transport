import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lastClosedPeriod, invoiceNumber, istToday } from '../src/lib/finance/billingCycle'
import { canVisit, tenantBlocked, trialDaysLeft } from '../src/lib/access'

test('fortnightly: the half-month that ended most recently, across month and year boundaries', () => {
  assert.deepEqual(lastClosedPeriod('FORTNIGHTLY', '2026-12-01'), { start: '2026-11-16', end: '2026-11-30' })
  assert.deepEqual(lastClosedPeriod('FORTNIGHTLY', '2026-12-15'), { start: '2026-11-16', end: '2026-11-30' })
  assert.deepEqual(lastClosedPeriod('FORTNIGHTLY', '2026-12-16'), { start: '2026-12-01', end: '2026-12-15' })
  assert.deepEqual(lastClosedPeriod('FORTNIGHTLY', '2027-01-05'), { start: '2026-12-16', end: '2026-12-31' })
  assert.deepEqual(lastClosedPeriod('FORTNIGHTLY', '2028-03-01'), { start: '2028-02-16', end: '2028-02-29' })
})
test('monthly: the previous calendar month', () => {
  assert.deepEqual(lastClosedPeriod('MONTHLY', '2026-12-20'), { start: '2026-11-01', end: '2026-11-30' })
  assert.deepEqual(lastClosedPeriod('MONTHLY', '2027-01-01'), { start: '2026-12-01', end: '2026-12-31' })
})
test('IST date rolls over at local midnight, invoice numbers pad', () => {
  assert.equal(istToday(new Date('2026-11-30T18:29:00Z')), '2026-11-30')
  assert.equal(istToday(new Date('2026-11-30T18:31:00Z')), '2026-12-01')
  assert.equal(invoiceNumber('INV', 7), 'INV-0007')
})
test('field managers only reach field pages; admins reach everything', () => {
  assert.equal(canVisit('FIELD_MANAGER', '/dashboard/trips'), true)
  assert.equal(canVisit('FIELD_MANAGER', '/dashboard/expenses'), true)
  assert.equal(canVisit('FIELD_MANAGER', '/dashboard'), false)
  assert.equal(canVisit('FIELD_MANAGER', '/dashboard/bills'), false)
  assert.equal(canVisit('FIELD_MANAGER', '/dashboard/tripsx'), false)
  assert.equal(canVisit('ORG_ADMIN', '/dashboard/bills'), true)
})
test('trial tenants are blocked after the trial; active tenants never', () => {
  const now = new Date('2026-12-01')
  assert.equal(tenantBlocked({ active: true, trialEndsAt: null }, now), false)
  assert.equal(tenantBlocked({ active: false, trialEndsAt: new Date('2026-12-05') }, now), false)
  assert.equal(tenantBlocked({ active: false, trialEndsAt: new Date('2026-11-30') }, now), true)
  assert.equal(tenantBlocked({ active: false, trialEndsAt: null }, now), true)
  assert.equal(trialDaysLeft({ active: false, trialEndsAt: new Date('2026-12-05') }, now), 4)
  assert.equal(trialDaysLeft({ active: true, trialEndsAt: null }, now), null)
})
