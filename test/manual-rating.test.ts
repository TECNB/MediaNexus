import assert from 'node:assert/strict'
import test from 'node:test'
import { validManualRating } from '../src/pages/automation/manual-rating.ts'

test('manual rating accepts boundaries and one decimal only', () => {
  for (const value of ['0', '0.0', '9.5', '10', '10.0']) assert.equal(validManualRating(value), true, value)
  for (const value of ['', ' ', '9.', '9.55', '10.1', '11', '-1', '1e1']) assert.equal(validManualRating(value), false, value)
})
