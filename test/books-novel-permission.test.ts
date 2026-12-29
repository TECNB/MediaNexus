import assert from 'node:assert/strict'
import test from 'node:test'
import { singleNovel } from '../src/pages/books/novels/permission.ts'

const item = 'nov_' + '1'.repeat(32)
const selection = { source: 'ZLIBRARY', itemIds: [item], replaceExisting: false } as const

test('只接受已授权的单本服务端选择，支持显式开启替换，仍拒绝只读占位符或批量', () => {
  const current = { ...selection, itemIds: [item] }
  assert.equal(singleNovel(current, true), true)
  assert.equal(singleNovel(current, false), false)
  assert.equal(singleNovel({ ...current, replaceExisting: true }, true), true)
  for (const itemIds of [[], [item, item], ['catalog:z:0:0'], ['../book']]) {
    assert.equal(singleNovel({ ...current, itemIds }, true), false)
  }
  for (const source of ['KXO', 'LIGHT_NOVEL', 'QUARK'] as const) {
    assert.equal(singleNovel({ ...current, source }, true), false)
  }
})
