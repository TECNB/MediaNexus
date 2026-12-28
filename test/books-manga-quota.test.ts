import assert from 'node:assert/strict'
import test from 'node:test'
import { quotaWarning } from '../src/pages/books/manga/quota.ts'

test('手动选卷按整批额度校验，未知大小和余额均不提交', () => {
  const item = { itemId: 'KXO:42:7054', label: '卷03', group: 'VOLUME', stock: 'MISSING', sizeBytes: 5 } as const
  assert.equal(quotaWarning([item], 5), '')
  assert.match(quotaWarning([item, { ...item, itemId: 'KXO:42:8123' }], 9), /超过/)
  assert.match(quotaWarning([item], null), /未知/)
  assert.match(quotaWarning([{ ...item, sizeBytes: null }], 100), /未知/)
})
