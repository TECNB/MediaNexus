import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { Check, Folder, TriangleAlert } from 'lucide-react'
import { formatReleaseSize, formatSizeBytes } from '@/lib/release-size'
import type { EpisodeMatches, ProwlarrRelease, ReleaseFile } from '@/types/resources'
import { pad, rankReleases, releaseSummary, releaseTags, titleParts } from './release-summary'
import './release-picker.css'

type Props = {
  items: ProwlarrRelease[]
  title: string
  original: string | null
  aliases: string[]
  season: number | null
  disabled?: boolean
  busy: boolean
  error?: { ref: string; message: string } | null
  replacement?: boolean
  onSubmit: (release: ProwlarrRelease, matches: EpisodeMatches) => void
}
type Summary = ReturnType<typeof releaseSummary>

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

function Title({ release, titles }: { release: ProwlarrRelease; titles: string[] }) {
  const { prefix, parts } = titleParts(release.title, titles)
  return <h2 className="original">{prefix && <span className="sub">{prefix}</span>}
    {parts.map((part, i) => i % 2 ? <mark key={i}>{part}</mark> :
      <Fragment key={i}>{part.split('.').map((word, j) => <Fragment key={j}>{j > 0 && <>.<wbr /></>}{word}</Fragment>)}</Fragment>)}
  </h2>
}

function FileList({ row, change }: { row: Summary; change: (key: string, n?: number) => void }) {
  const [choices, setChoices] = useState<EpisodeMatches>({})
  const problems = row.files.filter(file => file.kind === 'UNKNOWN' && !(file.key && row.matches[file.key]))
  const matched = row.files.filter(file => file.kind !== 'DISCARD' && (file.kind !== 'UNKNOWN' || (file.key && row.matches[file.key])))
  const excluded = row.files.filter(file => file.kind === 'DISCARD')
  function fileLine(file: ReleaseFile) {
    const assigned = file.key && row.matches[file.key]
    const n = assigned || file.episode
    return <div className="line file" key={file.path}>
      <span>{file.path}</span><small>{formatSizeBytes(file.bytes)}</small>
      {n ? <b>第 {pad(n)} 集</b> : <small>{file.reason}</small>}
      {assigned && <button className="editLink" onClick={() => change(file.key!)}>撤销</button>}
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
          <select aria-label={'为 ' + file.path + ' 指定集号'} value={valid ? choice : ''}
            onChange={e => setChoices({ ...choices, [key]: Number(e.target.value) })}>
            <option value="">选择集号</option>
            {row.episodes.map(n => <option key={n} value={n} disabled={row.used.has(n)}>
              第 {pad(n)} 集{row.used.has(n) && '（已匹配）'}
            </option>)}
          </select>
          <button className="btn" disabled={!valid} onClick={() => change(key, choice)}>确认匹配</button>
        </div>
      </div></div>
    })}
    {!problems.length && row.missing.length > 0 && <p className="sub">缺第 {row.missing.map(pad).join('、')} 集</p>}
    {matched.length > 0 && (row.expected ? <details className="more">
      <summary>{problems.length ? '其余 ' : ''}{matched.length} 个已匹配文件</summary>
      <div className="scroll">{matched.map(fileLine)}</div>
    </details> : <div className="scroll">{matched.map(fileLine)}</div>)}
    {!!excluded.length && <details><summary>{excluded.length} 个已排除附件</summary>{excluded.map(fileLine)}</details>}
  </>
}

function price(row: Summary) {
  return row.release.evidence?.total_bytes != null ? formatSizeBytes(row.size) : formatReleaseSize(row.release)
}

export function ReleasePicker({ items, title, original, aliases, season, busy, disabled, replacement, onSubmit, error }: Props) {
  const [filter, setFilter] = useState(0)
  const [sort, setSort] = useState('desc')
  const [matches, setMatches] = useState<Record<string, EpisodeMatches>>({})
  const [dialog, setDialog] = useState<{ ref: string; mode: 'files' | 'confirm' } | null>(null)
  const series = season != null
  const rows = items.map(item => releaseSummary(item, series, matches[item.download_ref]))
  const groups = [rows.filter(row => !row.partial), rows.filter(row => row.ready), rows.filter(row => row.partial)]
  const visible = rankReleases(series ? groups[filter] : rows, sort)
  const active = rows.find(row => row.release.download_ref === dialog?.ref)
  const context = title + (series ? ' · 第 ' + season + ' 季' : '')
  const close = () => setDialog(null)
  function change(key: string, episode?: number) {
    if (!active || !dialog) return
    const next = { ...active.matches }
    if (episode == null) delete next[key]
    else if (active.missing.includes(episode)) next[key] = episode
    else return
    setMatches({ ...matches, [dialog.ref]: next })
    setFilter(0)
    if (episode && active.unresolved.length === 1) close()
  }

  return <div className="release-picker">
    <div className="line filters">
      <div className="row">{series && ['整季候选', '可入库', '分集'].map((text, i) =>
        <button key={text} className={filter === i ? 'on' : ''} aria-pressed={filter === i}
          onClick={() => setFilter(i)}>{text} {groups[i].length}</button>)}</div>
      <select aria-label="排序" value={sort} onChange={e => setSort(e.target.value)}>
        <option value="desc">容量从大到小</option>
        {series && <option value="episodes">集数优先</option>}
        <option value="asc">容量从小到大</option>
      </select>
    </div>
    {visible.map(row => {
      const { release, used, expected, pending, ready, label } = row
      const ref = release.download_ref
      const titles = release.evidence?.inventory?.titles ?? [title, original || '', ...aliases]
      const openFiles = () => setDialog({ ref, mode: 'files' })
      return <article key={ref} className="compact">
        <Title release={release} titles={titles} />
        <div className="info"><div className="tags">
          {release.resolution_tags.map(q => <span className="quality" key={q}>{q}</span>)}
          {releaseTags(release).map(tag => <span className="tag" key={tag}>{tag}</span>)}
        </div><b className="num">{price(row)}</b></div>
        {series && !!expected && <div className="bars" style={{ gridTemplateColumns: "repeat(" + Math.min(80, expected) + ", minmax(0,1fr))" }} aria-label={used.size + ' 集已匹配，' + row.unresolved.length + ' 个视频待确认'}>
          {row.episodes.map(n => <i key={n} className={used.has(n) ? 'yes' : pending.has(n) ? 'maybe' : ''}
            title={'第 ' + n + ' 集 · ' + (used.has(n) ? '已匹配' : pending.has(n) ? '待确认' : '未匹配')} />)}
        </div>}
        <div className="foot line"><div className="row">
          {series && <b className="coverage">{used.size} / {expected || '?'} 集</b>}
          <span className={'status ' + (ready ? '' : label.startsWith('第 ') ? 'partial' : 'warn')}>
            {ready ? <Check /> : !label.startsWith('第 ') && <TriangleAlert />}{label}
          </span>
        </div><div className="row">
          {!!row.files.length && <button className="link" onClick={openFiles}><Folder /> {row.files.length} 个文件</button>}
          {ready ? <button className="btn" disabled={busy || disabled} onClick={() => setDialog({ ref, mode: 'confirm' })}>
            {replacement ? '下载新版' : series ? '整季入库' : '电影入库'}
          </button> : row.editable && <button className="btn secondary" onClick={openFiles}>匹配集号</button>}
        </div></div>
      </article>
    })}
    {!visible.length && <article>暂无符合条件的资源。{filter !== 0 && <button className="link" onClick={() => setFilter(0)}>查看整季候选</button>}</article>}
    {active && dialog?.mode === 'files' && <Modal label="文件清单" close={close} files>
      <div className="line"><h2>{active.editable && !active.ready ? '匹配集号' : '文件清单'}</h2>
        <button className="close" onClick={close}>关闭</button></div>
      <div className="sub">{context} · {active.release.indexer} · {price(active)}</div>
      <FileList row={active} change={change} />
    </Modal>}
    {active && dialog?.mode === 'confirm' && <Modal label="确认入库" close={close} locked={busy}>
      <h2>{replacement ? '确认下载新版' : '确认入库'}</h2>
      <p>{context}{series && ' · 全 ' + active.expected + ' 集'}<br />{active.release.title}<br />{price(active)}</p>
      {!active.ready && <div role="alert">{active.label}</div>}
      {error?.ref === dialog.ref && <div className="error" role="alert">{error.message}</div>}
      <div className="line"><button disabled={busy} onClick={close}>取消</button>
        <button className="btn" disabled={!active.ready || busy || disabled}
          onClick={() => onSubmit(active.release, active.matches)}>{busy ? '正在提交…' : replacement ? '确认下载' : '确认入库'}</button></div>
    </Modal>}
  </div>
}
