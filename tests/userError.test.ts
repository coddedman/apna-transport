import { test } from 'node:test'
import assert from 'node:assert/strict'
import { UserError, errorMessage } from '../src/lib/user-error'

test('errorMessage: user errors survive production masking, server errors fall back', () => {
  // What the browser receives in production: generic message, digest kept.
  const masked = (digest: string) => Object.assign(new Error('An error occurred in the Server Components render.'), { digest })
  assert.equal(errorMessage(masked(new UserError('Vehicle not found').digest)), 'Vehicle not found')
  assert.equal(errorMessage(masked('1234567'), 'Failed to save'), 'Failed to save')
  assert.equal(errorMessage(new Error('Network down')), 'Network down')
  assert.equal(errorMessage('oops', 'Failed'), 'Failed')
})
