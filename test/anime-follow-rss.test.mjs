import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import React from 'react'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function load(path, mocks) {
  const filename = new URL(`../${path}`, import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(filename, 'utf8'), {
    fileName: filename.pathname,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  })
  const module = { exports: {} }
  runInNewContext(outputText, {
    module, exports: module.exports, require: name => name in mocks ? mocks[name] : require(name),
    AbortController, URL, sessionStorage: mocks.storage, crypto: { getRandomValues: bytes => bytes.fill(0) },
  }, { filename: filename.pathname })
  return module.exports
}
const plain = value => JSON.parse(JSON.stringify(value))
const deferred = () => {
  let resolve, reject
  const promise = new Promise((yes, no) => { resolve = yes; reject = no })
  return { promise, resolve, reject }
}
const candidate = {
  candidate_ref: 'server-issued-ref', title: '测试番剧', season: 8, group: '客户端组',
  resolution: '1080p', subtitle: '简中', rss_url: 'https://client.invalid/rss',
}
const preview = {
  operation_id: 'operation-1', rule_id: 123, status: 'PREVIEW',
  rss_url: 'https://server.example/rss?token=synthetic', group: '服务器组', message: '服务器预览说明',
}
function storage() {
  const values = new Map()
  return { values, getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) }
}

function mount(options = {}) {
  const slots = []
  const effects = []
  const calls = { previews: [], confirms: [], searches: [], successes: [], closes: 0 }
  const store = options.storage ?? storage()
  let cursor = 0, dirty = false, tree
  const { RssSelectionModal, SubscriptionActions } = load(options.state ? 'src/pages/anime-follow/subscription-actions.tsx' : 'src/pages/anime-follow/rss-selection-modal.tsx', {
    storage: store,
    './operation-id': load('src/pages/anime-follow/operation-id.ts', {}),
    react: {
      useState(initial) {
        const index = cursor++
        if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
        return [slots[index], update => {
          const value = typeof update === 'function' ? update(slots[index]) : update
          if (!Object.is(value, slots[index])) { slots[index] = value; dirty = true }
        }]
      },
      useRef(initial) {
        const index = cursor++
        return slots[index] ??= { current: initial }
      },
      useEffect(action, deps) {
        const index = cursor++
        const previous = slots[index]
        if (!previous || deps.some((value, i) => !Object.is(value, previous.deps[i]))) {
          slots[index] = { deps, cleanup: previous?.cleanup }
          effects.push(() => { slots[index].cleanup?.(); slots[index].cleanup = action() })
        }
      },
    },
    '@/components/ui/button': { Button: 'button' },
    './follow-components': { FollowModal: 'dialog' },
    'lucide-react': { Loader2: 'i', Search: 'i' },
    '@/lib/utils': { cn: (...values) => values.join(' ') },
    '@/lib/java-api': { getJavaErrorMessage: cause => cause.message, isJavaRequestCanceledError: () => false },
    '@/lib/api/anime-follow': {
      changeFollowState: options.state,
      inspectFollowState: options.inspect,
      getAnimeFollowProviders: () => options.providers ?? Promise.resolve(['mikan', 'other']),
      searchAnimeFollow: (...args) => {
        calls.searches.push(args)
        return options.search?.(...args) ?? Promise.resolve({ items: [candidate] })
      },
      previewAnimeFollowRss: (...args) => {
        calls.previews.push(args)
        return options.preview?.(...args) ?? Promise.resolve(preview)
      },
      confirmAnimeFollowRss: (...args) => {
        calls.confirms.push(args)
        return options.confirm?.(...args) ?? Promise.resolve({ ...preview, status: 'CONFIRMED' })
      },
    },
  })
  function render() {
    do {
      dirty = false
      cursor = 0
      tree = options.state ? SubscriptionActions({
        subscription: { rule_id: 123, current_enabled: !!options.enabled },
        onLocate: options.locate, onChanged: message => calls.successes.push(message),
      }) : RssSelectionModal({
        subscription: { rule_id: 123, title: '测试番剧', season: 1, group: '原组', current_enabled: false },
        onClose: () => { calls.closes++ }, onConfirmed: result => calls.successes.push(result),
      })
      effects.splice(0).forEach(effect => effect())
    } while (dirty)
  }
  const nodes = () => {
    const result = []
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!React.isValidElement(node)) return
      result.push(node)
      walk(node.props.children)
    }
    walk(tree)
    return result
  }
  const text = node => Array.isArray(node) ? node.map(text).join('') : React.isValidElement(node) ? text(node.props.children) : node == null ? '' : String(node)
  const button = label => nodes().find(node => node.type === 'button' && text(node) === label)
  const input = id => nodes().find(node => node.props.id === id)
  const click = label => { const node = button(label); assert.ok(node, label); assert.ok(!node.props.disabled, label); node.props.onClick(); render() }
  const change = (id, value) => { input(id).props.onChange({ target: { value } }); render() }
  async function settle() { for (let i = 0; i < 8; i++) { await Promise.resolve(); render() } }
  const selectCandidate = () => {
    const node = nodes().find(node => node.type === 'button' && text(node).startsWith('测试番剧 · 第'))
    assert.ok(node, 'candidate exists')
    node.props.onClick()
    render()
  }
  render()
  return { calls, store, nodes, button, input, click, change, settle, render, selectCandidate,
    close: () => { tree.props.onClose(); render() }, text: () => text(tree),
    unmount: () => slots.forEach(slot => slot?.cleanup?.()),
  }
}

test('candidate uses only server reference; explicit preview displays server data and confirmation saves once', async () => {
  const pending = deferred()
  const ui = mount({ confirm: () => pending.promise })
  await ui.settle()
  ui.selectCandidate()
  ui.click('预览 RSS')
  await ui.settle()
  assert.deepEqual(plain(ui.calls.previews[0].slice(0, 2)), [123, { candidate_ref: 'server-issued-ref' }])
  assert.equal(ui.calls.previews[0][2].aborted, false)
  assert.match(ui.text(), /server.example/)
  assert.doesNotMatch(ui.text(), /synthetic/)
  assert.match(ui.nodes()[0].props.description, /服务器组/)
  assert.match(ui.text(), /服务器预览说明/)
  assert.equal(ui.calls.successes.length, 0)
  assert.equal(ui.store.values.size, 0)
  const save = ui.button('仅保存 RSS').props.onClick
  save(); save(); ui.render()
  assert.equal(ui.calls.confirms.length, 1)
  assert.deepEqual(ui.calls.confirms[0], ['operation-1'])
  assert.equal(ui.nodes().some(node => node.type === 'fieldset'), false)
  assert.equal(ui.button('正在保存…').props.disabled, true)
  ui.close()
  assert.equal(ui.calls.closes, 0)

  pending.resolve({ ...preview, status: 'CONFIRMED' })
  await ui.settle()
  assert.equal(ui.calls.successes.length, 1)
  assert.equal(ui.store.values.size, 0)
})

test('manual input never fetches the URL automatically and sends the selected user-facing parser', async () => {
  const ui = mount()
  await ui.settle()
  ui.click('手动粘贴 RSS 链接')
  ui.change('follow-manual-rss', 'https://manual.example/feed')
  ui.change('follow-rss-parser', 'parser')
  assert.equal(ui.calls.previews.length, 0)
  assert.match(ui.text(), /Mikan通用/)
  assert.doesNotMatch(ui.text(), /tmdb/)
  ui.click('预览 RSS')
  await ui.settle()
  assert.deepEqual(plain(ui.calls.previews[0].slice(0, 2)), [123, { rss_url: 'https://manual.example/feed', parser: 'parser' }])
  ui.click('上一步')
  ui.change('follow-manual-rss', 'file:///etc/passwd')
  assert.equal(ui.button('预览 RSS').props.disabled, true)
  assert.equal(ui.store.values.size, 0)
})

test('unknown/error keeps operation ID, blocks source changes and retries only the same confirmation', async () => {
  let attempt = 0
  const ui = mount({ confirm: () => ++attempt === 1 ? Promise.reject(new Error('timeout')) : Promise.resolve({ ...preview, status: 'CONFIRMED' }) })
  await ui.settle()
  ui.selectCandidate(); ui.click('预览 RSS'); await ui.settle()
  ui.click('仅保存 RSS'); await ui.settle()
  assert.equal(ui.calls.successes.length, 0)
  assert.doesNotMatch(ui.text(), /timeout/)
  assert.equal(ui.nodes().some(node => node.type === 'fieldset'), false)

  ui.click('重新确认同一操作'); await ui.settle()
  assert.equal(ui.calls.previews.length, 1)
  assert.deepEqual(ui.calls.confirms, [['operation-1'], ['operation-1']])
  assert.equal(ui.calls.successes.length, 1)
})

test('reload resumes stored operation only on explicit confirmation; confirmation is not aborted on unmount', async () => {
  const store = storage()
  store.setItem('anime-follow:rss-change:123', JSON.stringify({ operation_id: 'operation-1', rule_id: 123 }))
  const pending = deferred()
  const ui = mount({ storage: store, confirm: () => pending.promise })
  await ui.settle()
  assert.equal(ui.calls.confirms.length, 0)
  assert.equal(ui.calls.previews.length, 0)
  ui.click('重新确认同一操作')
  ui.unmount()
  assert.equal(ui.calls.confirms[0].length, 1, 'confirm has no AbortSignal')
  assert.equal(store.values.size, 1)
  pending.resolve({ ...preview, status: 'CONFIRMED' })
  await ui.settle()
  assert.equal(ui.calls.successes.length, 0, 'unmounted dialog does not invoke page callback')
  assert.equal(store.values.size, 0)
})

test('changing keyword, mode, site, or filter invalidates preview and aborts old GET', async () => {
  for (const change of [
    ui => ui.change('follow-rss-term', '新名称'),
    ui => ui.click('手动粘贴 RSS 链接'),
    ui => ui.change('follow-rss-site', 'other'),
    ui => ui.change('follow-rss-resolution', '1080p'),
    ui => ui.change('follow-rss-subtitle', '简中'),
  ]) {
    const ui = mount()
    await ui.settle()
    ui.selectCandidate(); ui.click('预览 RSS'); await ui.settle()
    const oldGet = ui.calls.searches[0][2]
    ui.click('上一步')
    change(ui)
    assert.equal(oldGet.aborted, true)
    assert.equal(ui.button('仅保存 RSS'), undefined)
    assert.equal(ui.button('预览 RSS').props.disabled, true)
    assert.equal(ui.store.values.size, 0)
    assert.equal(ui.calls.confirms.length, 0)
  }
})

test('late GET after keyword edit cannot restore an old candidate', async () => {
  const pending = deferred()
  const ui = mount({ search: () => pending.promise })
  await ui.settle()
  ui.change('follow-rss-term', '新名称')
  assert.equal(ui.calls.searches[0][2].aborted, true)
  pending.resolve({ items: [candidate] })
  await ui.settle()
  assert.equal(ui.nodes().some(node => node.type === 'button' && node.props['aria-pressed'] === false && node.props.children?.[0]?.type === 'span'), false)
  assert.equal(ui.button('预览 RSS').props.disabled, true)
})

test('preview failure does not save; non-CONFIRMED response preserves the operation for retry', async () => {
  const failed = mount({ preview: () => Promise.reject(new Error('预览失败')) })
  await failed.settle()
  failed.selectCandidate(); failed.click('预览 RSS'); await failed.settle()
  assert.match(failed.text(), /预览失败/)
  assert.equal(failed.calls.confirms.length, 0)
  assert.equal(failed.store.values.size, 0)
  const unknown = mount({ confirm: () => Promise.resolve({ ...preview, status: 'UNKNOWN' }) })
  await unknown.settle()
  unknown.selectCandidate(); unknown.click('预览 RSS'); await unknown.settle()
  unknown.click('仅保存 RSS'); await unknown.settle()
  assert.equal(unknown.calls.successes.length, 0)
  assert.equal(unknown.store.values.size, 1)
  assert.ok(unknown.button('重新确认同一操作'))
})

test('cancelled snapshot conflict clears operation and permits a fresh preview', async () => {
  const ui = mount({ confirm: () => Promise.resolve({ ...preview, status: 'CANCELLED', message: '原规则已变化' }) })
  await ui.settle()
  ui.selectCandidate(); ui.click('预览 RSS'); await ui.settle()
  ui.click('仅保存 RSS'); await ui.settle()
  assert.equal(ui.calls.successes.length, 0)
  assert.equal(ui.store.values.size, 0)
  assert.equal(ui.nodes().find(node => node.type === 'fieldset').props.disabled, false)
  assert.match(ui.text(), /原规则已变化/)
  assert.ok(ui.button('预览 RSS'))
})

test('Java API uses code/data, preview signal, exact routes, and confirmation without cancellation config', async () => {
  const calls = []
  const api = load('src/lib/api/anime-follow.ts', {
    '@/lib/java-api': {
      javaApiClient: { post: async (...args) => { calls.push(args); return { data: { code: 200, data: preview } } } },
      getJavaErrorMessage: error => error.message, isJavaRequestCanceledError: () => false,
    },
  })
  const controller = new AbortController()
  assert.equal((await api.previewAnimeFollowRss(123, { candidate_ref: 'ref' }, controller.signal)).operation_id, 'operation-1')
  await api.confirmAnimeFollowRss('op/1')
  assert.equal(calls[0][0], '/api/v1/resources/anime/follow/rules/123/rss/preview')
  assert.deepEqual(plain(calls[0][1]), { candidate_ref: 'ref' })
  assert.equal(calls[0][2].signal, controller.signal)
  assert.deepEqual(calls[1], ['/api/v1/resources/anime/follow/rss-changes/op%2F1/confirm'])
  const failed = load('src/lib/api/anime-follow.ts', {
    '@/lib/java-api': {
      javaApiClient: { post: async () => ({ data: { code: 409, data: null, message: '操作冲突' } }) },
      getJavaErrorMessage: error => error.message, isJavaRequestCanceledError: () => false,
    },
  })
  await assert.rejects(failed.confirmAnimeFollowRss('op'), /操作冲突/)
})

test('rule state sends one explicit operation and checks an uncertain result without a second write', async () => {
  const calls = []
  const invoke = async (...args) => {
    calls.push(args)
    return { data: { code: 200, data: { rule_id: 123, status: calls.length === 1 ? 'UNKNOWN' : 'CONFIRMED' } } }
  }
  const api = load('src/lib/api/anime-follow.ts', {
    '@/lib/java-api': { javaApiClient: { post: invoke, get: invoke } },
  })
  assert.equal((await api.changeFollowState(123, false, 'op-1')).status, 'UNKNOWN')
  assert.equal((await api.inspectFollowState('op-1')).status, 'CONFIRMED')
  assert.deepEqual(plain(calls), [
    ['/api/v1/resources/anime/follow/rules/123/state', { enabled: false, operation_id: 'op-1' }],
    ['/api/v1/resources/anime/follow/rule-operations/op-1'],
  ])
})

test('pause waits for confirmation and reads back the same operation without another write', async () => {
  const requests = []
  const response = deferred()
  const ui = mount({
    enabled: true,
    state: (...args) => { requests.push(args); return response.promise },
    inspect: async id => { requests.push([id]); return { status: 'CONFIRMED', rule_id: 123, message: '订阅已暂停' } },
  })
  const click = ui.button('暂停订阅').props.onClick
  click(); click(); ui.render()
  assert.equal(ui.button('正在核实…').props.disabled, true)
  response.resolve({ status: 'UNKNOWN', rule_id: 123, message: '待核实' })
  await ui.settle()
  assert.equal(ui.calls.successes.length, 0)
  ui.click('查询原操作'); await ui.settle()
  assert.deepEqual(requests, [[123, false, '00000000-0000-4000-8000-000000000000'], ['00000000-0000-4000-8000-000000000000']])
  assert.deepEqual(ui.calls.successes, ['订阅已暂停'])
})

test('resume conflict offers a direct path to the active rule', async () => {
  let located
  const ui = mount({
    state: async () => ({ status: 'CONFLICT', rule_id: 321, message: '已有订阅' }),
    locate: id => { located = id },
  })
  ui.click('恢复订阅'); await ui.settle()
  ui.click('查看原订阅 #321')
  assert.equal(located, 321)
  assert.equal(ui.calls.successes.length, 0)
})

test('preview shows actual fallback and retains the selected scope for save and fill', async () => {
  const ui = mount({ preview: async () => ({ ...preview, plan: { count: 1, collected: 3, resources: [
    { episode: 9, title: '实际标题', source: 'OTHER', group: '兜底组', selected: true, exception: true, reason: '将补集' },
  ] } }) })
  await ui.settle()
  ui.selectCandidate(); ui.click('预览 RSS'); await ui.settle()
  assert.match(ui.text(), /实际标题/)
  assert.match(ui.text(), /其他字幕组兜底/)
  const toggle = () => ui.nodes().find(node => node.props.type === 'checkbox')
  toggle().props.onChange({ target: { checked: false } }); ui.render()
  assert.equal(ui.button('保存并补集').props.disabled, true)
  toggle().props.onChange({ target: { checked: true } }); ui.render()
  ui.click('保存并补集'); await ui.settle()
  assert.deepEqual(ui.calls.confirms, [['operation-1', true]])
})
