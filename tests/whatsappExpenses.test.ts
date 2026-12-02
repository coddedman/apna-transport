import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { normalizeItems } from '../src/lib/ai/expenseExtraction'
import { validSignature, incomingMessages, normalizePhone } from '../src/lib/whatsapp'

const vehicles = [{ id: 'v1', plateNo: 'HR 55 AB 1234' }, { id: 'v2', plateNo: 'RJ14GB0001' }]

test('AI output is validated: plates matched loosely, junk dropped, future/missing dates become today', () => {
  const { items, note } = normalizeItems({
    expenses: [
      { plateNo: 'hr55ab-1234', type: 'FUEL', amount: 4500.456, date: '2026-11-30', remarks: 'diesel' },
      { plateNo: 'RJ14GB0001', type: 'TOLL', amount: 320, date: '2027-01-01', remarks: '' },
      { plateNo: 'XX00', type: 'MAINTENANCE', amount: 1200, date: '', remarks: 'tyre' },
      { plateNo: 'HR55AB1234', type: 'OWNER_ADVANCE', amount: 5000, date: '', remarks: '' },
      { plateNo: 'HR55AB1234', type: 'FUEL', amount: -10, date: '', remarks: '' },
      { plateNo: 'HR55AB1234', type: 'FUEL', amount: 'lots', date: '', remarks: '' },
    ],
    note: '',
  }, vehicles, '2026-12-01')
  assert.equal(items.length, 3)
  assert.deepEqual(items[0], { vehicleId: 'v1', plateNo: 'HR 55 AB 1234', type: 'FUEL', amount: 4500.46, date: '2026-11-30', remarks: 'diesel' })
  assert.equal(items[1].date, '2026-12-01')
  assert.equal(items[2].vehicleId, null)
  assert.match(note!, /Vehicle not recognised/)
  assert.deepEqual(normalizeItems(null, vehicles, '2026-12-01'), { items: [], note: null })
})

test('webhook signature must match the app secret exactly', () => {
  const body = '{"entry":[]}'
  const sig = 'sha256=' + createHmac('sha256', 'secret').update(body).digest('hex')
  assert.equal(validSignature(body, sig, 'secret'), true)
  assert.equal(validSignature(body + ' ', sig, 'secret'), false)
  assert.equal(validSignature(body, sig, 'other'), false)
  assert.equal(validSignature(body, null, 'secret'), false)
  assert.equal(validSignature(body, 'sha256=abc', 'secret'), false)
})

test('text and image messages are extracted from the webhook payload; statuses ignored', () => {
  const payload = { entry: [{ changes: [{ value: {
    statuses: [{ id: 's1' }],
    messages: [
      { id: 'm1', from: '919800000001', type: 'text', text: { body: 'diesel 4500' } },
      { id: 'm2', from: '919800000001', type: 'image', image: { id: 'media1', caption: 'toll' } },
      { id: 'm3', from: '919800000001', type: 'sticker' },
    ],
  } }] }] }
  assert.deepEqual(incomingMessages(payload), [
    { id: 'm1', from: '919800000001', text: 'diesel 4500' },
    { id: 'm2', from: '919800000001', text: 'toll', imageId: 'media1' },
    { id: 'm3', from: '919800000001' },
  ])
  assert.deepEqual(incomingMessages({}), [])
})

test('phone numbers are stored the way WhatsApp sends them', () => {
  assert.equal(normalizePhone('98765 43210'), '919876543210')
  assert.equal(normalizePhone('+91 98765-43210'), '919876543210')
  assert.equal(normalizePhone('098765 43210'), '919876543210')
  assert.equal(normalizePhone('12345'), null)
})
