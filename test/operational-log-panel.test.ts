import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as React from 'react'
import * as jsxRuntime from 'react/jsx-runtime'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  initialLogFollowState, logFollowReducer, findLogMatches, rawLogTokens,
} from '../src/components/operation-log/operational-log-reader.ts'

function loadPanel(runtime: typeof React = React, globals: Record<string, unknown> = {}, copy: (text: string) => Promise<void> = () => { throw new Error('unexpected copy') }) {
  const exports: Record<string, (props: Record<string, unknown>) => React.ReactElement> = {}
  const code = ts.transpileModule(readFileSync(new URL('../src/components/operation-log/operational-log-panel.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText
  runInNewContext(code, { ...globals, exports, require(name: string) {
    if (name === 'react') return runtime
    if (name === 'react/jsx-runtime') return jsxRuntime
    if (name === './operational-log-reader') return { initialLogFollowState, logFollowReducer, findLogMatches, rawLogTokens }
    if (name === '@/lib/utils') return { cn: (...values: unknown[]) => values.filter(Boolean).join(' ') }
    if (name === '@/lib/copy-to-clipboard') return { copyTextToClipboard: copy }
    if (name === 'lucide-react') return new Proxy({}, { get: () => 'svg' })
    throw new Error(`unexpected dependency ${name}`)
  } })
  return exports.OperationalLogPanel
}

test('follow pauses only beyond 28px; new snapshots signal unread logs until explicitly resumed', () => {
  let state = logFollowReducer(initialLogFollowState, { type: 'user-scroll', distance: 28 })
  assert.equal(state.following, true)
  state = logFollowReducer(state, { type: 'user-scroll', distance: 29 })
  assert.equal(state.following, false)
  assert.equal(state.hasNewLogs, false)
  state = logFollowReducer(state, { type: 'snapshot' })
  assert.equal(state.hasNewLogs, true)
  assert.equal(state.following, false)
  state = logFollowReducer(state, { type: 'resume' })
  assert.deepEqual(state, initialLogFollowState)
  state = logFollowReducer(state, { type: 'pause' })
  assert.equal(state.hasNewLogs, false)
  assert.deepEqual(logFollowReducer(state, { type: 'reset' }), initialLogFollowState)
})

test('raw token decoration preserves exact CRLF, whitespace, HTML and hidden-link text; search is literal', () => {
  const raw = '[2026-12-06 12:34:56] <img src=x onerror=alert(1)>\r\n  [链接已隐藏]\t& end\n'
  assert.equal(rawLogTokens(raw).map(token => token.text).join(''), raw)
  assert.ok(rawLogTokens(raw).some(token => token.kind === 'timestamp'))
  assert.ok(rawLogTokens(raw).some(token => token.kind === 'redacted'))
  assert.ok(rawLogTokens('12-06 14:30:01 扫描开始\n12-06 14:30:02 完成').filter(token => token.kind === 'timestamp').length === 2)
  assert.deepEqual(findLogMatches('a.* A.* a', 'a.*'), [{ start: 0, end: 3 }, { start: 4, end: 7 }])
  assert.deepEqual(findLogMatches(raw, ''), [])
})

test('raw panel renders escaped snapshot without fabricated structured metadata and fills all height layers', () => {
  const Panel = loadPanel()
  const html = renderToStaticMarkup(React.createElement(Panel, {
    rawText: '[2026-12-06 12:34:56] <script>alert("x")</script>\r\n[链接已隐藏]\n',
    logs: [{ id: 1, level: 'ERROR', stage: 'fake', message: 'structured-ignored', detail: null, created_at: null }],
    status: 'success', fillHeight: true, expandable: false,
  }))
  assert.match(html, /&lt;script&gt;/)
  assert.doesNotMatch(html, /<script|structured-ignored|当前动作|放大任务日志/)
  assert.match(html, /text-slate-400/)
  assert.match(html, /bg-amber-50/)
  assert.ok((html.match(/flex-1 min-h-0 max-h-none/g) ?? []).length >= 3)
  for (const label of ['自动跟随', '折行', '查找', '复制', '下载']) assert.ok(html.includes(label))
})

test('structured legacy current action remains; loading/error retain existing snapshot and warn', () => {
  const Panel = loadPanel()
  const logs = [{ id: 1, level: 'WARN', stage: 'downloading', message: 'existing record', detail: 'detail record', created_at: null }]
  for (const status of ['loading', 'error']) {
    const html = renderToStaticMarkup(React.createElement(Panel, { logs, status, error: 'poll failed' }))
    assert.match(html, /existing record/)
    assert.match(html, /detail record/)
    assert.match(html, /当前动作/)
    assert.match(html, status === 'error' ? /poll failed/ : /正在加载日志/)
    assert.match(html, /text-amber-700/)
  }
  const emptyRaw = renderToStaticMarkup(React.createElement(Panel, { rawText: '', status: 'empty', emptyLogsMessage: 'empty snapshot' }))
  assert.match(emptyRaw, /empty snapshot/)
  assert.doesNotMatch(emptyRaw, /当前动作/)
})

type TestElement = React.ReactElement<Record<string, unknown>>
function findElement(node: unknown, predicate: (node: TestElement) => boolean): TestElement | undefined {
  if (Array.isArray(node)) {
    for (const child of node) { const found = findElement(child, predicate); if (found) return found }
  }
  if (!React.isValidElement(node)) return
  const element = node as TestElement
  return predicate(element) ? element : findElement(element.props.children, predicate)
}

test('copy and txt download pass the exact raw string; literal HTML search renders safe marks', async () => {
  const states: unknown[] = []
  let hookIndex = 0
  const runtime = { ...React,
    useState(initial: unknown) {
      const index = hookIndex++
      if (!(index in states)) states[index] = initial
      return [states[index], (value: unknown) => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    useRef: () => ({ current: null }), useMemo: (callback: () => unknown) => callback(),
    useCallback: (callback: unknown) => callback, useEffect: () => {},
  } as unknown as typeof React
  const raw = '  [2026-12-06 12:34:56] <img src=x>\r\n[链接已隐藏]\t&\n\n'
  let copied: string | undefined
  let downloaded: Blob | undefined
  let clicked = false
  const link = { href: '', download: '', click() { clicked = true } }
  const Panel = loadPanel(runtime, {
    Blob, URL: { createObjectURL(blob: Blob) { downloaded = blob; return 'blob:snapshot' }, revokeObjectURL() {} },
    document: { createElement: () => link }, window: { setTimeout: (callback: () => void) => callback() },
  }, async text => { copied = text })
  const render = () => { hookIndex = 0; return Panel({ rawText: raw, status: 'success', expandable: false }) }
  const initial = render()
  const button = (tree: TestElement, name: string) => {
    const found = findElement(tree, node => node.type === 'button' && JSON.stringify(node.props.children)?.includes(name))
    assert.ok(found, `missing ${name}`)
    return found.props.onClick as () => void | Promise<void>
  }
  await button(initial, '复制')()
  button(initial, '下载')()
  assert.equal(copied, raw)
  assert.equal(await downloaded?.text(), raw)
  assert.equal(clicked, true)
  assert.equal(link.download, 'task-log.txt')
  button(initial, '查找')()
  const input = findElement(render(), node => node.type === 'input')
  assert.ok(input)
  ;(input.props.onChange as (event: object) => void)({ target: { value: '<img src=x>' } })
  const html = renderToStaticMarkup(render())
  assert.match(html, /<mark[^>]*>&lt;img src=x&gt;<\/mark>/)
  assert.doesNotMatch(html, /<img/)
  assert.match(html, /仅查找当前快照/)
  assert.match(html, /1 \/ 1/)
})

test('plain upward scroll event pauses without wheel; same-size resize does not invent user intent', () => {
  const states: unknown[] = []
  const refs: Array<{ current: unknown }> = []
  let stateIndex = 0
  let refIndex = 0
  let now = 1000
  const runtime = { ...React,
    useState(initial: unknown) {
      const index = stateIndex++
      if (!(index in states)) states[index] = initial
      return [states[index], (value: unknown) => { states[index] = typeof value === 'function' ? value(states[index]) : value }]
    },
    useRef(initial: unknown) { const index = refIndex++; return refs[index] ??= { current: initial } },
    useMemo: (callback: () => unknown) => callback(), useCallback: (callback: unknown) => callback, useEffect: () => {},
  } as unknown as typeof React
  const Panel = loadPanel(runtime, { Date: { now: () => now } })
  const props = { rawText: 'snapshot', status: 'success', expandable: false }
  const render = () => { stateIndex = 0; refIndex = 0; return Panel(props) }
  const followButton = (tree: TestElement) => {
    const button = findElement(tree, node => node.type === 'button' && JSON.stringify(node.props.children)?.includes('自动跟随'))
    assert.ok(button)
    return button
  }
  const viewport = { scrollHeight: 1000, clientHeight: 100, scrollTop: 900 }
  let tree = render()
  const scrollNode = findElement(tree, node => node.props['aria-label'] === '任务日志正文')
  assert.ok(scrollNode)
  ;(scrollNode as unknown as { ref: (element: object) => void }).ref(viewport)
  ;(followButton(tree).props.onClick as () => void)()
  tree = render()
  ;(followButton(tree).props.onClick as () => void)()
  now += 200
  tree = render()
  const scroll = findElement(tree, node => node.props['aria-label'] === '任务日志正文')?.props.onScroll as (event: object) => void
  // A viewport resize changes geometry and must not pause following.
  viewport.clientHeight = 200
  viewport.scrollTop = 800
  scroll({ currentTarget: viewport })
  assert.equal(followButton(render()).props['aria-pressed'], true)
  viewport.scrollTop = 0
  scroll({ currentTarget: viewport })
  assert.equal(followButton(render()).props['aria-pressed'], false)
  assert.equal(followButton(render()).props['aria-pressed'], false)
})

// Bounded hook host: executes dependency-aware component effects, cleanups and queued frames.
// Geometry is supplied explicitly; this tests effect decisions without pretending to be a browser.
function effectReader(initial: Record<string, unknown>) {
  const slots: Array<{ value?: unknown; deps?: unknown[]; cleanup?: () => void }> = []
  const effects: Array<() => void> = []
  const frames = new Map<number, () => void>()
  let index = 0
  let nextFrame = 0
  let now = 1000
  let props = initial
  let tree: TestElement
  let entryOffsets: Array<{ id: number; top: number }> = []
  const viewport = {
    scrollHeight: 1000, clientHeight: 100, scrollTop: 0, scrollLeft: 0,
    getBoundingClientRect: () => ({ top: 0, left: 0 }),
    querySelector: () => ({ getBoundingClientRect: () => ({ top: 20, left: 0 }) }),
    querySelectorAll: () => entryOffsets.map(entry => ({
      dataset: { logEntry: String(entry.id) },
      getBoundingClientRect: () => ({ top: entry.top - viewport.scrollTop, bottom: entry.top - viewport.scrollTop + 22 }),
    })),
  }
  const changed = (previous: unknown[] | undefined, next: unknown[] | undefined) => !previous || !next || previous.length !== next.length || next.some((value, key) => !Object.is(value, previous[key]))
  const runtime = { ...React,
    useState(initialValue: unknown) {
      const slot = slots[index++] ??= { value: initialValue }
      return [slot.value, (value: unknown) => { slot.value = typeof value === 'function' ? value(slot.value) : value }]
    },
    useRef(initialValue: unknown) { const slot = slots[index++] ??= { value: { current: initialValue } }; return slot.value },
    useMemo(callback: () => unknown, deps: unknown[]) {
      const slot = slots[index++] ??= {}
      if (changed(slot.deps, deps)) { slot.value = callback(); slot.deps = deps }
      return slot.value
    },
    useCallback(callback: unknown, deps: unknown[]) { return runtime.useMemo(() => callback, deps) },
    useEffect(callback: () => void | (() => void), deps?: unknown[]) {
      const slot = slots[index++] ??= {}
      if (changed(slot.deps, deps)) {
        effects.push(() => { slot.cleanup?.(); slot.cleanup = callback() || undefined })
        slot.deps = deps
      }
    },
  } as unknown as typeof React
  const Panel = loadPanel(runtime, {
    Date: class extends Date { static now() { return now } },
    window: {
      requestAnimationFrame(callback: () => void) { frames.set(++nextFrame, callback); return nextFrame },
      cancelAnimationFrame(id: number) { frames.delete(id) }, setTimeout: () => 1, clearTimeout() {},
    },
  })
  function render(next = props) {
    props = next
    index = 0
    tree = Panel(props)
    const node = findElement(tree, element => element.props['aria-label'] === '任务日志正文')
    assert.ok(node)
    ;(node as unknown as { ref: (element: object) => void }).ref(viewport)
    while (effects.length) effects.shift()?.()
    for (const [id, callback] of [...frames]) { frames.delete(id); callback() }
    now += 200
    return tree
  }
  function event(label: string, eventName = 'onClick', argument?: unknown) {
    const node = findElement(tree, element => element.props['aria-label'] === label || (element.type === 'button' && JSON.stringify(element.props.children)?.includes(label)))
    assert.ok(node, `missing ${label}`)
    ;(node.props[eventName] as (value?: unknown) => void)(argument)
  }
  render()
  return {
    viewport, render, event,
    entries(value: typeof entryOffsets) { entryOffsets = value },
    scroll(top: number) { viewport.scrollTop = top; event('任务日志正文', 'onWheel'); event('任务日志正文', 'onScroll', { currentTarget: viewport }) },
    following() { return findElement(render(), node => node.type === 'button' && JSON.stringify(node.props.children)?.includes('自动跟随'))?.props['aria-pressed'] },
  }
}

test('search previous/next pause following and the next real snapshot effect preserves the match position', () => {
  for (const direction of ['上一处', '下一处']) {
    const props = { rawText: 'needle\nneedle', status: 'success', expandable: false }
    const reader = effectReader(props)
    reader.event('查找')
    reader.render()
    reader.event('查找当前日志快照', 'onChange', { target: { value: 'needle' } })
    reader.render()
    reader.event(direction)
    assert.equal(reader.following(), false)
    const matchTop = reader.viewport.scrollTop
    reader.viewport.scrollHeight += 100
    reader.render({ ...props, rawText: `${props.rawText}\nnew line` })
    assert.equal(reader.viewport.scrollTop, matchTop)
  }
})

test('structured external scroll/ref pagination keeps the visible entry across prepend plus append and header removal', () => {
  const log = (id: number) => ({ id, level: 'INFO', stage: 'created', message: `entry ${id}`, detail: null, created_at: null })
  const externalRef = { current: null as unknown }
  let callbacks = 0
  const props = { logs: [log(10), log(11)], status: 'success', scrollKey: 'quark', scrollContainerRef: externalRef, onLogsScroll() { callbacks++ }, beforeLogs: React.createElement('button', {}, 'load older') }
  const reader = effectReader(props)
  assert.equal(externalRef.current, reader.viewport)
  reader.entries([{ id: 10, top: 40 }, { id: 11, top: 340 }])
  reader.scroll(60)
  assert.equal(callbacks, 1)
  // Earlier entries add 150px; disappearing beforeLogs removes 40px; a tail adds 90px.
  reader.entries([{ id: 9, top: 0 }, { id: 10, top: 150 }, { id: 11, top: 450 }, { id: 12, top: 750 }])
  reader.viewport.scrollHeight = 1200
  reader.render({ ...props, logs: [log(9), ...props.logs, log(12)], beforeLogs: null })
  assert.equal(reader.viewport.scrollTop, 170)
  reader.viewport.scrollHeight = 1300
  reader.render({ ...props, logs: [log(9), ...props.logs, log(12), log(13)], beforeLogs: null })
  assert.equal(reader.viewport.scrollTop, 170, 'tail-only append must preserve the existing pixel offset')
  const raw = effectReader({ rawText: 'old', status: 'success' })
  raw.scroll(60)
  raw.viewport.scrollHeight = 1200
  raw.render({ rawText: 'older\nold\nnew', status: 'success' })
  assert.equal(raw.viewport.scrollTop, 60, 'raw snapshot behavior stays unchanged')
})

test('real task reset effects clear horizontal scroll for scrollKey and selection changes', () => {
  const props = { rawText: 'wide log', status: 'success', scrollKey: 'task-a', hasSelection: true }
  const reader = effectReader(props)
  reader.viewport.scrollLeft = 280
  reader.render({ ...props, scrollKey: 'task-b' })
  assert.equal(reader.viewport.scrollLeft, 0)
  reader.viewport.scrollLeft = 280
  reader.render({ ...props, scrollKey: 'task-b', hasSelection: false })
  assert.equal(reader.viewport.scrollLeft, 0)
})
