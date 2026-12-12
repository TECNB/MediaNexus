import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const flush = () => new Promise(resolve => setImmediate(resolve))
const jsx = (type, props) => ({ type, props: props ?? {} })
function load(path, mocks = {}) {
  const output = ts.transpileModule(readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 },
  }).outputText
  const exports = {}
  runInNewContext(output, {
    exports, require: name => {
      if (name in mocks) return mocks[name]
      if (name === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' }
      if (name === '@/components/layout/page-container') return { PageContainer: ({ children, actions }) => jsx('section', { children: [actions, children] }) }
      if (name.endsWith('.css')) return {}
      if (name === '@/lib/utils') return { cn: (...args) => args.filter(Boolean).join(' ') }
      if (name === 'lucide-react') return new Proxy({}, { get: (_, name) => String(name) })
      if (name.startsWith('@/components/') || name.endsWith('/navigation')) return new Proxy({}, { get: (_, name) => String(name) })
      return require(name)
    },
    AbortController, Error, URLSearchParams, console,
    document: { visibilityState: 'hidden', addEventListener() {}, removeEventListener() {} },
    window: mocks.window ?? { setTimeout, clearTimeout, setInterval, clearInterval, requestAnimationFrame: callback => callback() },
    setTimeout, clearTimeout, setInterval, clearInterval,
  })
  return exports
}

// Minimal public React hook seam: drives actual exported page and its event props,
// not private helpers or source text. No DOM/layout assertions are inferred here.
function mount(path, name, mocks = {}) {
  const slots = [], effects = [], cleanups = []
  let cursor = 0, dirty = true, tree
  const same = (a, b) => a && b && a.length === b.length && a.every((x, i) => Object.is(x, b[i]))
  const react = {
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], value => {
        const next = typeof value === 'function' ? value(slots[index]) : value
        if (!Object.is(next, slots[index])) { slots[index] = next; dirty = true }
      }]
    },
    useRef(initial) { const index = cursor++; return slots[index] ??= { current: initial } },
    useEffect(callback, deps) {
      const index = cursor++
      if (!same(slots[index], deps)) { slots[index] = deps; effects.push(() => { cleanups[index]?.(); cleanups[index] = callback() }) }
    },
    useCallback(callback, deps) {
      const index = cursor++
      if (!same(slots[index]?.deps, deps)) slots[index] = { callback, deps }
      return slots[index].callback
    },
  }
  const component = load(path, { ...mocks, react })[name]
  function expand(node) {
    if (Array.isArray(node)) return node.map(expand)
    if (!node || typeof node !== 'object') return node
    if (typeof node.type === 'function') return expand(node.type(node.props))
    return { ...node, props: { ...node.props, children: expand(node.props.children) } }
  }
  function render() {
    let count = 0
    while (dirty || effects.length) {
      assert.ok(count++ < 30, 'render must converge')
      if (dirty) { dirty = false; cursor = 0; tree = expand(component()) }
      effects.splice(0).forEach(effect => effect())
    }
    return tree
  }
  return {
    render,
    async settle() { for (let i = 0; i < 5; i++) { render(); await flush() } return render() },
    unmount() { cleanups.forEach(cleanup => cleanup?.()) },
  }
}
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes)
  if (!node || typeof node !== 'object') return []
  return [node, ...nodes(node.props.children)]
}
function text(node) {
  if (Array.isArray(node)) return node.map(text).join('')
  if (node == null || typeof node === 'boolean') return ''
  return typeof node === 'object' ? text(node.props.children) : String(node)
}
const find = (tree, predicate) => { const node = nodes(tree).find(predicate); assert.ok(node, 'control exists'); return node }
const button = (tree, label) => find(tree, node => ['button', 'Button'].includes(node.type) && text(node).includes(label))
const apiError = { getJavaErrorMessage: error => error.message, isJavaRequestCanceledError: error => error.name === 'AbortError' }
const run = { id: 'run/1', scope: 'DAILY', status: 'PARTIAL_SUCCESS', started_at: '2026-12-06T01:00:00Z', finished_at: '2026-12-06T01:01:00Z', replaced: 1, skipped: 12, failed: 1, details_available: true }
const view = { enabled: false, daily_days: 7, weekly_days: 30, running: false, last_run: run }
const item = { id: 'i1', date_dir: '12.06', folder: 'LTX-001', is_temp: true, outcome: 'REPLACED', reason_code: 'REPLACED', reason_label: '替换完成', detail: '已更新原路径', task_id: 'task/1', task_status: 'SUCCEEDED', detail_path: '/tasks/adult/task%2F1' }
const page = { items: [item], total: 1, page: 1, page_size: 10, reason_counts: { NO_LTX_SOURCE: 8, ALREADY_LTX: 2, STRM_COUNT: 1, OTHER_SKIP: 1 } }
const router = { Link: 'Link', useSearchParams: () => [new URLSearchParams('source=LTX')], useNavigate: () => () => {}, useParams: () => ({ taskType: 'adult', taskId: 'task/1' }) }

test('LTX query API sends encoded run, server filters/paging and signal; POST is scope-only, single attempt', async () => {
  const calls = []
  let reject = false
  const client = Object.fromEntries(['get', 'put', 'post'].map(method => [method, async (...args) => {
    calls.push({ method, args })
    if (reject) throw new Error('网络中断')
    return { data: { code: 200, data: method === 'get' ? page : view } }
  }]))
  const api = load('lib/api/ltx-replacement.ts', { '@/lib/java-api': { ...apiError, javaApiClient: client } })
  const signal = new AbortController().signal
  assert.equal(await api.getLtxRunItems('run/1', { outcome: 'SKIPPED', reason_code: 'NO_LTX_SOURCE', q: 'LTX', page: 2, page_size: 20 }, signal), page)
  assert.equal(calls[0].args[0], '/api/v1/admin/ltx-replacement/runs/run%2F1/items')
  assert.equal(JSON.stringify(calls[0].args[1].params), JSON.stringify({ outcome: 'SKIPPED', reason_code: 'NO_LTX_SOURCE', q: 'LTX', page: 2, page_size: 20 }))
  assert.equal(calls[0].args[1].signal, signal)
  await api.startLtxReplacement('DAILY', signal)
  assert.equal(JSON.stringify(calls[1].args[1]), '{"scope":"DAILY"}')
  reject = true
  await assert.rejects(api.startLtxReplacement('WEEKLY'), /网络中断/)
  assert.equal(calls.filter(call => call.method === 'post').length, 2)
})

test('initial failure never shows default settings or writes; retry is GET-only', async () => {
  let reads = 0, writes = 0
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    '@/lib/api/ltx-replacement': { getLtxReplacement: async () => { reads++; throw new Error('读取失败') }, saveLtxReplacement: () => writes++, startLtxReplacement: () => writes++ },
  })
  try {
    let tree = await app.settle()
    assert.ok(text(tree).includes('无法读取'))
    assert.equal(nodes(tree).filter(node => node.type === 'input').length, 0)
    assert.equal(nodes(tree).filter(node => node.props.to === '/tasks?source=LTX').length, 1)
    button(tree, '重新读取').props.onClick()
    tree = await app.settle()
    assert.equal(reads, 2)
    assert.equal(writes, 0)
  } finally { app.unmount() }
})

test('B drawer keeps draft separate; default tab, reason chips, paging/search and returned task path work', async () => {
  const queries = [], starts = [], saves = []
  let snapshot = view
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    '@/lib/api/ltx-replacement': {
      getLtxReplacement: async () => snapshot,
      getLtxRunItems: async (id, params) => { queries.push({ id, ...params }); return { ...page, page: params.page, page_size: params.page_size, total: params.outcome === 'SKIPPED' ? 12 : 1 } },
      saveLtxReplacement: async body => { saves.push(body); return { ...view, ...body } },
      startLtxReplacement: async scope => { starts.push(scope); snapshot = { ...view, running: true }; return snapshot },
    },
  })
  try {
    let tree = await app.settle()
    assert.equal(queries.at(-1).outcome, 'REPLACED')
    assert.ok(nodes(tree).some(node => node.props.to === item.detail_path))
    button(tree, '调整策略设置').props.onClick()
    tree = app.render()
    const daily = find(tree, node => node.type === 'input' && node.props.value === '7')
    daily.props.onChange({ target: { value: '14' } })
    tree = app.render()
    assert.ok(text(tree).includes('未保存'))
    button(tree, '执行每日窗口').props.onClick()
    tree = await app.settle()
    assert.deepEqual(starts, ['DAILY'])
    assert.equal(saves.length, 0)
    assert.ok(nodes(tree).some(node => node.type === 'input' && node.props.value === '14'))
    assert.ok(text(tree).includes('上一轮执行归档'))
    find(tree, node => node.props.role === 'tab' && text(node).includes('已跳过')).props.onClick()
    tree = await app.settle()
    const selectedTab = find(tree, node => node.props.role === 'tab' && node.props['aria-selected'])
    selectedTab.props.onKeyDown({ key: 'End', preventDefault() {} })
    tree = await app.settle()
    assert.equal(queries.at(-1).outcome, 'SKIPPED')
    button(tree, '下一页').props.onClick()
    tree = await app.settle()
    assert.equal(queries.at(-1).page, 2)
    button(tree, '暂无单文件 LTX 源').props.onClick()
    tree = await app.settle()
    assert.equal(queries.at(-1).reason_code, 'NO_LTX_SOURCE')
    find(tree, node => node.type === 'select' && node.props['aria-label'] === '每页条数').props.onChange({ target: { value: '20' } })
    await app.settle()
    assert.equal(queries.at(-1).page_size, 20)
    assert.ok(text(tree).includes('暂无单文件 LTX 源 8'))
    tree = app.render()
    find(tree, node => node.type === 'input' && node.props.type === 'search').props.onChange({ target: { value: '作品' } })
    tree = app.render()
    find(tree, node => node.type === 'form' && node.props.role === 'search').props.onSubmit({ preventDefault() {} })
    await app.settle()
    assert.equal(queries.at(-1).q, '作品')
    assert.equal(queries.at(-1).page, 1)
    tree = app.render()
    find(tree, node => node.type === 'select' && node.props['aria-label'] === '每页条数').props.onChange({ target: { value: '50' } })
    await app.settle()
    assert.equal(queries.at(-1).page_size, 50)
  } finally { app.unmount() }
})

test('legacy summary and null completed run never fabricate details or mix in current run', async () => {
  for (const snapshot of [{ ...view, last_run: { ...run, details_available: false } }, { ...view, running: true, last_run: null, current_run: { ...run, id: 'active', status: 'DOWNLOADING', finished_at: null } }]) {
    let queries = 0
    const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
      'react-router-dom': router,
      '@/lib/api/ltx-replacement': { getLtxReplacement: async () => snapshot, getLtxRunItems: () => { queries++ } },
    })
    try {
      const tree = await app.settle()
      assert.equal(queries, 0)
      assert.ok(text(tree).includes(snapshot.last_run ? '历史' : '还没有已完成'))
      assert.equal(nodes(tree).filter(node => node.props.role === 'tab').length, 0)
    } finally { app.unmount() }
  }
})

test('task-center public list/detail API retains LTX source, real detail path and typed task routing', async () => {
  const calls = []
  const result = { ...page, logs: [], detail_path: item.detail_path, source_type: 'LTX' }
  const api = load('lib/api/task-center.ts', { '@/lib/java-api': { ...apiError, javaApiClient: { get: async (...args) => { calls.push(args); return { data: { code: 200, data: result } } } } } })
  const signal = new AbortController().signal
  assert.equal(await api.listOpenListTaskCenterItems({ view: 'ALL', product_type: 'ALL', source_type: 'LTX', page: 1, page_size: 10 }, signal), result)
  assert.equal(calls[0][1].params.source_type, 'LTX')
  assert.equal(calls[0][1].signal, signal)
  assert.equal(await api.getOpenListTaskCenterDetail('ADULT', 'task/1', signal), result)
  assert.equal(calls[1][0], '/api/v1/task-center/openlist-ingest/tasks/adult/task%2F1')
})

test('task center reads source=LTX URL and renders API-provided detail link', async () => {
  const queries = []
  const app = mount('pages/tasks/index.tsx', 'TaskCenterPage', {
    'react-router-dom': router,
    '@/lib/use-auth': { useAuth: () => ({ user: { role: 'ADMIN' } }) },
    '@/lib/java-api': apiError,
    '@/lib/api/task-center': { listOpenListTaskCenterItems: async params => { queries.push(params); return { items: [{ ...item, title: 'LTX-001', product_type: 'ADULT', source_type: 'LTX', status: 'FAILED', stage: 'failed' }], total: 1, page: 1, page_size: 10 } } },
  })
  try {
    const tree = await app.settle()
    assert.equal(queries[0].source_type, 'LTX')
    assert.ok(nodes(tree).some(node => node.type === 'option' && node.props.value === 'LTX'))
    assert.ok(nodes(tree).some(node => node.props.to === item.detail_path))
    assert.ok(text(tree).includes('LTX 原位替换'))
  } finally { app.unmount() }
})

test('LTX task detail labels source and hides unsupported Adult recovery for every status', async () => {
  for (const status of ['FAILED', 'INTERRUPTED', 'PARTIAL_SUCCESS', 'DOWNLOADING', 'SUCCEEDED']) {
    const detail = { id: 'task/1', task_type: 'ADULT', product_type: 'ADULT', source_type: 'LTX', status, title: 'LTX-001', stage: 'failed', logs: [], failed_magnets: [], progress: {}, attempt_chain: { attempts: [] } }
    const app = mount('pages/tasks/detail.tsx', 'TaskCenterDetailPage', {
      'react-router-dom': router,
      '@/lib/java-api': apiError,
      '@/lib/api/task-center': { getOpenListTaskCenterDetail: async () => detail },
      '@/lib/use-auth': { useAuth: () => ({ user: { id: 1, role: 'ADMIN' } }) },
      '@/lib/release-selection': {},
      '@/lib/task-log': { aggregateTaskLogs: () => ({ stages: [], issues: [], conclusion: {}, logs: [] }), isTaskDelivering: () => false, sanitizeLogText: value => value, structuredLogDetail: () => '' },
    })
    try {
      const tree = await app.settle()
      assert.ok(text(tree).includes('LTX 原位替换'))
      assert.ok(text(tree).includes('暂不支持'))
      assert.equal(nodes(tree).filter(node => ['button', 'Button'].includes(node.type) && /重试|恢复|取消/.test(text(node))).length, 0)
    } finally { app.unmount() }
  }
})

test('save validates numeric window and explicitly persists draft; discard returns to saved settings', async () => {
  const writes = []
  let snapshot = { ...view, last_run: null }
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    '@/lib/api/ltx-replacement': {
      getLtxReplacement: async () => snapshot,
      saveLtxReplacement: async body => { writes.push(body); snapshot = { ...snapshot, ...body }; return snapshot },
    },
  })
  try {
    let tree = await app.settle()
    button(tree, '调整策略设置').props.onClick()
    tree = app.render()
    find(tree, node => node.type === 'input' && node.props.value === '7').props.onChange({ target: { value: '1e2' } })
    tree = app.render()
    assert.equal(button(tree, '保存设置').props.disabled, true)
    button(tree, '放弃修改').props.onClick()
    tree = app.render()
    find(tree, node => node.type === 'input' && node.props.value === '7').props.onChange({ target: { value: '14' } })
    tree = app.render()
    find(tree, node => node.props.role === 'switch').props.onClick()
    tree = app.render()
    find(tree, node => node.type === 'form' && node.props.id === 'ltx-policy').props.onSubmit({ preventDefault() {} })
    tree = await app.settle()
    assert.equal(JSON.stringify(writes), '[{"enabled":true,"daily_days":14,"weekly_days":30}]')
    assert.ok(text(tree).includes('每日近 14 天'))
    assert.equal(button(tree, '保存设置').props.disabled, true)
  } finally { app.unmount() }
})

test('unknown POST result blocks duplicate starts and only explicit GET reconciliation unlocks it', async () => {
  let posts = 0, reads = 0, resolveStart
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    '@/lib/api/ltx-replacement': {
      getLtxReplacement: async () => { reads++; return { ...view, last_run: null } },
      startLtxReplacement: () => { posts++; return new Promise((_, reject) => { resolveStart = () => reject(new Error('连接中断')) }) },
    },
  })
  try {
    let tree = await app.settle()
    const start = button(tree, '执行每日窗口')
    start.props.onClick(); start.props.onClick()
    assert.equal(posts, 1)
    resolveStart()
    tree = await app.settle()
    assert.equal(button(tree, '执行每日窗口').props.disabled, true)
    assert.ok(text(tree).includes('启动结果尚未确认'))
    assert.equal(reads, 1)
    button(tree, '重新读取状态').props.onClick()
    tree = await app.settle()
    assert.equal(reads, 2)
    assert.equal(posts, 1)
    assert.equal(button(tree, '执行每日窗口').props.disabled, false)
  } finally { app.unmount() }
})

test('late list responses are aborted, cannot overwrite selected tab; item error retry stays read-only', async () => {
  const requests = []
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    '@/lib/api/ltx-replacement': {
      getLtxReplacement: async () => view,
      getLtxRunItems: (id, query, signal) => new Promise((resolve, reject) => requests.push({ id, query, signal, resolve, reject })),
    },
  })
  try {
    let tree = await app.settle()
    find(tree, node => node.props.role === 'tab' && text(node).includes('失败项')).props.onClick()
    tree = await app.settle()
    assert.equal(requests[0].signal.aborted, true)
    requests[1].reject(new Error('明细服务失败'))
    tree = await app.settle()
    assert.ok(text(tree).includes('明细服务失败'))
    button(tree, '重新读取明细').props.onClick()
    await app.settle()
    requests[2].resolve({ ...page, items: [], total: 0 })
    tree = await app.settle()
    assert.ok(text(tree).includes('本轮无失败项'))
    requests[0].resolve(page)
    tree = await app.settle()
    assert.ok(text(tree).includes('本轮无失败项'))
    assert.equal(nodes(tree).filter(node => node.props.to === item.detail_path).length, 0)
  } finally { app.unmount() }
})

test('all-skipped run opens REPLACED empty state and preflight failure has no fabricated task link', async () => {
  const queries = []
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    '@/lib/api/ltx-replacement': {
      getLtxReplacement: async () => ({ ...view, last_run: { ...run, replaced: 0, failed: 0 } }),
      getLtxRunItems: async (id, query) => { queries.push(query); return { ...page, items: query.outcome === 'FAILED' ? [{ ...item, outcome: 'FAILED', task_id: null, task_status: null, detail_path: null }] : [], total: query.outcome === 'FAILED' ? 1 : 0 } },
    },
  })
  try {
    let tree = await app.settle()
    assert.equal(queries[0].outcome, 'REPLACED')
    assert.ok(text(tree).includes('本轮没有新替换的作品'))
    assert.ok(text(tree).includes('均已按规则跳过'))
    find(tree, node => node.props.role === 'tab' && text(node).includes('失败项')).props.onClick()
    tree = await app.settle()
    assert.ok(text(tree).includes('前置检查失败'))
    assert.ok(text(tree).includes('未进入任务中心'))
    assert.equal(nodes(tree).filter(node => node.props.to === item.detail_path).length, 0)
  } finally { app.unmount() }
})

test('polling preserves draft, separates current from archive, retries only reads and stops after completion', async () => {
  const timers = new Map()
  let timerId = 0, reads = 0, itemReads = 0, snapshot = { ...view, running: true, current_run: { ...run, id: 'active', status: 'DOWNLOADING', finished_at: null } }
  const app = mount('pages/automation/ltx.tsx', 'LtxReplacementPage', {
    'react-router-dom': router,
    window: { setTimeout(callback, delay) { const id = ++timerId; timers.set(id, { callback, delay }); return id }, clearTimeout(id) { timers.delete(id) } },
    '@/lib/api/ltx-replacement': {
      getLtxReplacement: async () => { reads++; if (reads === 3) throw new Error('状态同步失败'); return snapshot },
      getLtxRunItems: async () => { itemReads++; return page },
    },
  })
  async function tickPoll() {
    const entry = [...timers.entries()].find(([, timer]) => timer.delay === 3000)
    assert.ok(entry)
    timers.delete(entry[0]); entry[1].callback()
    return app.settle()
  }
  try {
    let tree = await app.settle()
    assert.ok(text(tree).includes('上一轮执行归档'))
    assert.ok(text(tree).includes('当前轮次：每日窗口 · 下载中'))
    button(tree, '调整策略设置').props.onClick()
    tree = app.render()
    find(tree, node => node.type === 'input' && node.props.value === '7').props.onChange({ target: { value: '14' } })
    app.render()
    tree = await tickPoll()
    assert.ok(nodes(tree).some(node => node.type === 'input' && node.props.value === '14'))
    tree = await tickPoll()
    assert.ok(text(tree).includes('状态同步失败'))
    const readsBeforeRecovery = itemReads
    snapshot = { ...view, running: false, last_run: { ...run, status: 'SUCCEEDED', replaced: 2, failed: 0, finished_at: '2026-12-06T01:02:00Z' } }
    tree = await tickPoll()
    assert.ok(text(tree).includes('最近一轮执行结果'))
    assert.equal(itemReads, readsBeforeRecovery + 1, 'same run identity refetches recovered results')
    assert.equal(text(tree).includes('状态同步失败'), false)
    assert.equal([...timers.values()].filter(timer => timer.delay === 3000).length, 0)
    assert.equal(reads, 4)
  } finally { app.unmount() }
})
