import assert from 'node:assert/strict'
import test from 'node:test'

import { active, itemRedownloadOffer, progress, redownloadOffer, representative } from '../src/pages/books/tasks/progress.ts'
import type { BooksItem, BooksTask } from '../src/types/books.ts'

const item: BooksItem = {
  ordinal: 1, stage: 'DOWNLOAD', state: 'QUEUED', pending: true, sizeBytes: null,
  elapsedMs: { DOWNLOAD: 0, INSPECT: 0, PUBLISH: 0, REFRESH: 0 },
}

test('未确认的下载默认动作仍只核实，不重发', () => {
  assert.equal(progress({ ...item, state: 'VERIFY', pending: false }).action, '核实结果')
  assert.equal(progress({ ...item, state: 'VERIFY' }).action, undefined)
  assert.equal(active(item), true)
  assert.equal(progress(item).action, undefined)
})

test('重下仅限手动模式下原单卷暂停且有服务端资格，已使用或已找到文件不能重下', () => {
  const paused: BooksItem = { ...item, state: 'VERIFY', pending: false }
  const offer = { itemId: 'KXO:1:2', version: 4, status: 'AVAILABLE' } as const
  const task: BooksTask = { taskId: 'task', createdAt: 0, source: 'KXO', replaceExisting: false, items: [paused], redownload: offer }
  assert.equal(redownloadOffer(task, true), offer)
  assert.equal(redownloadOffer(task, false), null)
  for (const change of [{ source: 'QUARK' }, { replaceExisting: true }, { items: [paused, paused] }, { redownload: null },
    { items: [{ ...paused, pending: true }] }, { items: [{ ...paused, stage: 'PUBLISH' }] }, { items: [item] },
    { redownload: { ...offer, itemId: 'KXO:X:2' } }, { redownload: { ...offer, version: 0 } }] satisfies Partial<BooksTask>[]) {
    assert.equal(redownloadOffer({ ...task, ...change }, true), null)
  }
  for (const status of ['USED', 'RECOVER'] as const) {
    assert.equal(redownloadOffer({ ...task, redownload: { ...offer, status } }, true)?.status, status)
  }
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

test('小说与夸克任务在 DOWNLOAD 的 VERIFY/FAILED 且非进行中时开放单项目重下', () => {
  const novelId = `nov_${'a'.repeat(32)}`
  const novelOffer = { itemId: novelId, version: 2, status: 'AVAILABLE' } as const
  const pausedNovel: BooksItem = { ...item, state: 'VERIFY', pending: false, redownload: novelOffer }
  const novelTask: BooksTask = { taskId: 't-n', createdAt: 0, source: 'ZLIBRARY', replaceExisting: false, items: [pausedNovel] }
  assert.equal(itemRedownloadOffer(novelTask, pausedNovel), novelOffer)
  assert.equal(itemRedownloadOffer(novelTask, { ...pausedNovel, state: 'FAILED' }), novelOffer)
  assert.equal(itemRedownloadOffer(novelTask, { ...pausedNovel, pending: true }), null)
  assert.equal(itemRedownloadOffer(novelTask, { ...pausedNovel, stage: 'PUBLISH' }), null)
  assert.equal(itemRedownloadOffer(novelTask, { ...pausedNovel, state: 'DONE' }), null)
  assert.equal(itemRedownloadOffer({ ...novelTask, source: 'KXO' }, pausedNovel), null)

  const quarkId = 'b'.repeat(64)
  const quarkOffer = { itemId: quarkId, version: 3, status: 'AVAILABLE' } as const
  const failedQuark: BooksItem = { ...item, state: 'FAILED', pending: false, redownload: quarkOffer }
  const quarkTask: BooksTask = { taskId: 't-q', createdAt: 0, source: 'QUARK', replaceExisting: false, items: [failedQuark] }
  assert.equal(itemRedownloadOffer(quarkTask, failedQuark), quarkOffer)
  assert.equal(itemRedownloadOffer(quarkTask, { ...failedQuark, redownload: { ...quarkOffer, itemId: novelId } }), null)
})
