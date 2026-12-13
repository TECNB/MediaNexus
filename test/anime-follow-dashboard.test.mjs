import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const require = createRequire(import.meta.url)
function renderModule(file, mocks) {
  const path = new URL('../src/pages/anime-follow/' + file, import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(path, 'utf8'), {
    fileName: path.pathname,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
  })
  const exports = {}
  runInNewContext(outputText, { exports, AbortController, setTimeout: () => 1, clearTimeout() {}, require: id => id === './episode-steps' ? { EpisodeSteps: 'steps' } : mocks[id] ?? require(id) })
  return exports
}

const item = { rule_id: 7, season: 1, title: '测试番剧', current_enabled: true, status: 'TRACKING',
  history: [{ episode: 1, task_id: 'original', status: 'INTERRUPTED', error_message: '已中断' }],
  inventory: { status: 'VERIFIED', episodes: [1] }, expected_episodes: [1, 2], missing_episodes: [2], air_weekday: 7 }
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  return tree?.props ? [tree, ...nodes(tree.props.children)] : []
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join('')
  return tree?.props ? text(tree.props.children) : typeof tree === 'string' || typeof tree === 'number' ? String(tree) : ''
}

function mount(file, name, props, mocks = {}) {
  const slots = []
  let cursor, tree
  const effects = []
  const components = renderModule(file, {
    react: {
      useState(initial) {
        const slot = cursor++
        if (!(slot in slots)) slots[slot] = typeof initial === 'function' ? initial() : initial
        return [slots[slot], next => { slots[slot] = typeof next === 'function' ? next(slots[slot]) : next }]
      },
      useRef: current => slots[cursor++] ??= { current },
      useEffect(action, deps) {
        const slot = cursor++
        const previous = slots[slot]
        if (!previous || deps.some((value, i) => value !== previous.deps[i])) {
          slots[slot] = { deps }
          effects.push(() => { previous?.cleanup?.(); slots[slot].cleanup = action() })
        }
      },
    },
    'react-router-dom': { Link: 'a', useSearchParams: () => [new URLSearchParams(), () => {}] },
    '@/components/ui/button': { Button: 'button' },
    '@/lib/utils': { cn: (...args) => args.join(' ') },
    './follow-state': renderModule('follow-state.ts', {}), ...mocks,
  })
  return () => {
    cursor = 0
    tree = components[name](props)
    effects.splice(0).forEach(effect => effect())
    return { tree, all: nodes(tree), click: label => nodes(tree).find(n => n.props.onClick && text(n) === label).props.onClick() }
  }
}

test('details switch between stock, the original attempt and the selected subscription', () => {
  const render = mount('follow-components.tsx', 'FollowDetails', { subscription: { ...item, sources: [{ rule_id: 7, site: 'rss.example' }] }, onClose() {}, onRss() {} })
  assert.match(text(render().tree), /媒体库已有/)
  render().click('追更记录')
  assert.equal(render().all.find(n => n.props.event)?.props.event.task_id, 'original')
  render().click('订阅信息')
  assert.match(text(render().tree), /规则 #7/)
  assert.match(text(render().tree), /rss.example/)
})

test('dashboard retries a failure and discards a late overview from the cancelled request', async () => {
  const pending = []
  const render = mount('index.tsx', 'AnimeFollowPage', {}, {
    '@/components/layout/page-container': { PageContainer: 'main' },
    '@/lib/api/anime-follow': { getAnimeFollowOverview: signal => new Promise((resolve, reject) => pending.push({ signal, resolve, reject })) },
    '@/lib/java-api': { isJavaRequestCanceledError: () => false, getJavaErrorMessage: cause => cause.message },
    './follow-components': { FollowPoster: 'img', FollowDetails: 'dialog', FollowTaskLink: 'a' },
    './rss-selection-modal': { RssSelectionModal: 'rss-dialog' },
    './backfill-panel': { BackfillPanel: 'backfill' },
    './subscription-actions': { SubscriptionActions: 'actions' },
  })
  const initial = render()
  pending[0].reject(new Error('读取失败'))
  await new Promise(setImmediate)
  assert.match(text(render().tree), /读取失败/)
  render().click('重试')
  render()
  const refresh = nodes(initial.all.find(n => n.props.actions).props.actions).find(n => n.props.onClick)
  refresh.props.onClick()
  render()
  assert.equal(pending[1].signal.aborted, true)
  pending[2].resolve({ generated_at: '2026-12-13T08:00:00+08:00', subscriptions: [item] })
  await new Promise(setImmediate)
  pending[1].resolve({ generated_at: '2026-12-13T08:00:00+08:00', subscriptions: [] })
  await new Promise(setImmediate)
  assert.equal(render().all.find(n => n.props.item)?.props.item.rule_id, 7)
})

test('metrics clear conflicting selections and rule links open the matching source', async () => {
  const params = new URLSearchParams('rule=19')
  const render = mount('index.tsx', 'AnimeFollowPage', {}, {
    '@/components/layout/page-container': { PageContainer: 'main' },
    '@/lib/api/anime-follow': { getAnimeFollowOverview: async () => ({
      generated_at: '2026-12-13T08:00:00+08:00', subscriptions: [
        { ...item, sources: [{ rule_id: 7 }, { rule_id: 19 }] },
        { ...item, rule_id: 21, air_weekday: 1, missing_episodes: [] },
      ],
    }) },
    'react-router-dom': { Link: 'a', useSearchParams: () => [params, fn => fn(params)] },
    '@/lib/java-api': {}, './follow-components': { FollowPoster: 'img', FollowDetails: 'dialog', FollowTaskLink: 'a' },
    './rss-selection-modal': { RssSelectionModal: 'rss-dialog' },
    './backfill-panel': { BackfillPanel: 'backfill' },
    './subscription-actions': { SubscriptionActions: 'actions' },
  })
  render()
  await new Promise(setImmediate)
  render()
  const dialog = render().all.find(n => n.type === 'dialog')
  assert.equal(dialog.props.initialTab, 'subscription')
  assert.equal(dialog.props.selectedRule, 19)
  assert.equal(dialog.props.backfill.props.subscription.rule_id, 7)
  const actions = dialog.props.subscriptionActions({ rule_id: 19, current_enabled: false })
  actions.props.onRss()
  const rss = render().all.find(n => n.type === 'rss-dialog')
  assert.equal(rss.props.subscription.rule_id, 19)
  rss.props.onClose()
  actions.props.onLocate(7)
  assert.equal(render().all.find(n => n.type === 'dialog').props.selectedRule, 7)
  actions.props.onChanged('暂停已确认')
  render()
  await new Promise(setImmediate)
  assert.match(text(render().tree), /暂停已确认/)
  assert.equal(render().all.some(n => n.type === 'dialog'), false)
  render().all.find(n => n.type === 'input').props.onChange({ target: { value: '无结果' } })
  assert.equal(render().all.filter(n => n.props.item).length, 0)
  render().click('返回全部追更')
  assert.equal(render().all.filter(n => n.props.item).length, 2)
  render().click('今日更新1部计划')
  assert.equal(render().all.find(n => n.props.item).props.item.rule_id, 7)
  render().click('缺集待补1部')
  assert.equal(render().all.filter(n => n.props.item).length, 1)
})

test('each stacked dialog points to its own title and description', () => {
  let id = 0
  const modal = renderModule('follow-components.tsx', {
    react: { useId: () => String(++id), useRef: () => ({}), useEffect() {} },
    'react-router-dom': {}, '@/components/ui/button': { Button: 'button' }, '@/lib/utils': {}, './follow-state': {},
  }).FollowModal
  const dialogs = ['详情', '换源'].map(title => modal({ title }))
  for (const attribute of ['aria-labelledby', 'aria-describedby']) {
    assert.notEqual(dialogs[0].props[attribute], dialogs[1].props[attribute])
    for (const dialog of dialogs) assert.ok(nodes(dialog).some(node => node.props.id === dialog.props[attribute]))
  }
})
