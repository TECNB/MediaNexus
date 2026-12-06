import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import {
  createStrmPoller, groupStrmTasks, isStrmSnapshotStale,
  nextStrmTab, STRM_STALE_AFTER_MS, strmRunningLabel, strmUserMessage,
} from '../src/lib/strm-task-state.ts'
import { hasNewStrmCompletion, strmCompletionMarker } from '../src/pages/dashboard/strm-run-state.ts'

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

function fakeClock() {
  const callbacks = new Map<ReturnType<typeof setTimeout>, () => void>()
  let index = 0
  return {
    callbacks,
    schedule(callback: () => void, delay: number) {
      assert.equal(delay, 2000)
      const handle = ++index as unknown as ReturnType<typeof setTimeout>
      callbacks.set(handle, callback)
      return handle
    },
    cancel(handle: ReturnType<typeof setTimeout>) { callbacks.delete(handle) },
    tick() {
      const entry = callbacks.entries().next().value
      assert.ok(entry)
      callbacks.delete(entry[0])
      entry[1]()
    },
  }
}

test('preserves all 10 tasks and full Chinese labels across account groups', () => {
  const tasks = Array.from({ length: 10 }, (_, index) => ({
    id: `task-${index}`, label: `${index < 4 ? '原账号' : index < 7 ? '媒体盘 B' : '夸克'} · 国产剧${index}`,
    group: index < 4 ? '原账号' : index < 7 ? '媒体盘 B' : '夸克', running: null,
  }))
  const groups = groupStrmTasks(tasks)
  assert.deepEqual(groups.map(group => group.label), ['原账号', '媒体盘 B', '夸克'])
  assert.deepEqual(groups.flatMap(group => group.tasks), tasks)
  assert.equal(groupStrmTasks([{ ...tasks[0], group: '' }])[0].label, '其他')
  assert.deepEqual(groupStrmTasks([]), [])
})

test('never presents stale, missing or failed snapshots as idle/running', () => {
  const now = Date.parse('2026-01-01T00:00:00Z')
  for (const fetchedAt of [undefined, 'invalid', new Date(now - STRM_STALE_AFTER_MS - 1).toISOString()]) {
    assert.equal(isStrmSnapshotStale(fetchedAt, now), true)
    assert.equal(strmRunningLabel(true, isStrmSnapshotStale(fetchedAt, now)), '未知')
  }
  assert.equal(isStrmSnapshotStale(new Date(now).toISOString(), now), false)
  assert.equal(strmRunningLabel(false, false), '空闲')
  assert.equal(strmRunningLabel(true, false), '运行中')
  assert.equal(strmRunningLabel(null, false), '未知')
  assert.equal(strmRunningLabel(false, true), '未知')
})

test('tabs wrap, support Home/End, and leave Tab to native modal navigation', () => {
  assert.equal(nextStrmTab(0, 'ArrowLeft', 10), 9)
  assert.equal(nextStrmTab(9, 'ArrowRight', 10), 0)
  assert.equal(nextStrmTab(0, 'ArrowUp', 10), 9)
  assert.equal(nextStrmTab(9, 'ArrowDown', 10), 0)
  assert.equal(nextStrmTab(5, 'Home', 10), 0)
  assert.equal(nextStrmTab(5, 'End', 10), 9)
  assert.equal(nextStrmTab(5, 'Tab', 10), null)
  assert.equal(nextStrmTab(0, 'End', 0), null)
  assert.equal(strmUserMessage('AutoSymlink / AS 提交失败，TASK 不变'), 'STRM / STRM 提交失败，TASK 不变')
})

test('polling is inactive until open/visible, serializes late requests, and rejects superseded generations', async () => {
  const clock = fakeClock()
  const requests: { signal: AbortSignal; resolve: () => void }[] = []
  const published: number[] = []
  const poller = createStrmPoller(signal => new Promise<void>(resolve => {
    const index = requests.length
    requests.push({ signal, resolve: () => { if (!signal.aborted) published.push(index); resolve() } })
  }), clock.schedule, clock.cancel)
  await flush()
  assert.equal(requests.length, 0)
  poller.setActive(true)
  await flush()
  poller.setActive(true) // Switch task while the old transport is unresolved.
  poller.setActive(true) // Rapid second switch must skip intermediate request.
  assert.equal(requests[0].signal.aborted, true)
  await flush()
  assert.equal(requests.length, 1)
  assert.equal(clock.callbacks.size, 0)
  requests[0].resolve()
  await flush()
  assert.equal(requests.length, 2)
  assert.deepEqual(published, [])
  requests[1].resolve()
  await flush()
  assert.equal(clock.callbacks.size, 1)
  clock.tick()
  await flush()
  assert.equal(requests.length, 3)
  poller.setActive(false) // Hidden or closed.
  assert.equal(requests[2].signal.aborted, true)
  requests[2].resolve()
  await flush()
  assert.equal(clock.callbacks.size, 0)
  assert.deepEqual(published, [1])
  poller.dispose()
})

test('hiding cancels scheduled polling; failures retry; dispose prevents reopening', async () => {
  const clock = fakeClock()
  let calls = 0
  const poller = createStrmPoller(async () => { calls++; throw new Error('更新失败') }, clock.schedule, clock.cancel)
  poller.setActive(true)
  await flush()
  assert.equal(calls, 1)
  assert.equal(clock.callbacks.size, 1)
  poller.setActive(false)
  assert.equal(clock.callbacks.size, 0)
  poller.setActive(true)
  await flush()
  assert.equal(calls, 2)
  clock.tick()
  await flush()
  assert.equal(calls, 3)
  poller.dispose()
  assert.equal(clock.callbacks.size, 0)
  poller.setActive(true)
  await flush()
  assert.equal(calls, 3)
})

test('API uses camelCase envelopes, GET-only paths, taskId params and the provided AbortSignal', async () => {
  const source = readFileSync(new URL('../src/lib/api/strm.ts', import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exported: Record<string, unknown> = {}
  const calls: { path: string; config: { signal: AbortSignal; params?: { taskId: string } } }[] = []
  let result: unknown = { tasks: [], fetchedAt: '2026-01-01T00:00:00Z' }
  let code = 200
  const canceled = new Error('canceled')
  let failure: Error | null = null
  runInNewContext(output, { exports: exported, require: (name: string) => {
    if (name.includes('strm-task-state')) return { strmUserMessage }
    return {
      javaApiClient: { get: async (path: string, config: typeof calls[number]['config']) => {
        calls.push({ path, config })
        if (failure) throw failure
        return { data: { code, message: 'AS 更新失败', data: result } }
      } },
      getJavaErrorMessage: (error: Error) => error.message,
      isJavaRequestCanceledError: (error: unknown) => error === canceled,
    }
  } })
  const getTasks = exported.getStrmTasks as (signal: AbortSignal) => Promise<unknown>
  const getLog = exported.getStrmTaskLog as (id: string, signal: AbortSignal) => Promise<unknown>
  const signal = new AbortController().signal
  assert.equal(await getTasks(signal), result)
  assert.equal(calls[0].path, '/api/v1/admin/strm/tasks')
  assert.equal(calls[0].config.signal, signal)
  result = { taskId: 'quark/chinese', text: '<script>plain text</script>\n日志', truncated: true, fetchedAt: '2026-01-01T00:00:00Z' }
  assert.equal(await getLog('quark/chinese', signal), result)
  assert.equal(calls[1].path, '/api/v1/admin/strm/tasks/log')
  assert.equal(calls[1].config.params?.taskId, 'quark/chinese')
  assert.equal(calls[1].config.signal, signal)
  await assert.rejects(getLog('other-task', signal), /任务不匹配/)
  code = 500
  await assert.rejects(getTasks(signal), /STRM 更新失败/)
  code = 200
  result = null
  await assert.rejects(getTasks(signal), /STRM 更新失败/)
  failure = canceled
  await assert.rejects(getTasks(signal), error => error === canceled)
})

test('run submits the selected task once with a stable request id; unknown transport is never retried', async () => {
  const source = readFileSync(new URL('../src/lib/api/strm.ts', import.meta.url), 'utf8')
  const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exported: Record<string, unknown> = {}
  const calls: Array<{ path: string; body: unknown }> = []
  let result = { taskId: 'task-b', status: 'SUBMITTED', message: '已提交，等待运行状态确认' }
  let fail = false
  runInNewContext(output, { exports: exported, require: (name: string) => name.includes('strm-task-state') ? { strmUserMessage } : {
    javaApiClient: { post: async (path: string, body: unknown) => {
      calls.push({ path, body })
      if (fail) throw new Error('网络断开，结果待核实')
      return { data: { code: 200, data: result } }
    } },
    getJavaErrorMessage: (error: Error) => error.message,
    isJavaRequestCanceledError: () => false,
  } })
  const run = exported.runStrmTask as (taskId: string, requestId: string) => Promise<unknown>
  const requestId = '11111111-1111-4111-8111-111111111111'
  assert.equal(await run('task-b', requestId), result)
  assert.equal(calls[0].path, '/api/v1/admin/strm/tasks/run')
  assert.equal(JSON.stringify(calls[0].body), JSON.stringify({ taskId: 'task-b', requestId }))
  result = { ...result, taskId: 'wrong-task' }
  await assert.rejects(run('task-b', requestId), /任务不匹配/)
  fail = true
  const before = calls.length
  await assert.rejects(run('task-b', requestId), /结果待核实/)
  assert.equal(calls.length, before + 1)
})

test('completion evidence unlocks short runs missed between polls, unchanged or empty logs do not', () => {
  const previous = strmCompletionMarker('12-31 23:59:00 任务完成')
  assert.equal(hasNewStrmCompletion(previous, '12-31 23:59:00 任务完成'), false)
  assert.equal(hasNewStrmCompletion(previous, ''), false)
  assert.equal(hasNewStrmCompletion(previous, '01-01 00:01:00 任务完成'), true)
  assert.equal(hasNewStrmCompletion('', '12-06 15:30:00 任务完成'), true)
})
