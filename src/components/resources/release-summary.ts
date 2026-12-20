import type { OpenListQualityTag, ReleaseComparison, EpisodeMatches, ProwlarrRelease, ReleaseFile } from '@/types/resources'

export const pad = (n: number) => String(n).padStart(2, '0')

export function releaseSummary(release: ProwlarrRelease, series: boolean, matches: EpisodeMatches = {}, confirmed = false, admin = false, retryEpisodes?: string | null, omitted: number[] = []) {
  const evidence = release.evidence
  const inventory = evidence?.inventory
  const expected = inventory?.expected ?? 0
  const files = inventory?.files ?? []
  const episodes = Array.from({ length: expected }, (_, i) => i + 1)
  const used = new Set<number>()
  const versions = new Map<number, ReleaseFile[]>()
  for (const file of files) {
    if (file.kind === 'VIDEO' && file.episode) versions.set(file.episode, [...(versions.get(file.episode) ?? []), file])
  }
  const selectable = series && !!expected && files.some(file => file.key) && files.every(file => file.kind !== 'VIDEO' || !!file.key)
  const selected: EpisodeMatches = {}
  const duplicates = [...versions].filter(([, options]) => options.length > 1)
  const conflict = !!inventory?.identity_conflict
  const requiresConfirmation = !!inventory?.confirm_season || conflict
  const authorized = !conflict || admin
  for (const file of files) {
    if (file.episode && (versions.get(file.episode)?.length ?? 0) > 1 && !matches[file.key ?? '']) continue
    const episode = file.kind === 'VIDEO' ? file.episode : file.key && matches[file.key]
    if (episode && episode <= expected) {
      used.add(episode)
      if (file.key) selected[file.key] = episode
    }
  }
  if (selectable && !retryEpisodes) {
    for (const n of omitted) used.delete(n)
    for (const [key, n] of Object.entries(selected)) if (omitted.includes(n)) delete selected[key]
  }
  const missing = episodes.filter(n => !used.has(n))
  const unresolved = files.filter(file => file.kind === 'UNKNOWN' && file.key && !matches[file.key])
  const editable = series && !!expected && authorized && evidence?.status === 'NEEDS_PROCESSING'
  const scope = retryEpisodes?.split('、').map(Number)
  if (scope) {
    for (const [key, n] of Object.entries(selected)) if (!scope.includes(n)) delete selected[key]
  }
  const complete = !series || (expected > 0 && !missing.length && !unresolved.length)
  const ready = (!scope || scope.every(n => used.has(n))) && !!files.length && (editable || evidence?.status === 'RECOMMENDABLE')
    && (selectable ? used.size > 0 && duplicates.every(([n]) => used.has(n))
      && (!requiresConfirmation || confirmed) : complete)
  const capacity = versions.size + files.filter(file => file.kind === 'UNKNOWN' && file.key).length
  const partial = series && !!expected && !!files.length && capacity < expected * (selectable ? 1 : 0.9)
  const pending = new Set(missing.length === unresolved.length ? missing : [])
  const size = evidence?.total_bytes ?? release.size
  let label = evidence?.reason || '未取得文件清单'
  if (!inventory && evidence?.status !== 'UNSUITABLE') label = '未取得文件清单'
  if (editable && unresolved.length) label = '待核对 ' + unresolved.length + ' 个'
  if (ready) label = !series ? '正片已核验' : missing.length ? '缺第 ' + missing.map(pad).join('、') + ' 集' : '已齐集'
  if (partial && label.startsWith('缺') && used.size) {
    const numbers = episodes.filter(n => used.has(n))
    if (numbers[numbers.length - 1] - numbers[0] + 1 === numbers.length)
      label = '第 ' + pad(numbers[0]) + (numbers.length > 1 ? '–' + pad(numbers[numbers.length - 1]) : '') + ' 集'
  }
  if (selectable && !used.size && omitted.length) label = '请至少选择一集'
  if (editable && requiresConfirmation && !confirmed) label = evidence!.reason
  if (scope && !ready && !editable && evidence?.status === 'RECOMMENDABLE') label = '未覆盖原任务集号'
  const selection = { files: selected, confirm_season: confirmed, override_identity: confirmed && conflict && admin }
  const selectionHint = ready ? '' : !authorized ? '作品或季度冲突，需管理员核对'
    : !editable && evidence?.status === 'UNSUITABLE' ? '文件清单未通过核验，不能通过管理员确认跳过'
    : requiresConfirmation && !confirmed ? '请先勾选上方的作品与季度确认框'
    : duplicates.some(([n]) => !used.has(n)) ? '请为重复集选择版本'
    : !used.size ? '请至少选择一集' : '请检查未匹配的文件或集号'
  return { selectionHint, selection, selectable, omitted, versions, duplicates, requiresConfirmation, conflict, authorized, release, expected, episodes, used, missing, pending, unresolved, files, ready, editable, partial, label, size, matches }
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

export function combineEpisodes(rows: ReturnType<typeof releaseSummary>[], choices: Record<number, string>) {
  const sources = (rows[0]?.episodes ?? []).map(n => ({
    n, options: rows.filter(row => row.used.has(n)),
  }))
  const missing = sources.filter(source => !source.options.length).map(source => source.n)
  const duplicates = sources.filter(source => source.options.length > 1)
  const unresolved = duplicates.some(({ n, options }) => !options.some(row => row.release.download_ref === choices[n]))
  const parts = rows.flatMap(({ release, selection }) => {
    const files = Object.fromEntries(Object.entries(selection.files).filter(([, n]) =>
      sources[n - 1]?.options.length === 1 || choices[n] === release.download_ref))
    return Object.keys(files).length ? [{ release, selection: { ...selection, files } }] : []
  })
  return { sources, missing, duplicates, unresolved, parts }
}

export function comparisonSummary(comparison: ReleaseComparison, available: number, error: string | null) {
  if (error) return error
  const total = comparison.checked + comparison.pending
  if (comparison.status === 'BLOCKED' || comparison.status === 'PAUSED') {
    return available > 0
      ? `已有 ${available} 个可入库 · ${comparison.message || '部分来源暂不可用'}`
      : comparison.message
  }
  if (comparison.status === 'COMPLETE') return total ? `核验完成 · 可入库 ${available} 条` : '未找到相关资源'
  if (!total) return '正在搜索资源…'
  return `已处理 ${comparison.checked} / ${total} 条 · 可入库 ${available} 条`
}

export function releaseSubtitleHint(release: ProwlarrRelease): string {
  const title = release.title
  if (/简繁.*内封|簡繁.*內封|繁简.*内封|繁簡.*內封/i.test(title)) return '简繁内封'
  if (/简繁.*内嵌|簡繁.*內嵌|繁简.*内嵌|繁簡.*內嵌/i.test(title)) return '简繁内嵌'
  if (/简[体中]?.*内封|簡[體中]?.*內封/i.test(title)) return '简体内封'
  if (/简[体中]?.*内嵌|簡[體中]?.*內嵌/i.test(title)) return '简体内嵌'
  if (/繁[体中]?.*内封|繁[體中]?.*內封/i.test(title)) return '繁体内封'
  if (/繁[体中]?.*内嵌|繁[體中]?.*內嵌/i.test(title)) return '繁体内嵌'
  if (/简繁|簡繁|繁简|繁簡/i.test(title)) return '简繁字幕'
  if (/简体|簡體|简中|簡中|\b(?:chs|sc|zh-cn)\b/i.test(title)) return '简体字幕'
  if (/繁体|繁體|繁中|\b(?:cht|tc|zh-tw)\b/i.test(title)) return '繁体字幕'
  if (/中文字幕|中字|双语|雙語/i.test(title)) return '中文字幕'
  if (/英文字幕|英字/i.test(title)) return '英文字幕'
  return '字幕未标注'
}

export function qualityFallbackNote(
  release: ProwlarrRelease,
  preferredQuality?: OpenListQualityTag | null,
): { isFallback: boolean; label: string } {
  const tags = release.resolution_tags
  if (!preferredQuality) {
    return { isFallback: false, label: tags.length ? tags.join(' / ') : '分辨率未知' }
  }
  if (tags.includes(preferredQuality)) {
    return { isFallback: false, label: tags.join(' / ') }
  }
  if (tags.length > 0) {
    return { isFallback: true, label: `暂无 ${preferredQuality}，推荐 ${tags.join(' / ')}` }
  }
  return { isFallback: true, label: `暂无 ${preferredQuality}，分辨率未标注` }
}
