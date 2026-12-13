import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'

const filename = new URL('../src/pages/anime-follow/follow-state.ts', import.meta.url)
const output = ts.transpileModule(readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText
const state = {}
runInNewContext(output, { exports: state, Date, Number, String, encodeURIComponent })
const generatedAt = '2026-12-06T15:20:00+08:00'
const subscription = overrides => ({
  rule_id: 123, title: '测试番剧', season: 1, cover: null, group: null,
  resolution: null, subtitle: null, status: 'STALE', current_enabled: true,
  binding_status: 'BOUND', originally_enabled: null, total_episodes: 12,
  delivered_count: 2, delivered_episode: 4, received_episode: 5,
  last_received_at: '2026-11-29T15:20:00+08:00', last_air_date: '2026-11-29',
  last_aired_at: null, air_weekday: 7, delay_minutes: null,
  suspected_stale: true, diagnostic: null, history: [], ...overrides,
})

test('stale threshold is inclusive at seven days and respects offset timestamps', () => {
  assert.equal(state.isSuspectedStale(subscription(), generatedAt), true)
  assert.equal(state.isSuspectedStale(subscription({ last_received_at: '2026-11-29T15:20:00.001+08:00' }), generatedAt), false)
  assert.equal(state.isSuspectedStale(subscription({ last_received_at: '2026-11-29T07:20:00Z' }), generatedAt), true)
  assert.equal(state.isSuspectedStale(subscription({ suspected_stale: false }), generatedAt), false)
})

test('first receipt missing, paused, complete, disabled, invalid times are excluded', () => {
  for (const overrides of [
    { last_received_at: null }, { status: 'WAITING_FIRST' }, { status: 'PAUSED' },
    { status: 'COMPLETE' }, { current_enabled: false }, { last_received_at: 'invalid' },
  ]) assert.equal(state.isSuspectedStale(subscription(overrides), generatedAt), false)
})

test('all weekdays includes unknown; paused and missing-data states stay discoverable', () => {
  const unknown = subscription({ air_weekday: null, status: 'PAUSED', current_enabled: false, delivered_count: null })
  assert.equal(state.matchesWeekday(unknown, 'ALL'), true)
  assert.equal(state.matchesWeekday(unknown, 'UNKNOWN'), true)
  assert.equal(state.matchesWeekday(unknown, 7), false)
  assert.equal(state.matchesFollowFilter(unknown, 'ALL', generatedAt), true)
  assert.equal(state.matchesFollowFilter(unknown, 'PAUSED', generatedAt), true)
  assert.equal(state.matchesFollowFilter(unknown, 'TRACKING', generatedAt), false)
  assert.equal(state.matchesFollowFilter(unknown, 'MISSING', generatedAt), true)
})

test('date-only air data never becomes midnight or a fabricated delay', () => {
  assert.equal(state.formatAirTime(null, '2026-12-06'), '2026-12-06 · 仅日期')
  assert.equal(state.formatAirTime(null, null), '缺播出时刻')
  assert.equal(state.formatDelay(null), '缺播出时刻')
  assert.equal(state.formatFollowTime(null), '暂无记录')
  assert.equal(state.formatDelay(0), '0 分钟')
})

test('current task status drives activity, distinct from successful episode counts', () => {
  const item = subscription({ history: [
    { task_id: 'new/task', episode: 5, status: 'DOWNLOADING', first_received_at: '2026-12-06T10:00:00+08:00' },
    { task_id: 'old', episode: 4, status: 'SUCCEEDED', first_received_at: '2026-11-29T10:00:00+08:00' },
  ] })
  assert.equal(state.matchesFollowFilter(item, 'ACTIVE', generatedAt), true)
  assert.equal(state.matchesFollowFilter(subscription({ history: [{ status: 'SUCCEEDED' }] }), 'ACTIVE', generatedAt), false)
  assert.equal(state.needsAttention('FAILED'), true)
  assert.equal(state.needsAttention('PARTIAL_SUCCESS'), true)
  assert.equal(state.followEvents([item])[0].event.task_id, 'new/task')
  assert.equal(state.taskPath(item.history[0]), '/tasks/anime/new%2Ftask')
  assert.equal(state.taskPath({ task_id: null }), null)
  assert.equal(state.FOLLOW_TASKS_PATH, '/tasks?product_type=ANIME&source_type=AUTOBANGUMI')
  assert.equal(item.delivered_count, 2)
  assert.equal(item.delivered_episode, 4)
})

test('card counts only verified library episodes and keeps migration and catalog separate', () => {
  const legacy = subscription({ delivered_count: 1, delivered_episode: 10, total_episodes: 24 })
  assert.equal(state.inventoryLabel(legacy), '库存待核实')
  assert.equal(state.inventoryLabel({ ...legacy, inventory: { status: 'UNAVAILABLE', episodes: [10] } }), '库存待核实')
  assert.equal(state.inventoryLabel({ ...legacy, inventory: { status: 'VERIFIED', episodes: [] } }), '已收录 0 集')
  assert.equal(state.inventoryLabel({ ...legacy, total_basis: 'CATALOG', inventory: { status: 'VERIFIED', episodes: [1,2,3,4,5,6,7,8,9,11] } }), '已收录 10 / 24 集（目录暂列） · 最高 E11')
  assert.equal(state.inventoryLabel({ ...legacy, total_basis: 'MIGRATION', inventory: { status: 'VERIFIED', episodes: [10] } }), '已收录 1 集 · 最高 E10')
  assert.equal(state.isSuspectedStale(subscription({ last_received_at: generatedAt, last_progress_at: '2026-11-29T15:20:00+08:00' }), generatedAt), true)
})
