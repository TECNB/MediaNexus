import { StockPanel, useSeasonStock } from './season-stock'
import { useAuth } from '@/lib/use-auth'
import { Combination, Versions } from './episode-selection'
import { SelectControl } from '@/components/ui/form-control'
import { Fragment, useLayoutEffect, useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowLeftRight, Check, Folder, Plus, Star, LoaderCircle } from 'lucide-react'
import { formatReleaseSize, formatSizeBytes } from '@/lib/release-size'
import type {
  MediaLibraryPresenceData,
  EpisodeMatches,
  OpenListQualityTag,
  ReleasePart,
  ProwlarrRelease,
  ReleaseFile,
  ReleaseComparison,
  ProwlarrReleaseSearchData,
} from '@/types/resources'
import {
  pad,
  qualityFallbackNote,
  rankReleases,
  releaseSubtitleHint,
  releaseSummary,
  releaseTags,
  titleParts,
} from './release-summary'
import { ReleaseComparisonProgress } from './release-comparison-progress'
import './release-picker.css'

type Props = {
  tmdb?: number | null
  anime?: boolean
  items: ProwlarrRelease[]
  comparison?: ReleaseComparison | null
  folded?: boolean
  onSummary?: (message: string) => void
  onUpdate?: (data: ProwlarrReleaseSearchData) => void
  title: string
  original: string | null
  aliases: string[]
  season: number | null
  preferredQuality?: OpenListQualityTag | null
  disabled?: boolean
  busy: boolean
  error?: { ref: string; message: string } | null
  versions?: MediaLibraryPresenceData['versions']
  replacementVersion?: string | null
  retryEpisodes?: string | null
  retry?: boolean
  onSubmit: (release: ProwlarrRelease, matches: EpisodeMatches, parts?: ReleasePart[], replacementVersion?: string) => void
}
type Summary = ReturnType<typeof releaseSummary>

type ConfirmSnapshot = {
  release: ProwlarrRelease
  matches: EpisodeMatches
  parts?: ReleasePart[]
  version?: string
  versionMode: 'add' | 'replace' | null
  replacedVersionLabel: string | null
  sizeText: string
  expected: number
  usedCount: number
  missingEpisodes: number[]
  subtitleHint: string
  initialRecommendedRef: string | null
}

function Modal({ children, close, locked, label, files }: {
  children: ReactNode; close: () => void; locked?: boolean; label: string; files?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} aria-label={label} className={files ? 'filesBox' : ''}
    onCancel={event => { event.preventDefault(); if (!locked) close() }}>
    {children}
  </dialog>
}

function Title({ release, titles, best }: { best: boolean; release: ProwlarrRelease; titles: string[] }) {
  const { prefix, parts } = titleParts(release.title, titles)
  return <h2 className="original">{best && <span className="best-label"><Star />当前推荐</span>}{prefix && <span className="sub">{prefix}</span>}
    {parts.map((part, i) => i % 2 ? <mark key={i}>{part}</mark> :
      <Fragment key={i}>{part.split('.').map((word, j) => <Fragment key={j}>{j > 0 && <>.<wbr /></>}{word}</Fragment>)}</Fragment>)}
  </h2>
}

function FileList({ row, change, toggle }: {
  row: Summary; change: (key: string, n?: number) => void; toggle?: (episode: number) => void
}) {
  const [choices, setChoices] = useState<EpisodeMatches>({})
  const problems = row.files.filter(file => file.kind === 'UNKNOWN' && !(file.key && row.matches[file.key]))
  const matched = row.files.filter(file => !(row.editable && row.selectable && file.kind === 'VIDEO' && row.duplicates.some(([n]) => n === file.episode)) && file.kind !== 'DISCARD' && file.kind !== 'RETAIN' && (file.kind !== 'UNKNOWN' || (file.key && row.matches[file.key])))
  const retained = row.files.filter(file => file.kind === 'RETAIN')
  const excluded = row.files.filter(file => file.kind === 'DISCARD')
  function fileLine(file: ReleaseFile) {
    const assigned = file.kind === 'UNKNOWN' && file.key && row.matches[file.key]
    const n = assigned || file.episode
    return <div className="line file" key={file.path}>
      {toggle && file.kind === 'VIDEO' && !!n && <input type="checkbox" aria-label={'入库第 ' + n + ' 集'}
        checked={!row.omitted.includes(n)} onChange={() => toggle(n)} />}
      <span>{file.path}</span><small>{formatSizeBytes(file.bytes)}</small>
      {n ? <b>第 {pad(n)} 集</b> : <small>{file.reason}</small>}
      {assigned && <button type="button" className="editLink" onClick={() => change(file.key!)}>撤销</button>}
    </div>
  }
  return <>
    {problems.map(file => {
      const key = file.key
      if (!row.editable || !key) return fileLine(file)
      const choice = choices[key]
      const valid = row.missing.includes(choice)
      return <div className="match" key={key}><div className="line">
        <div><div className="fileName"><strong>{file.path}</strong><small>{formatSizeBytes(file.bytes)}</small></div>
          <small>未识别集号 · {row.missing.length === 1 && '仅'}第 {row.missing.map(pad).join('、')} 集未匹配</small>
        </div>
        <div className="act">
          <SelectControl
            aria-label={'为 ' + file.path + ' 指定集号'}
            value={valid ? String(choice) : ''}
            onChange={e => setChoices({ ...choices, [key]: Number(e.target.value) })}
            wrapperClassName="w-auto min-w-[120px]"
            className="h-8 rounded-lg px-2.5 pr-7 text-xs"
          >
            <option value="">选择集号</option>
            {row.episodes.map(n => <option key={n} value={String(n)} disabled={row.used.has(n) || row.versions.has(n)}>
              第 {pad(n)} 集{row.used.has(n) ? '（已匹配）' : ''}
            </option>)}
          </SelectControl>
          <button type="button" className="btn" disabled={!valid} onClick={() => change(key, choice)}>确认匹配</button>
        </div>
      </div></div>
    })}
    {!problems.length && row.missing.length > 0 && <p className="sub">缺第 {row.missing.map(pad).join('、')} 集</p>}
    {matched.length > 0 && (row.expected ? <details className="more">
      <summary>{problems.length ? '其余 ' : ''}{matched.length} 个已匹配文件{toggle && ' · 可选择集数'}</summary>
      <div className="scroll">{matched.map(fileLine)}</div>
    </details> : <div className="scroll">{matched.map(fileLine)}</div>)}
    {!!retained.length && <details><summary>{retained.length} 个文件不参与交付，处理方式见明细</summary>{retained.map(fileLine)}</details>}
    {!!excluded.length && <details><summary>{excluded.length} 个已排除附件</summary>{excluded.map(fileLine)}</details>}
  </>
}

function price(row: Summary) {
  return row.release.evidence?.total_bytes != null ? formatSizeBytes(row.size) : formatReleaseSize(row.release)
}

export function ReleasePicker({
  tmdb,
  anime,
  items,
  comparison,
  onUpdate,
  onSummary,
  folded,
  title,
  original,
  aliases,
  season,
  preferredQuality,
  busy,
  disabled,
  versions = [],
  replacementVersion,
  onSubmit,
  error,
  retry,
  retryEpisodes,
}: Props) {
  const { user } = useAuth()
  const [versionMode, setVersionMode] = useState<'' | 'add' | 'replace'>('')
  const [replaceTargetId, setReplaceTargetId] = useState('')
  const revision = user?.role === 'ADMIN' && versions.length ? replacementVersion : null

  useEffect(() => {
    setVersionMode('')
    setReplaceTargetId('')
  }, [revision])

  const selected = versionMode === 'replace' ? versions.find(v => v.id === replaceTargetId) : undefined
  const intent = revision
    ? versionMode === 'add'
      ? `add:${revision}`
      : selected
        ? `replace:${revision}:${selected.id}`
        : undefined
    : undefined

  const target = tmdb && season && !retry ? { tmdb, season, title, original, category: anime ? 'ANIME' as const : 'TV' as const } : undefined
  const query = useSeasonStock(target)
  const blocked = !!target && (!query.stock || !!query.stock.blocked || query.busy)
  const [omitted, setOmitted] = useState<Record<string, number[]>>({})
  const [confirmed, setConfirmed] = useState<Record<string, boolean>>({})
  const [combining, setCombining] = useState(false)
  const [submitting, setSubmitting] = useState('')
  const [filter, setFilter] = useState(0)
  const [sort, setSort] = useState('desc')
  const [matches, setMatches] = useState<Record<string, EpisodeMatches>>({})
  const [dialog, setDialog] = useState<{ ref: string; mode: 'files' | 'reason' } | null>(null)
  const [confirmSnapshot, setConfirmSnapshot] = useState<ConfirmSnapshot | null>(null)
  const series = season != null
  const rows = items.map(item => releaseSummary(item, series, matches[item.download_ref],
    confirmed[item.download_ref], user?.role === 'ADMIN', retryEpisodes, omitted[item.download_ref]))
  const packs = rows.filter(row => row.partial && row.ready && row.selectable)

  function versionForRow(row: Summary) {
    return !retry && !(series && row.missing.length) && !row.selection.override_identity
      ? intent : undefined
  }

  function submitLabelFor(row: Summary, version?: string) {
    if (busy && submitting === row.release.download_ref) return '正在提交…'
    if (series && row.missing.length) return '分集入库'
    if (version) return selected ? '替换指定版本' : '新增版本'
    return series ? '整季入库' : '电影入库'
  }

  function openLockedConfirm(row: Summary) {
    const version = versionForRow(row)
    if (busy || disabled || blocked || !row.ready || (revision && !row.missing.length && !version)) return
    setConfirmSnapshot({
      release: row.release,
      matches: { ...row.matches },
      parts: row.selectable ? [{ release: row.release, selection: { ...row.selection, files: { ...row.selection.files } } }] : undefined,
      version,
      versionMode: version ? (selected ? 'replace' : 'add') : null,
      replacedVersionLabel: version && selected ? selected.label : null,
      sizeText: price(row),
      expected: row.expected,
      usedCount: row.used.size,
      missingEpisodes: [...row.missing],
      subtitleHint: releaseSubtitleHint(row.release),
      initialRecommendedRef: comparison?.recommended_ref ?? null,
    })
  }

  function submitLocked(snapshot: ConfirmSnapshot) {
    if (busy || disabled || blocked) return
    setSubmitting(snapshot.release.download_ref)
    onSubmit(snapshot.release, snapshot.matches, snapshot.parts, snapshot.version)
  }

  function submitDirect(row: Summary, parts?: ReleasePart[], version?: string) {
    if (busy || disabled || blocked || !row.ready || (revision && !row.missing.length && !version)) return
    setSubmitting(row.release.download_ref)
    onSubmit(row.release, row.matches, parts ?? (row.selectable ? [{ release: row.release, selection: row.selection }] : undefined), version)
  }

  const groups = [rows.filter(row => !row.partial), rows.filter(row => row.ready), rows.filter(row => row.partial)]
  const visible = folded ? [] : rankReleases(groups[filter], sort)
  const list = useRef<HTMLDivElement>(null)
  const anchor = useRef<{ ref: string; offset: number }>()
  const locating = useRef(false)
  const pendingRefs = new Set(comparison?.pending_refs)
  const best = comparison?.recommended_ref ?? null
  const bestRow = best ? rows.find(row => row.release.download_ref === best) : undefined
  const seasonSize = rows.find(row => row.expected)?.expected ?? 0

  function savePosition() {
    if (folded) return
    const box = list.current
    if (!box || !onUpdate) return
    const card = Array.from(box.querySelectorAll('article')).find(el => el.offsetTop + el.offsetHeight > box.scrollTop)
    anchor.current = card?.dataset.ref && box.scrollTop > 0 ? { ref: card.dataset.ref, offset: card.offsetTop - box.scrollTop } : undefined
  }
  function locate() {
    const card = list.current?.querySelector<HTMLElement>('.best')
    if (!card || !list.current) {
      locating.current = true
      setFilter(0)
      return
    }
    locating.current = false
    list.current.scrollTop = card.offsetTop
    card.animate?.([{ boxShadow: 'inset 0 0 0 2px #5287eb' }, { boxShadow: 'none' }], 1100)
    savePosition()
  }
  useLayoutEffect(() => {
    if (folded) return
    if (locating.current) { locate(); return }
    const box = list.current
    const saved = anchor.current
    if (!box || !saved) return
    const card = Array.from(box.querySelectorAll('article')).find(el => el.dataset.ref === saved.ref)
    if (card) box.scrollTop = card.offsetTop - saved.offset
  })
  function resetPosition() {
    anchor.current = undefined
    if (list.current) list.current.scrollTop = 0
  }
  const active = rows.find(row => row.release.download_ref === dialog?.ref)
  const context = title + (series ? ' · 第 ' + season + ' 季' : '')
  const close = () => setDialog(null)
  function change(key: string, episode?: number) {
    if (!active || !dialog) return
    const next = { ...active.matches }
    if (episode == null) delete next[key]
    else if (active.missing.includes(episode) && !active.versions.has(episode)) next[key] = episode
    else return
    setMatches({ ...matches, [dialog.ref]: next })
    if (filter === 1 && !episode) setFilter(0)
    if (episode && active.unresolved.length === 1 && !active.selectable) close()
  }

  const availableTabs: Array<{ index: number; label: string; count: number }> = [
    { index: 0, label: series ? '整季候选' : '全部资源', count: groups[0].length },
  ]
  if ((groups[1].length > 0 && groups[1].length < groups[0].length) || filter === 1) {
    availableTabs.push({ index: 1, label: '可入库', count: groups[1].length })
  }
  if (series && (groups[2].length > 0 || filter === 2)) {
    availableTabs.push({ index: 2, label: '分集', count: groups[2].length })
  }
  const showFiltersBar = availableTabs.length > 1 || visible.length > 1

  const bestVersion = bestRow ? versionForRow(bestRow) : undefined
  const bestFallback = bestRow ? qualityFallbackNote(bestRow.release, preferredQuality) : null
  const bestSubtitle = bestRow ? releaseSubtitleHint(bestRow.release) : ''
  const bestLoading = bestRow ? pendingRefs.has(bestRow.release.download_ref) : false
  const recChangedInConfirm = !!(
    confirmSnapshot
    && best
    && confirmSnapshot.initialRecommendedRef
    && best !== confirmSnapshot.initialRecommendedRef
  )

  return <div className="release-picker">
    {revision && <section className="versions" aria-label="管理版本">
      <h3>如何处理现有版本？</h3>
      <div className="intents">
        <button
          type="button"
          className="intent"
          disabled={busy}
          aria-pressed={versionMode === 'add'}
          onClick={() => { setVersionMode('add'); setReplaceTargetId('') }}
        >
          <span className="intent-icon" aria-hidden="true"><Plus /></span>
          <span><b>新增版本</b><small>保留现有版本</small></span>
          <i aria-hidden="true" />
        </button>
        <button
          type="button"
          className="intent"
          disabled={busy}
          aria-pressed={versionMode === 'replace'}
          onClick={() => setVersionMode('replace')}
        >
          <span className="intent-icon" aria-hidden="true"><ArrowLeftRight /></span>
          <span><b>替换版本</b><small>指定要换掉的版本</small></span>
          <i aria-hidden="true" />
        </button>
      </div>
      {versionMode === 'replace' && <div className="old-versions">
        <b>选择要替换的版本</b>
        {versions.map(v => (
          <button
            key={v.id}
            type="button"
            disabled={busy}
            aria-pressed={replaceTargetId === v.id}
            onClick={() => setReplaceTargetId(v.id)}
          >
            <i aria-hidden="true" />
            <span className="old-version-text">
              <span>{v.label}</span>
              {v.migrations.map(path => <small key={path}>旧名迁移 · {path}</small>)}
            </span>
          </button>
        ))}
      </div>}
      <p className="version-note">
        下载完成后计算码率。
        {selected
          ? `仅替换 ${selected.label}，其余保留。`
          : versionMode === 'add'
            ? '保留现有版本，同名时自动换源。'
            : '请先选择新增或指定要替换的旧版本。'}
      </p>
    </section>}

    {target && <StockPanel query={query} />}
    {onUpdate && <ReleaseComparisonProgress comparison={comparison} items={items} ready={groups[1].length} onSummary={onSummary}
      locate={rows.some(row => row.release.download_ref === best) ? locate : undefined} disabled={busy} onUpdate={onUpdate} />}
    {retryEpisodes && <p className="sub">重新选择覆盖第 {retryEpisodes} 集的资源，仅重试这些集号。</p>}

    {!folded && bestRow && <section className="rec-card" aria-label="推荐版本">
      <div className="rec-head">
        <span className="best-label"><Star />推荐</span>
        {bestFallback && (
          <span className={bestFallback.isFallback ? 'rec-fallback' : 'quality'}>{bestFallback.label}</span>
        )}
        <span className="tag">{price(bestRow)}</span>
        <span className={'status ' + (bestRow.ready ? '' : bestRow.editable ? 'warn' : 'neutral')}>
          {bestRow.ready ? <Check /> : bestLoading && <LoaderCircle className="animate-spin" />}
          {bestRow.label}
        </span>
      </div>
      <p className="rec-title">{bestRow.release.title}</p>
      <p className="rec-sub">
        {[
          bestSubtitle,
          bestRow.release.evidence?.reason && bestRow.release.evidence.reason !== bestRow.label
            ? bestRow.release.evidence.reason
            : null,
        ].filter(Boolean).join(' · ')}
      </p>
      <div className="rec-foot">
        <span className="sub">来源：{bestRow.release.indexer || '未知'}</span>
        <div className="row">
          {!!bestRow.files.length && (
            <button type="button" className="link" onClick={() => setDialog({ ref: bestRow.release.download_ref, mode: 'files' })}>
              <Folder /> 文件 ({bestRow.files.length})
            </button>
          )}
          {bestRow.ready ? (
            <button
              type="button"
              className="btn"
              disabled={busy || disabled || blocked || bestLoading || (!!revision && !bestRow.missing.length && !bestVersion)}
              onClick={() => openLockedConfirm(bestRow)}
            >
              采用并{submitLabelFor(bestRow, bestVersion)}
            </button>
          ) : bestRow.editable ? (
            <button
              type="button"
              className="btn secondary"
              onClick={() => setDialog({ ref: bestRow.release.download_ref, mode: 'files' })}
            >
              {bestRow.conflict ? '管理员处理' : bestRow.requiresConfirmation && !confirmed[bestRow.release.download_ref] ? '确认季度' : bestRow.duplicates.length ? '选择版本' : '匹配集号'}
            </button>
          ) : null}
        </div>
      </div>
    </section>}

    {showFiltersBar && <div className="line filters">
      <div className="row">
        {availableTabs.length > 1 && availableTabs.map(tab => (
          <button
            key={tab.index}
            type="button"
            className={filter === tab.index ? 'on' : ''}
            aria-pressed={filter === tab.index}
            onClick={() => { resetPosition(); setFilter(tab.index) }}
          >
            {tab.label} {tab.count}
          </button>
        ))}
      </div>
      {visible.length > 1 && (
        <SelectControl
          aria-label="排序"
          value={sort}
          onChange={e => { resetPosition(); setSort(e.target.value) }}
          wrapperClassName="w-auto min-w-[126px]"
          className="h-8 rounded-lg px-2.5 pr-7 text-xs"
        >
          <option value="desc">容量从大到小</option>
          {series && <option value="episodes">集数优先</option>}
          <option value="asc">容量从小到大</option>
        </SelectControl>
      )}
    </div>}

    {!retry && filter === 2 && packs.length > 1 && <div className="line bundle">
      <span className="sub">{packs.length} 个资源 · 覆盖 {new Set(packs.flatMap(row => [...row.used])).size} / {seasonSize} 集</span>
      <button type="button" className="btn" disabled={busy || blocked} onClick={() => setCombining(true)}>组合入库</button>
    </div>}
    {combining && <Modal files label="组合入库" close={() => setCombining(false)} locked={busy}>
      <Combination packs={packs} stock={query.stock} context={context} busy={busy} disabled={disabled || blocked} error={error?.message}
        close={() => setCombining(false)} submit={parts => submitDirect(packs.find(row => row.release === parts[0].release)!, parts)} />
    </Modal>}
    <div ref={list} onScroll={savePosition} className={onUpdate ? 'candidate-list' : undefined}>
    {visible.map(row => {
      const { release, used, expected, pending, ready, label } = row
      const version = versionForRow(row)
      const ref = release.download_ref
      const titles = release.evidence?.inventory?.titles ?? [title, original || '', ...aliases]
      const openFiles = () => setDialog({ ref, mode: 'files' })
      const loading = pendingRefs.has(ref)
      const failed = !loading && release.evidence?.status === 'UNVERIFIED'
      const status = loading ? '解析中' : series ? label : failed ? '暂无法核验' : ready || row.editable || label.startsWith('第 ') ? label
        : label.includes('年份') ? '年份不符' : /季.*冲突|季.*不符/.test(label) ? '季度不符' : '不符合要求'
      return <article key={ref} data-ref={ref} className={'compact' + (best === ref ? ' best' : '')}>
        <Title release={release} titles={titles} best={best === ref} />
        <div className="info"><div className="tags">
          {release.resolution_tags.length > 0
            ? release.resolution_tags.map(q => <span className="quality" key={q}>{q}</span>)
            : <span className="tag">分辨率未知</span>}
          {releaseTags(release).map(tag => <span className="tag" key={tag}>{tag}</span>)}
          {release.indexer && <span className="tag">{release.indexer}</span>}
        </div><b className="num">{price(row)}</b></div>
        {series && loading && !!seasonSize && <div aria-hidden="true" className="bars animate-pulse"
          style={{ gridTemplateColumns: 'repeat(' + Math.min(80, seasonSize) + ', minmax(0,1fr))' }}>
          {Array.from({ length: seasonSize }, (_, i) => <i key={i} />)}
        </div>}
        {series && !!expected && <div className="bars" style={{ gridTemplateColumns: 'repeat(' + Math.min(80, expected) + ', minmax(0,1fr))' }} aria-label={used.size + ' 集已匹配，' + row.unresolved.length + ' 个视频待确认'}>
          {row.episodes.map(n => <i key={n} className={used.has(n) ? 'yes' : pending.has(n) ? 'maybe' : ''}
            title={'第 ' + n + ' 集 · ' + (used.has(n) ? '已匹配' : pending.has(n) ? '待确认' : '未匹配')} />)}
        </div>}
        <div className="foot line"><div className="row">
          {series && !!row.files.length && <b className="coverage">{used.size} / {expected || '?'} 集</b>}
          <span title={label} className={'status ' + (ready ? '' : row.editable ? 'warn' : 'neutral')}>
            {ready ? <Check /> : loading && <LoaderCircle className="animate-spin" />}{status}
          </span>
        </div><div className="row">
          {!loading && !ready && !row.editable && !row.files.length &&
            <button type="button" className="link" onClick={() => setDialog({ ref, mode: 'reason' })}>查看原因</button>}
          {!!row.files.length && <button type="button" className="link" onClick={openFiles}><Folder /> {row.files.length} 个文件</button>}
          {ready ? <button type="button" className="btn" disabled={busy || disabled || blocked || loading || (!!revision && !row.missing.length && !version)} onClick={() => openLockedConfirm(row)}>
            {submitLabelFor(row, version)}
          </button> : row.editable && <button type="button" className="btn secondary" onClick={openFiles}>
            {row.conflict ? '管理员处理' : row.requiresConfirmation && !confirmed[ref] ? '确认季度' : row.duplicates.length ? '选择版本' : '匹配集号'}
          </button>}
        </div></div>
        {series && ready && !!row.missing.length && <p className="sub">本次缺第 {row.missing.map(pad).join('、')} 集，可后续补齐。</p>}
        {!confirmSnapshot && error?.ref === ref && <div className="error" role="alert">{error.message}</div>}
      </article>
    })}
    {!visible.length && <article>暂无符合条件的资源。{filter !== 0 && <button type="button" className="link" onClick={() => setFilter(0)}>查看{series ? '整季候选' : '全部资源'}</button>}</article>}
    {!!visible.length && <p className="list-end">已显示 {visible.length} 条资源</p>}
    </div>
    {active && dialog?.mode === 'reason' && <Modal label="核验说明" close={close}>
      <h2>核验说明</h2><p>{active.release.evidence?.reason || active.label}</p>
      <button type="button" className="btn" onClick={close}>知道了</button>
    </Modal>}
    {active && dialog?.mode === 'files' && <Modal label="文件清单" close={close} files>
      <div className="line"><h2>文件清单</h2>
        <button type="button" className="close" onClick={close}>关闭</button></div>
      <div className="sub">{context} · {active.release.indexer || '来源未知'} · {price(active)}</div>
      <p className="sub">{active.release.evidence?.reason}</p>
      {active.editable && active.requiresConfirmation && <label className="line bundle">
        <input type="checkbox" checked={!!confirmed[dialog.ref]} onChange={e => setConfirmed({ ...confirmed, [dialog.ref]: e.target.checked })} />
        <span>{active.conflict ? '管理员已核对冲突，明确指定目标为' : '确认资源属于'}《{title}》第 {season} 季</span>
      </label>}
      {series && active.selectionHint && <p className="sub" role="status">{active.selectionHint}</p>}
      {active.selectable && active.editable && !!active.duplicates.length &&
        <Versions row={active} update={next => setMatches({ ...matches, [dialog.ref]: next })} />}
      <FileList row={active} change={change} toggle={active.selectable && !retry && active.authorized &&
        (active.editable || active.release.evidence?.status === 'RECOMMENDABLE') ? episode => {
          const next = active.omitted.includes(episode) ? active.omitted.filter(n => n !== episode) : [...active.omitted, episode]
          setOmitted({ ...omitted, [dialog.ref]: next })
        } : undefined} />
      {active.selectable && (active.editable || active.release.evidence?.status === 'RECOMMENDABLE') && <div className="line bundle">
        <small>已选 {active.used.size} / {active.expected} 集</small>
        <button type="button" className="btn" disabled={!active.ready} onClick={close}>确认选择</button>
      </div>}
    </Modal>}
    {confirmSnapshot && <Modal label="确认入库" close={() => setConfirmSnapshot(null)} locked={busy}>
      <div className="line">
        <h2>确认入库</h2>
        <button type="button" className="close" disabled={busy} onClick={() => setConfirmSnapshot(null)}>取消</button>
      </div>
      {recChangedInConfirm && (
        <div className="confirm-notice" role="status">
          列表已更新推荐版本，当前仍锁定为您选中的资源。
        </div>
      )}
      <div className="confirm-box">
        <div className="confirm-row">
          <span>{series ? '剧集' : '影片'}</span>
          <strong>
            {context}
            {series && confirmSnapshot.expected ? ` · ${confirmSnapshot.usedCount}/${confirmSnapshot.expected} 集` : ''}
          </strong>
        </div>
        <div className="confirm-row">
          <span>资源</span>
          <strong>{confirmSnapshot.release.title}</strong>
        </div>
        <div className="confirm-row">
          <span>规格</span>
          <strong>
            {[
              confirmSnapshot.release.resolution_tags.length ? confirmSnapshot.release.resolution_tags.join(' / ') : '分辨率未知',
              confirmSnapshot.sizeText,
              confirmSnapshot.release.indexer || null,
            ].filter(Boolean).join(' · ')}
          </strong>
        </div>
        <div className="confirm-row">
          <span>字幕声明</span>
          <strong>{confirmSnapshot.subtitleHint}</strong>
        </div>
        {confirmSnapshot.versionMode === 'add' && (
          <div className="confirm-row">
            <span>版本方式</span>
            <strong>新增版本（保留现有版本）</strong>
          </div>
        )}
        {confirmSnapshot.versionMode === 'replace' && <>
          <div className="confirm-row">
            <span>版本方式</span>
            <strong>替换指定版本</strong>
          </div>
          <div className="confirm-row diff-old">
            <span>替换旧版</span>
            <strong>{confirmSnapshot.replacedVersionLabel || '指定版本'}</strong>
          </div>
          <div className="confirm-row diff-new">
            <span>换入新版</span>
            <strong>
              {(confirmSnapshot.release.resolution_tags.length ? confirmSnapshot.release.resolution_tags.join(' / ') : '分辨率未知')} · {confirmSnapshot.sizeText}
            </strong>
          </div>
        </>}
      </div>
      {confirmSnapshot.missingEpisodes.length > 0 && (
        <p className="sub">本次缺第 {confirmSnapshot.missingEpisodes.map(pad).join('、')} 集，可后续补齐。</p>
      )}
      {error?.ref === confirmSnapshot.release.download_ref && <div className="error" role="alert">{error.message}</div>}
      <div className="line confirm-actions">
        <button type="button" className="btn secondary" disabled={busy} onClick={() => setConfirmSnapshot(null)}>取消</button>
        <button
          type="button"
          className="btn"
          disabled={busy || disabled || blocked}
          onClick={() => submitLocked(confirmSnapshot)}
        >
          {busy ? '正在提交…' : confirmSnapshot.versionMode === 'replace' ? '确认替换' : confirmSnapshot.versionMode === 'add' ? '确认新增版本' : '确认入库'}
        </button>
      </div>
    </Modal>}
  </div>
}
