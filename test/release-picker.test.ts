import assert from 'node:assert/strict'
import test from 'node:test'
import { combineEpisodes, rankReleases, releaseSummary, titleParts, releaseTags } from '../src/components/resources/release-summary.ts'
import type { ProwlarrRelease } from '../src/types/resources.ts'

function season(count: number, pending = false) {
  const videos = Array.from({ length: count }, (_, i) => ({ kind: 'VIDEO', episode: i + 1 }))
  return {
    title: '【剧集网发布】异人之下.I.Am.Nobody.S01.WEB-DL.H265.国语.中文字幕',
    evidence: {
      status: pending ? 'NEEDS_PROCESSING' : 'UNSUITABLE',
      reason: '缺第 10 集',
      inventory: { expected: 10, files: pending ? [...videos, { kind: 'UNKNOWN', key: 'a' }] : videos },
    },
  } as ProwlarrRelease
}

test('90% is a candidate only, unverified and incomplete files stay blocked', () => {
  assert.equal(releaseSummary(season(9), true).partial, false)
  assert.equal(releaseSummary(season(9), true).ready, false)
  assert.equal(releaseSummary(season(8), true).partial, true)
  assert.equal(releaseSummary({ evidence: { status: 'RECOMMENDABLE' } } as ProwlarrRelease, true).ready, false)
})

test('only the missing number fills the pending segment and undo restores it', () => {
  const item = season(9, true)
  assert.deepEqual([...releaseSummary(item, true).pending], [10])
  assert.equal(releaseSummary(item, true, { a: 9 }).ready, false)
  assert.equal(releaseSummary(item, true, { a: 10 }).ready, true)
  assert.equal(releaseSummary(item, true, {}).ready, false)
})

test('only literal target name spans are marked and the release title is preserved', () => {
  const item = season(9)
  const { prefix, parts } = titleParts(item.title, ['异人之下', 'I Am Nobody', 'The Outcast'])
  assert.equal(prefix + parts.join(''), item.title)
  assert.deepEqual(parts.filter((_, i) => i % 2), ['异人之下', 'I.Am.Nobody'])
  assert.deepEqual(titleParts('Outcast.2023', ['Cast']).parts, ['Outcast.2023'])
  assert.deepEqual(releaseTags(item), ['WEB-DL', 'H.265', '国语', '中文字幕'])
})

test('sort by capacity in both directions or by matched episodes, unknown sizes last', () => {
  const rows = [releaseSummary(season(10), true), releaseSummary(season(9), true), releaseSummary(season(8), true)]
  rows[0].size = 20
  rows[1].size = 30
  rows[2].size = null
  assert.deepEqual(rankReleases(rows, 'desc').map(r => r.size), [30, 20, null])
  assert.deepEqual(rankReleases(rows, 'asc').map(r => r.size), [20, 30, null])
  assert.deepEqual(rankReleases(rows, 'episodes').map(r => r.used.size), [10, 9, 8])
})

function pack(ref: string, numbers: number[]) {
  const files = numbers.map((episode, i) => ({ kind: 'VIDEO', episode, key: ref + i }))
  return { download_ref: ref, evidence: { status: 'NEEDS_PROCESSING', reason: '缺集', inventory: { expected: 12, files } } } as ProwlarrRelease
}

test('组合需指定重复集唯一来源，移除末包仍能提交九集', () => {
  const rows = [pack('A', [1,2,3,4,5,6]), pack('B', [7,8,9]), pack('C', [9,10,11,12])].map(item => releaseSummary(item, true))
  assert.ok(rows.every(row => row.ready && row.partial))
  assert.ok(combineEpisodes(rows, {}).unresolved)
  const full = combineEpisodes(rows, { 9: 'C' })
  assert.deepEqual(full.missing, [])
  assert.deepEqual(full.parts.map(part => Object.values(part.selection.files)), [[1,2,3,4,5,6], [7,8], [9,10,11,12]])
  const partial = combineEpisodes(rows.slice(0, 2), { 9: 'C' })
  assert.deepEqual(partial.missing, [10,11,12])
  assert.deepEqual(partial.parts[1].selection.files, { B0: 7, B1: 8, B2: 9 })
})

test('多版本仅提交选中的文件，季度冲突须由管理员明确确认', () => {
  const item = pack('A', [1,1,2])
  assert.equal(releaseSummary(item, true).ready, false)
  const row = releaseSummary(item, true, { A1: 1 })
  assert.equal(row.ready, true)
  assert.deepEqual(row.selection.files, { A1: 1, A2: 2 })
  item.evidence!.inventory!.identity_conflict = true
  assert.equal(releaseSummary(item, true, { A1: 1 }, true).ready, false)
  assert.equal(releaseSummary(item, true, { A1: 1 }, false, true).ready, false)
  assert.ok(releaseSummary(item, true, { A1: 1 }, true, true).selection.override_identity)
})

test('整季资源可只选前六集，重试范围保持原包集号', () => {
  const item = pack('A', Array.from({ length: 12 }, (_, i) => i + 1))
  const chosen = releaseSummary(item, true, {}, false, false, null, [7,8,9,10,11,12])
  assert.equal(chosen.ready, true)
  assert.deepEqual(Object.values(chosen.selection.files), [1,2,3,4,5,6])
  assert.deepEqual(chosen.missing, [7,8,9,10,11,12])
  assert.deepEqual(Object.values(releaseSummary(item, true, {}, false, false, '7、8').selection.files), [7,8])
})

test('整季冲突显示确认前置条件，明确确认后管理员可提交', () => {
  const item = pack('A', Array.from({ length: 12 }, (_, i) => i + 1))
  item.evidence!.inventory!.identity_conflict = true
  const preview = releaseSummary(item, true, {}, false, true)
  assert.match(preview.selectionHint, /勾选/)
  const confirmed = releaseSummary(item, true, {}, true, true)
  assert.equal(confirmed.selectionHint, '')
  assert.equal(confirmed.ready, true)
  assert.equal(confirmed.selection.override_identity, true)
  assert.equal(releaseSummary(item, true, {}, true, false).ready, false)
})
