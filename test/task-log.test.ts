import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as jsxRuntime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import * as taskLog from '../src/lib/task-log.ts'
import {
  aggregateTaskLogs, collectTaskLogHistory, exportTaskLogs, formatLogTime,
  isTechnicalLog, sanitizeLogText, structuredLogDetail,
} from '../src/lib/task-log.ts'

const log = (id: number, stage: string, message = stage, level = 'INFO', detail: string | null = null) => ({
  id, task_id: 'task-1', stage, message, level, detail,
  created_at: `2026-01-01T00:00:${String(id).padStart(2, '0')}Z`,
})
const task = { id: 'task-1', status: 'SUCCEEDED', stage: 'succeeded', created_at: '2026-01-01T00:00:00Z', finished_at: '2026-01-01T00:00:09Z', pending_explanation: null, progress_summary: '', error_message: null }

test('normal success has exactly five stages, merges download progress, and hides debug/recovery copy', () => {
  const result = aggregateTaskLogs(task, [log(1, 'created'), log(2, 'downloading.start'), log(3, 'downloading.progress', '80%'), log(4, 'organizing'), log(5, 'delivery.strm', '等待 STRM'), log(6, 'succeeded'), log(7, 'debug.http', 'raw', 'DEBUG'), log(8, 'succeeded', '保留原失败历史')], true)
  assert.deepEqual(result.stages.map(s => s.label), ['已创建', '下载中', '整理中', '入库中', '已完成'])
  assert.equal(result.stages[1].message, '80%')
  assert.equal(result.stages[1].durationMs, 2000)
  assert.equal(result.stages[4].message, 'succeeded')
  assert.equal(result.issues.length, 0)
  assert.equal(isTechnicalLog(log(7, 'debug.http', '', 'INFO')), true)
})

test('failures remain visible after later success; failed stage is not rewritten and partial success is not completion', () => {
  const failure = log(3, 'organizing.failed', '整理失败', 'ERROR')
  const result = aggregateTaskLogs(task, [log(1, 'created'), failure, log(4, 'delivery.wait', '等待 Emby'), log(5, 'succeeded')], true)
  assert.deepEqual(result.issues, [failure])
  assert.equal(result.issues[0].stage, 'organizing.failed')
  const partial = aggregateTaskLogs({ ...task, status: 'PARTIAL_SUCCESS', stage: 'organizing' }, [failure], true)
  assert.notEqual(partial.currentStage, 'succeeded')
})

test('legacy done/submitted supported; delivery logs advance ORGANIZING state; missing pages never yield durations', () => {
  const result = aggregateTaskLogs({ ...task, status: 'ORGANIZING', stage: 'organizing' }, [log(2, 'submitted'), log(4, 'delivery.readability', '等待可读性验收')], false)
  assert.equal(result.currentStage, 'delivery')
  assert.equal(result.stages[3].message, '等待可读性验收')
  assert.ok(result.stages.every(s => s.durationMs === null))
  assert.equal(aggregateTaskLogs(task, [log(1, 'done')], true).stages[4].message, 'done')
  const queued = aggregateTaskLogs({ ...task, status: 'PENDING', stage: 'created', pending_explanation: '前序整理任务占用中' }, [], false)
  assert.match(queued.stages[0].message, /前序整理任务占用中/)
})

test('debug timestamp preserves actual millisecond precision and legacy seconds', () => {
  assert.match(formatLogTime('2026-01-01T00:00:00.123Z'), /\.123/)
  assert.doesNotMatch(formatLogTime('2026-01-01T00:00:00Z'), /\.000/)
  assert.equal(formatLogTime(null), '未记录时间')
})

test('structured detail is readable and removes unsafe fields recursively; legacy remains readable', () => {
  const detail = structuredLogDetail(JSON.stringify({ provider: 'openlist', duration_ms: 52, http_status: 200, token: 'leaked-token', result: { count: 3, password: 'leaked-pass', arbitrary: 'leaked-other' }, endpoint: 'https://example.test/api?sign=leaked-query' }))
  assert.match(detail, /耗时/)
  assert.match(detail, /52/)
  assert.doesNotMatch(detail, /leaked-/)
  assert.equal(structuredLogDetail('旧日志说明'), '旧日志说明')
  assert.match(detail, /example\.test\/api/)
})

test('export is an explicit safe projection; free text credentials, magnet, signed URL and unknown detail fields cannot escape', () => {
  const message = '正常信息 token=secret-token; Cookie: session=secret-cookie\nAuthorization: Bearer secret-auth\nmagnet:?xt=urn:btih:secret-magnet&dn=name https://u:p@example.test/a/secret-path?sig=secret-sign#secret-fragment webhook_secret: secret-hook password="secret-pass"'
  const output = exportTaskLogs('task-1', [log(1, 'debug.http', message, 'DEBUG', JSON.stringify({ request_id: 'request-1', signedURL: 'secret-url', cookie: 'secret-cookie', result: { count: 2, authorization: 'secret-nested' } }))], '2026-01-01T00:00:01Z')
  assert.doesNotMatch(output, /secret-/)
  assert.match(output, /request-1/)
  assert.match(output, /DEBUG/)
  assert.match(output, /完整可读取历史/)
  assert.doesNotMatch(sanitizeLogText('auth = abc cookie = xyz password: "with spaces"'), /abc|xyz|with spaces/)
})

test('history collection reads every older page even when latest page is entirely DEBUG, sorted and deduplicated', async () => {
  const calls: Array<number | undefined> = []
  const pages = [
    { logs: [log(5, 'debug.http', '', 'DEBUG'), log(6, 'debug.http', '', 'DEBUG')], has_older: true, has_newer: false },
    { logs: [log(3, 'delivery'), log(4, 'succeeded')], has_older: true, has_newer: true },
    { logs: [log(1, 'created'), log(2, 'downloading')], has_older: false, has_newer: true },
  ]
  const result = await collectTaskLogHistory('task-1', async params => { calls.push(params.beforeId); return pages[calls.length - 1] })
  assert.deepEqual(calls, [undefined, 5, 3])
  assert.deepEqual(result.logs.map(l => l.id), [1, 2, 3, 4, 5, 6])
  assert.equal(result.throughId, 6)
})

test('history export fails visibly on unreadable, stuck, wrong-task, or incomplete latest pages', async () => {
  await assert.rejects(collectTaskLogHistory('task-1', async () => ({ logs: [log(2, 'debug.http')], has_older: true, has_newer: false })), /分页/)
  await assert.rejects(collectTaskLogHistory('task-1', async () => ({ logs: [], has_older: true, has_newer: false })), /分页/)
  await assert.rejects(collectTaskLogHistory('other-task', async () => ({ logs: [log(1, 'created')], has_older: false, has_newer: false })), /任务/)
  await assert.rejects(collectTaskLogHistory('task-1', async () => ({ logs: [log(1, 'created')], has_older: false, has_newer: true })), /最新/)
  await assert.rejects(collectTaskLogHistory('task-1', async () => { throw new Error('读取失败') }), /读取失败/)
})

test('stage timing stays unknown across retries, missing timestamps and absent delivery evidence', () => {
  const restarted = aggregateTaskLogs(task, [log(1, 'created'), log(2, 'organizing'), log(3, 'downloading'), log(4, 'succeeded')], true)
  assert.ok(restarted.stages.every(stage => stage.durationMs === null))
  const missing = aggregateTaskLogs(task, [{ ...log(2, 'downloading'), created_at: null }, log(4, 'organizing')], true)
  assert.equal(missing.stages[1].durationMs, null)
  assert.equal(missing.stages[3].message, '旧任务未记录此阶段')
})

test('encoded credentials, relative signatures and nested sensitive fields stay redacted', () => {
  const samples = ['token%3Dprivate-value', '/file?sign=private-value', 'magnet:?xt=urn:btih:private-value', 'Authorization: Basic private-value', 'webhook secret private-value']
  for (const sample of samples) assert.doesNotMatch(sanitizeLogText(sample), /private-value/)
  const detail = structuredLogDetail('{"result":[{"count":3,"cookie":"private-value"}],"endpoint":"https://user:private-value@example.test/api?sig=private-value#private-value"}')
  assert.doesNotMatch(detail, /private-value/)
  assert.match(detail, /example\.test\/api/)
})

test('panel shows chronological queries and confirmation, DEBUG stays local without a warning filter', () => {
  const states: unknown[] = []
  let index = 0
  let reads = 0
  const exports: Record<string, (props: object) => jsxRuntime.JSX.Element> = {}
  const code = ts.transpileModule(readFileSync(new URL('../src/components/operation-log/task-log-panel.tsx', import.meta.url), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText
  runInNewContext(code, { exports, require(name: string) {
    if (name === 'react/jsx-runtime') return jsxRuntime
    if (name === 'react') return {
      useState(initial: unknown) { const key = index++; if (!(key in states)) states[key] = initial; return [states[key], (value: unknown) => { states[key] = value }] },
      useMemo: (callback: () => unknown) => callback(), useRef: () => ({ current: null }), useEffect: () => {},
    }
    if (name === '@/lib/task-log') return taskLog
    if (name === '@/lib/utils') return { cn: (...values: unknown[]) => values.filter(Boolean).join(' ') }
    if (name === '@/lib/api/task-center') return { listOpenListTaskCenterLogs: () => { reads++; throw new Error('unexpected read') } }
    if (name === '@/lib/copy-to-clipboard') return { copyTextToClipboard: () => { throw new Error('unexpected copy') } }
    if (name === '@/components/ui/button') return { Button: 'button' }
    if (name === 'lucide-react') return new Proxy({}, { get: () => 'svg' })
    throw new Error(`unexpected dependency ${name}`)
  } })
  const props = { task, taskType: 'MOVIE', logs: [log(5, 'scheduling', '确认下载成功'), log(1, 'created'), log(2, 'debug.http', 'technical-record', 'DEBUG'), log(3, 'scheduling', '第一次查询 · 下载进度 94%'), log(4, 'scheduling', '第二次查询 · 下载进度 100%'), log(6, 'organizing.failed', '历史失败', 'ERROR')], lastWarning: null, hasOlder: true, hasNewer: false, isPolling: false, isLoadingOlder: false, onLoadOlder() {}, onLoadNewer() {}, onHistoryLoaded() {}, scrollContainerRef: { current: null }, onLogsScroll() {} }
  const render = () => { index = 0; return exports.TaskLogPanel(props) }
  const initial = render()
  const html = renderToStaticMarkup(initial)
  assert.match(html, /created.*第一次查询.*94%.*第二次查询.*100%.*确认下载成功/)
  assert.doesNotMatch(html, /只看/)
  assert.match(html, /历史失败/)
  assert.match(html, /尚未读全/)
  assert.doesNotMatch(html, /technical-record/)
  assert.match(html, /role="switch" aria-label="DEBUG 详情"/)
  function findSwitch(node: unknown): { onChange: (event: object) => void } | null {
    if (Array.isArray(node)) return node.map(findSwitch).find(Boolean) ?? null
    if (!node || typeof node !== 'object') return null
    const element = node as { props?: { role?: string; onChange: (event: object) => void; children?: unknown } }
    if (element.props?.role === 'switch') return element.props
    return findSwitch(element.props?.children)
  }
  const control = findSwitch(initial)
  assert.ok(control)
  control.onChange({ target: { checked: true } })
  const debugHtml = renderToStaticMarkup(render())
  assert.match(debugHtml, /technical-record/)
  assert.match(debugHtml, /无法补录/)
  assert.doesNotMatch(debugHtml, /五阶段进度/)
  assert.equal(reads, 0)
  assert.match(debugHtml, /历史失败/)
  assert.doesNotMatch(debugHtml, /只看/)
  states.length = 0
  assert.doesNotMatch(renderToStaticMarkup(render()), /technical-record/)
  assert.match(readFileSync(new URL('../src/pages/tasks/detail.tsx', import.meta.url), 'utf8'), /key=\{taskIdentity\(detail\)\}/)
  assert.match(readFileSync(new URL('../src/router/index.tsx', import.meta.url), 'utf8'), /element: <LegacyResourceIngestRedirect/)
})

test('delivery status uses stage prefixes or collected delivery evidence, without affecting other states', () => {
  const organizing = { ...task, status: 'ORGANIZING', stage: 'organizing' }
  assert.equal(taskLog.isTaskDelivering({ ...organizing, stage: 'delivery.strm' }), true)
  assert.equal(taskLog.isTaskDelivering(organizing, [log(1, 'delivery.wait'), log(2, 'organizing', '状态同步')]), true)
  assert.equal(taskLog.isTaskDelivering(organizing, [log(1, 'debug.delivery')]), false)
  assert.equal(taskLog.isTaskDelivering(organizing, [{ ...log(1, 'delivery'), task_id: 'other-task' }]), false)
  assert.equal(taskLog.isTaskDelivering({ ...organizing, status: 'FAILED', stage: 'delivery' }), false)
  assert.equal(taskLog.isTaskDelivering(organizing), false)
  assert.equal(aggregateTaskLogs(organizing, [log(1, 'delivery.wait'), log(2, 'organizing')], false).currentStage, 'delivery')
})

test('future stages say not started; missing legacy success stages never claim acceptance', () => {
  const pending = aggregateTaskLogs({ ...task, status: 'PENDING', stage: 'created' }, [], true)
  assert.equal(pending.stages[3].message, '尚未开始')
  assert.equal(pending.stages[4].message, '尚未开始')
  const legacy = aggregateTaskLogs(task, [log(1, 'created'), log(2, 'done')], true)
  assert.equal(legacy.stages[3].message, '旧任务未记录此阶段')
  assert.equal(legacy.stages[3].durationMs, null)
  const partial = aggregateTaskLogs({ ...task, status: 'SUCCEEDED' }, [], false)
  assert.equal(partial.stages[3].message, '尚无阶段记录。')
})

test('technical event timestamp keeps millisecond evidence independently of legacy SQL time', () => {
  const text = structuredLogDetail(JSON.stringify({ event_at: '2026-12-01T07:39:06.123Z', duration_ms: 536 }))
  assert.match(text, /事件时间：2026-12-01T07:39:06\.123Z/)
  assert.match(text, /536/)
})

test('a failed task never marks success or an unresolved later stage as completed', () => {
  const result = aggregateTaskLogs({ ...task, status: 'FAILED', stage: 'delivery', error_message: '索引失败' }, [log(1, 'created'), log(2, 'organizing'), log(3, 'succeeded', '任务完成'), log(4, 'delivery', '索引失败', 'ERROR')], true)
  assert.equal(result.stages[4].completed, false)
  assert.equal(result.stages[4].observed, false)
  assert.notEqual(result.stages[4].message, '任务完成')
  assert.equal(result.stages[3].completed, false)
  assert.equal(result.stages[2].completed, true)
})

test('file action diagnostics retain safe references and intent/result state', () => {
  const detail = structuredLogDetail(JSON.stringify({ file_id: 'fixture-file', source_path: '/Media/原名.mkv', target_path: '/Media/电影.mkv', parent_id: 'fixture-parent', result: 'DONE', operation_id: 'rename-001', token: 'hidden-credential' }))
  assert.match(detail, /文件 ID：fixture-file/)
  assert.match(detail, /源路径：\/Media\/原名.mkv/)
  assert.match(detail, /目标路径：\/Media\/电影.mkv/)
  assert.match(detail, /DONE/)
  assert.doesNotMatch(detail, /hidden-credential/)
})

test('diagnostic task IDs, request IDs and ordinary media paths remain usable after redaction', () => {
  const id = 'cb5eb25b-b60b-46cc-b28e-b375df7609e3'
  const path = '/pikpak-282b8752-5946-422a-8e52-d17a2be03fff/Media/Movie/Witness for the Prosecution (1957)'
  const text = exportTaskLogs(id, [{ ...log(1, 'debug.pat.http', path, 'DEBUG', JSON.stringify({ request_id: id, source_path: path, endpoint: '/drive/v1/files/VP7lAPu9tYrV52EJMNkiKB_Ko2' })), task_id: id }], '2026-12-01T10:37:14Z')
  assert.match(text, new RegExp(id))
  assert.ok(text.includes(path))
  assert.ok(text.includes('/drive/v1/files/VP7lAPu9tYrV52EJMNkiKB_Ko2'))
})

test('LTX checkpoints populate the timeline and interrupted moves stay in organizing', () => {
  const logs = [log(1, 'LTX_READY', '已创建替换任务'), log(2, 'LTX_SUBMIT_INTENT', '提交下载'), log(3, 'LTX_DOWNLOADING', '等待下载'), log(4, 'LTX_DOWNLOADED', '下载完成，检查文件'), log(5, 'LTX_MOVED', '新文件已移入原目录')]
  const result = aggregateTaskLogs({ ...task, status: 'INTERRUPTED', stage: 'LTX_MOVED', error_message: '目标读取失败' }, logs, true)
  assert.equal(result.currentStage, 'organizing')
  assert.equal(result.stages[0].message, '已创建替换任务')
  assert.equal(result.stages[1].message, '等待下载')
  assert.equal(result.stages[2].message, '新文件已移入原目录')
  assert.equal(result.stages[3].message, '尚未开始')
  assert.equal(result.stages[4].completed, false)
  for (const stage of ['LTX_DELIVERY_INTENT', 'LTX_DELIVERING', 'LTX_DELIVERED', 'LTX_DELETE_BACKUP_INTENT', 'LTX_BACKUP_DELETED', 'LTX_DELETE_TEMP_INTENT', 'LTX_TEMP_DELETED']) {
    assert.equal(taskLog.taskStage(stage), 'delivery')
  }
  assert.equal(taskLog.isTaskDelivering({ ...task, status: 'ORGANIZING', stage: 'LTX_DELIVERING' }), true)
  const done = aggregateTaskLogs({ ...task, stage: 'LTX_DONE' }, [...logs, log(6, 'LTX_DELIVERING', '等待交付'), log(7, 'LTX_DONE', '替换交付完成')], true)
  assert.equal(done.stages[3].message, '等待交付')
  assert.equal(done.stages[4].message, '替换交付完成')
  assert.equal(taskLog.taskStage('LTX_UNKNOWN'), null)
})
