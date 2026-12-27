import assert from 'node:assert/strict'
import test from 'node:test'

import { active, progress, representative } from '../src/pages/books/tasks/progress.ts'
import type { BooksItem } from '../src/types/books.ts'

const item: BooksItem = {
  ordinal: 1, stage: 'DOWNLOAD', state: 'QUEUED', pending: true, sizeBytes: null,
  elapsedMs: { DOWNLOAD: 0, INSPECT: 0, PUBLISH: 0, REFRESH: 0 },
}

test('未确认的下载只提供核实，不提供重发', () => {
  assert.equal(progress({ ...item, state: 'VERIFY', pending: false }).action, '核实结果')
  assert.equal(progress({ ...item, state: 'VERIFY' }).action, undefined)
  assert.equal(active(item), true)
  assert.equal(progress(item).action, undefined)
})

test('刷新失败只重试刷新，书架可见才完成', () => {
  const waiting = { ...item, stage: 'REFRESH', state: 'FAILED' } as const
  assert.equal(progress(waiting).action, '只重试刷新')
  assert.equal(progress(waiting).tone, 'warn')
  assert.equal(progress({ ...waiting, state: 'DONE' }).tone, 'ok')
})

test('多卷部分需处理时突出异常，不掩盖其余项目进度', () => {
  const review = { ...item, ordinal: 2, stage: 'INSPECT', state: 'REVIEW' } as const
  const done = { ...item, stage: 'REFRESH', state: 'DONE' } as const
  assert.equal(representative([done, item, review]), review)
  assert.equal(representative([done, item]), item)
  assert.equal(representative([done]), done)
})
