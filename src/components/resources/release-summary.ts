import type { EpisodeMatches, ProwlarrRelease } from '@/types/resources'

export const pad = (n: number) => String(n).padStart(2, '0')

export function releaseSummary(release: ProwlarrRelease, series: boolean, matches: EpisodeMatches = {}) {
  const evidence = release.evidence
  const inventory = evidence?.inventory
  const expected = inventory?.expected ?? 0
  const files = inventory?.files ?? []
  const episodes = Array.from({ length: expected }, (_, i) => i + 1)
  const used = new Set<number>()
  for (const file of files) {
    const episode = file.kind === 'VIDEO' ? file.episode : file.key && matches[file.key]
    if (episode && episode <= expected) used.add(episode)
  }
  const missing = episodes.filter(n => !used.has(n))
  const unresolved = files.filter(file => file.key && !matches[file.key])
  const editable = series && !!expected && evidence?.status === 'NEEDS_PROCESSING'
  const complete = !series || (expected > 0 && !missing.length && !unresolved.length)
  const ready = !!files.length && complete && (editable || evidence?.status === 'RECOMMENDABLE')
  const partial = series && !!expected && !!files.length && (used.size + unresolved.length) / expected < 0.9
  const pending = new Set(missing.length === unresolved.length ? missing : [])
  const size = evidence?.total_bytes ?? release.size
  let label = evidence?.reason || '未取得文件清单'
  if (!inventory && evidence?.status !== 'UNSUITABLE') label = '未取得文件清单'
  if (editable) label = '待核对 ' + unresolved.length + ' 个'
  if (partial && label.startsWith('缺') && used.size) {
    const numbers = episodes.filter(n => used.has(n))
    if (numbers[numbers.length - 1] - numbers[0] + 1 === numbers.length)
      label = '第 ' + pad(numbers[0]) + (numbers.length > 1 ? '–' + pad(numbers[numbers.length - 1]) : '') + ' 集'
  }
  if (ready) label = series ? '已齐集' : '正片已核验'
  return { release, expected, episodes, used, missing, pending, unresolved, files, ready, editable, partial, label, size, matches }
}

export function releaseTags(release: ProwlarrRelease) {
  const rules: [RegExp, string][] = [
    [/web[ ._-]?dl/i, 'WEB-DL'], [/web[ ._-]?rip/i, 'WEBRip'], [/blu[ ._-]?ray|bdrip|bdremux/i, 'Blu-ray'],
    [/remux/i, 'REMUX'], [/hdtv/i, 'HDTV'], [/hevc|[hx][ .-]?265/i, 'H.265'], [/avc|[hx][ .-]?264/i, 'H.264'],
    [/\bAV1\b/i, 'AV1'], [/国语|國語|普通话|mandarin/i, '国语'], [/粤语|粵語|cantonese/i, '粤语'],
    [/日语|日語|\b(?:jpn|japanese)\b/i, '日语'], [/英语|英語|\b(?:english|eng)\b/i, '英语'],
    [/双音轨|雙音軌|dual.audio/i, '双音轨'], [/中文字幕|中字|简繁|简体|繁体|简中|繁中|\b(?:chs|cht|zh-cn)\b/i, '中文字幕'],
    [/英文字幕|英字/i, '英文字幕'],
  ]
  const tags = rules.filter(([pattern]) => pattern.test(release.title)).map(([, tag]) => tag)
  if (!tags.some(tag => tag.endsWith('语') || tag.endsWith('音轨'))) {
    const audio = release.title.match(/(?:DDP?|EAC3|AC3|AAC|FLAC|TrueHD|DTS)(?:\d\.\d)?/i)
    if (audio) tags.push(audio[0].toUpperCase())
  }
  if (release.evidence?.preview) tags.push('尝鲜版')
  return tags
}

export function titleParts(title: string, aliases: string[]) {
  const prefix = title.match(/^(?:【[^】]*(?:发布|www\.|\.com|\.net)[^】]*】|\[[^\]]*(?:发布|www\.|\.com|\.net)[^\]]*\])+/i)?.[0] ?? ''
  const names = [...new Set(aliases)].sort((a,b) => b.length - a.length)
    .map(alias => alias.trim().split(/[ ._-]+/).filter(Boolean).map(part => part.replace(/[.*+?^$()|[\]{}\\]/g, '\\$&')).join('[ ._-]+')).filter(Boolean)
  const raw = title.slice(prefix.length)
  const parts = names.length ? raw.split(new RegExp('(?<![a-z0-9])(' + names.join('|') + ')(?![a-z0-9])', 'iu')) : [raw]
  return { prefix, parts }
}

export function rankReleases(rows: ReturnType<typeof releaseSummary>[], sort: string) {
  return [...rows].sort((a, b) => {
    if (sort === 'episodes' && b.used.size !== a.used.size) return b.used.size - a.used.size
    if (a.size == null || b.size == null) return Number(a.size == null) - Number(b.size == null)
    return sort === 'asc' ? a.size - b.size : b.size - a.size
  })
}
