import assert from 'node:assert/strict'
import test from 'node:test'
import { rankReleases, releaseSummary, titleParts, releaseTags } from '../src/components/resources/release-summary.ts'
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
