import assert from 'node:assert/strict'
import test from 'node:test'
import { buildSync } from 'esbuild'
import { createRequire } from 'node:module'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { autoFiles, batchState, confirmedFiles, deliveryProgress, motionScenes, playbackStart, retainEvidence } from '../src/components/task-center/organization-motion.ts'

const bundle = buildSync({
  entryPoints: ['src/components/task-center/organization-motion-view.tsx'], bundle: true, write: false,
  loader: { '.css': 'empty' }, platform: 'node', format: 'cjs', packages: 'external',
})
const component = { exports: {} }
new Function('module', 'require', bundle.outputFiles[0].text)(component, createRequire(import.meta.url))
const { OrganizationMotion, DeliveryMeters } = component.exports

function fixture(phase = 'COMPLETE') {
  const steps = ['REVIEW', 'MOUNT', 'STRM', 'EMBY', 'COMPLETE']
  const step = steps.indexOf(phase)
  const milestones = Object.fromEntries(Array.from({ length: [4, 5, 7, 8, 9][step] }, (_, i) => ['T' + i, 1000 + i]))
  const files = Array.from({ length: 12 }, (_, i) => ({
    kind: 'VIDEO', episode: i + 1, ordinal: i, source_path: 'raw/' + i, target_name: i + '.mkv',
    mount: step > 1 ? 'VERIFIED' : 'PENDING', strm: step > 2 ? 'VERIFIED' : 'PENDING', emby: step > 3 ? 'VERIFIED' : 'PENDING',
  }))
  return { phase, milestones, files, observations: {}, batches: [] }
}
const render = execution => [DeliveryMeters, OrganizationMotion].map(view =>
  renderToStaticMarkup(createElement(view, { execution }))).join('')
const counts = e => deliveryProgress(e).map(item => item.count)

test('正常交付，三项独立确认，T8 即时报完成', () => {
  const e = fixture()
  assert.deepEqual(counts(e), [12, 12, 12])
  assert.match(render(e), /入库已确认/)
  assert.equal(playbackStart(motionScenes(e), undefined, true), 0)
  assert.equal(motionScenes(e)[playbackStart(motionScenes(e))].operation, 'complete')
})

test('清理前出现新增文件，未执行写入，也未进入交付', () => {
  const e = fixture('REVIEW')
  e.batches = [{ key: 'cleanup', operation: 'cleanup', blocked: true, sources: ['stage'], targets: [] }]
  e.message = '计划外的文件或目录 extra.mkv'
  const html = render(e)
  assert.match(html, /extra.mkv/)
  assert.match(html, /未执行/)
  assert.doesNotMatch(html, /class="meters"/)
})

test('E04 挂载大小不符，后续默认 PENDING 不代表已开始', () => {
  const e = fixture('MOUNT')
  e.files.forEach(f => { f.mount = 'VERIFIED' })
  Object.assign(e.files[3], { mount: 'FAILED', mount_issue: '挂载文件大小与发布清单不符' })
  assert.deepEqual(counts(e), [11, 0, 0])
  assert.deepEqual(deliveryProgress(e).map(item => item.status), ['核验失败', '未开始', '未开始'])
  assert.match(render(e), /E04.*大小与发布清单不符/)
})

test('已提交无输出，只显示等待，不推进指针或通知', () => {
  const e = fixture('STRM')
  e.delivery_error = 'DELIVERY_OUTPUT_PENDING'
  assert.deepEqual(counts(e), [12, 0, 0])
  assert.match(render(e), /STRM 已提交 · 等待输出/)
  assert.equal(deliveryProgress(e)[2].started, false)
})

test('E07 两个入口冲突，保留其余 11 项核验', () => {
  const e = fixture('STRM')
  e.files.forEach(f => { f.strm = 'VERIFIED' })
  Object.assign(e.files[6], { strm: 'FAILED', pointer_name: 'seven.strm · alt.strm' })
  e.delivery_error = 'DELIVERY_OUTPUT_AMBIGUOUS'
  assert.deepEqual(counts(e), [12, 11, 0])
  assert.match(render(e), /E07.*seven.strm · alt.strm.*多个播放入口/)
})

test('E09 等待收录，不把通知受理视为完成', () => {
  const e = fixture('EMBY')
  e.observations = { notified: 2000, emby: 3000 }
  e.delivery_error = 'DELIVERY_EMBY_PENDING'
  e.files.forEach(f => { if (f.episode !== 9) f.emby = 'VERIFIED' })
  assert.deepEqual(counts(e), [12, 12, 11])
  assert.match(render(e), /E09.*仍有正片未收录/)
})

test('按批次和目录核验，登记与回执都不计数', () => {
  const e = fixture('REVIEW')
  const rename = { key: 'rename', operation: 'rename', sources: ['raw/0','raw/1'], targets: ['0.mkv','1.mkv'] }
  const move = { key: 'move', operation: 'publish', sources: ['stage/Season'], targets: ['target/Season'] }
  e.batches = [rename, move]
  assert.match(batchState(rename), /登记/)
  rename.returned = 2000
  assert.match(batchState(rename), /待核验/)
  assert.deepEqual(confirmedFiles(e), { renamed: 0, moved: 0 })
  rename.confirmed = 2200
  move.confirmed = 3000
  assert.deepEqual(confirmedFiles(e), { renamed: 2, moved: 12 })
  move.operation = 'supplement'
  move.targets = ['target/2.mkv']
  assert.equal(confirmedFiles(e).moved, 1)
})

test('手动选择阻止抢焦点，快速完成仍能回看，轮询不复用旧权限', () => {
  assert.equal(autoFiles('ORGANIZE', 'DOWNLOAD', false), true)
  assert.equal(autoFiles('ORGANIZE', 'ORGANIZE', true), false)
  assert.equal(autoFiles('FINISH', 'DOWNLOAD', false), true)
  assert.equal(autoFiles('FINISH', 'DOWNLOAD', true), false)
  const before = fixture()
  before.actions = ['RECHECK']
  const next = fixture()
  next.files[0].mount = null
  next.actions = []
  const merged = retainEvidence(before, next)
  assert.equal(merged.files[0].mount, 'VERIFIED')
  assert.deepEqual(merged.actions, [])
  next.files[0].source_path = 'other'
  assert.equal(retainEvidence(before, next).files[0].mount, null)
  assert.equal(deliveryProgress({ ...next, files: [] })[0].status, '未知')
})

test('普通入库跳过挂载，不显示挂载进度或虚构核验记录', () => {
  const e = fixture()
  delete e.milestones.T5
  for (const file of e.files) file.mount = 'SKIPPED'
  assert.deepEqual(deliveryProgress(e).map(item => item.key), ['strm', 'emby'])
  assert.deepEqual(counts(e), [12, 12])
  assert.equal(motionScenes(e).some(scene => scene.operation === 'mount'), false)
  assert.equal(motionScenes(e).at(-1).operation, 'complete')
  assert.doesNotMatch(render(e), /挂载/)
})

test('移入前实时核查覆盖上一批标题，过期观察不会保留到下一次轮询', () => {
  const e = { ...fixture('REVIEW'), phase: 'ORGANIZING', milestones: { T2: 1, T3: 2 },
    batches: [{ operation: 'vacate', key: 'vacate', registered: 1, confirmed: 2, sources: ['/old'], targets: ['/parked'] }],
    verification: { operation: 'publish', label: '移入前核对源与目标', location: '目标目录及上级路径',
      matched: 13, total: 13, forced: 18, rounds: 4, started: Date.now() - 23000, timeout_ms: 120000, error: '目录读取异常 · INTERNAL' } }
  const html = render(e)
  for (const text of ['移入前核对源与目标', '已强刷 18 次', '第 4 轮核验', '本轮已核对 13/13 个文件', '轮询上限 120 秒', '目录读取异常 · INTERNAL', '最近记录']) assert.ok(html.includes(text), text)
  assert.doesNotMatch(html, /暂移空目录 · 清单已确认/)
  const next = retainEvidence(e, { ...e, verification: null })
  assert.doesNotMatch(render(next), /已强刷/)
  assert.doesNotMatch(render({ ...e, phase: 'REVIEW' }), /已强刷/)
})

test('下载交接未形成文件清单时展示强刷进度，单次读取不显示虚构上限', () => {
  const html = render({ ...fixture('REVIEW'), files: [], phase: 'ORGANIZING', milestones: { T2: 1 },
    verification: { operation: 'handoff', label: '核对下载清单', location: '暂存目录', started: Date.now(),
      rounds: 1, forced: 2, timeout_ms: null, error: null } })
  assert.match(html, /已强刷 2 次/)
  assert.doesNotMatch(html, /轮询上限|最近异常/)
})
