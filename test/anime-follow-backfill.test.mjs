import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const path = new URL('../src/pages/anime-follow/backfill-panel.tsx', import.meta.url)
function mount(subscription, storageBlocked = false) {
  const slots = [], calls = [], storage = new Map()
  let i, finish
  const ids = {}
  const source = readFileSync(new URL('../src/pages/anime-follow/operation-id.ts', import.meta.url), 'utf8')
  runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: ids, crypto: { getRandomValues: bytes => bytes.fill(1) } })
  const mocks = {
    './operation-id': ids,
    '@/components/resources/season-stock': { StockPanel: 'stock', useSeasonStock: () => ({ stock: { episodes: [] } }) },
    react: {
      useState(value) {
        const at = i++
        if (!(at in slots)) slots[at] = typeof value === 'function' ? value() : value
        return [slots[at], next => { slots[at] = next }]
      },
      useRef(value) { return slots[i++] ??= { current: value } },
      useEffect(effect) { effect() },
    },
    'react-router-dom': { Link: 'a' },
    '@/components/ui/button': { Button: 'button' },
    '@/lib/api/anime-follow': {
      submitAnimeBackfill(...args) { calls.push(args); return new Promise(resolve => { finish = resolve }) },
    },
  }
  const output = ts.transpileModule(readFileSync(path, 'utf8'), { fileName: path.pathname,
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 } })
  const component = {}
  runInNewContext(output.outputText, { exports: component, require: name => mocks[name] ?? require(name),
    crypto: { getRandomValues: bytes => bytes.fill(1) },
    sessionStorage: { getItem: key => { if (storageBlocked) throw new Error('storage denied'); return storage.get(key) }, setItem: (key, value) => { if (storageBlocked) throw new Error('storage denied'); storage.set(key, value) }, removeItem: key => storage.delete(key) },
  })
  function render() {
    i = 0
    const result = component.BackfillPanel({ subscription: { history: [], ...subscription }, onRefresh() {} })
    const nodes = []
    function walk(node) {
      if (Array.isArray(node)) return node.forEach(walk)
      if (!node?.props) return
      nodes.push(node)
      walk(node.props.children)
    }
    walk(result)
    return { inputs: nodes.filter(node => node.type === 'input').map(node => node.props),
      selectAll: nodes.find(node => node.props.children === '选择全部可补集')?.props,
      button: nodes.find(node => node.type === 'button' && String(node.props.children).includes('一键补集'))?.props, links: nodes.filter(node => node.type === 'a').map(node => node.props.to), text: JSON.stringify(result) }
  }
  return { render, calls, finish: value => finish(value) }
}

test('selection submits exactly the chosen episodes once, retains per-episode reasons and original task links', async () => {
  const sub = { rule_id: 65, binding_status: 'BOUND', inventory: { status: 'VERIFIED', episodes: [1] }, aired_episodes: [1, 2, 3] }
  const view = mount(sub)
  assert.equal(view.render().button.disabled, true)
  view.render().selectAll.onClick()
  const button = view.render().button
  assert.equal(view.calls.length, 0)
  const first = button.onClick()
  button.onClick()
  assert.equal(view.calls.length, 1)
  assert.deepEqual(JSON.parse(JSON.stringify(view.calls)), [[65, '01010101-0101-4101-8101-010101010101', false, [2, 3]]])
  view.finish({ complete: true, message: '完成', results: [
    { episode: 2, status: 'SUBMITTED', group: '实际组', task_id: 'task/1', reason: '等待入库' },
    { episode: 3, status: 'NOT_FOUND', reason: '暂无合适版本' },
  ] })
  await first
  assert.deepEqual(view.render().links, ['/tasks/anime/task%2F1'])
  assert.match(view.render().text, /实际组/)
  assert.match(view.render().text, /暂无合适版本/)
  assert.equal(mount({ ...sub, current_enabled: false }).render().button, undefined)
  assert.equal(mount({ ...sub, inventory: undefined }).render().button, undefined)
  assert.equal(mount({ ...sub, aired_episodes: [1] }).render().button, undefined)
})

test('blocked session storage does not prevent a submission', async () => {
  const view = mount({ rule_id: 65, binding_status: 'BOUND', inventory: { status: 'VERIFIED', episodes: [] }, aired_episodes: [1] }, true)
  view.render().selectAll.onClick()
  const submit = view.render().button.onClick()
  assert.equal(view.calls.length, 1)
  view.finish({ complete: true, message: '已核查', results: [] })
  await submit
  assert.match(view.render().text, /已核查/)
})

test('exception toggle removes failed episode and keeps the chosen gap', async () => {
  const view = mount({ rule_id: 65, binding_status: 'BOUND', inventory: { status: 'VERIFIED', episodes: [] },
    aired_episodes: [1, 2, 3], history: [{ episode: 2, status: 'FAILED', current_attempt: true }] })
  view.render().inputs[3].onChange({ target: { checked: true } })
  view.render().inputs[0].onChange({ target: { checked: true } })
  view.render().inputs[1].onChange({ target: { checked: true } })
  assert.match(view.render().button.children, /2 集/)
  view.render().inputs[3].onChange({ target: { checked: false } })
  assert.match(view.render().button.children, /1 集/)
  const sent = view.render().button.onClick()
  assert.deepEqual(Array.from(view.calls[0][3]), [1])
  view.finish({ complete: true, message: '已核查', results: [] })
  await sent
})
