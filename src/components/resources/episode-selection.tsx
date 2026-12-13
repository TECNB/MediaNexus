import type { SeasonStock } from './season-stock'
import { useState } from 'react'
import type { EpisodeMatches, ReleasePart } from '@/types/resources'
import { formatSizeBytes } from '@/lib/release-size'
import { combineEpisodes, pad, type releaseSummary } from './release-summary'

type Summary = ReturnType<typeof releaseSummary>

export function Versions({ row, update }: { row: Summary; update: (matches: EpisodeMatches) => void }) {
  const { duplicates, matches } = row
  function select(key?: string, extension?: string) {
    const next = { ...matches }
    for (const [episode, files] of duplicates) {
      const candidates = files.filter(file => extension ? file.path.toLowerCase().endsWith('.' + extension) : file.key === key)
      if (candidates.length !== 1) continue
      for (const file of files) delete next[file.key!]
      next[candidates[0].key!] = episode
    }
    update(next)
  }
  return <>
    <div className="line bundle"><strong>每集保留一个版本</strong>
      <select aria-label="批量选择版本" value="" onChange={e => select(undefined, e.target.value)}>
        <option disabled value="">逐集选择</option>
        <option value="mkv">全部选 MKV</option><option value="mp4">全部选 MP4</option>
      </select>
    </div>
    <div className="scroll">{duplicates.map(([episode, options]) =>
      <fieldset key={episode} className="match">
        <legend>第 {pad(episode)} 集</legend>
        {options.map(file => <label className="line file" key={file.path}>
          <input type="radio" name={'version-' + episode} checked={matches[file.key!] === episode}
            onChange={() => select(file.key!)} />
          <span>{file.path}</span><small>{formatSizeBytes(file.bytes)}</small>
        </label>)}
      </fieldset>)}</div>
  </>
}

function description(row: Summary) {
  const numbers = [...row.used].sort((a, b) => a - b)
  return [row.release.indexer, row.release.resolution_tags.join('/') || '清晰度未知',
    'E' + numbers.map(pad).join('、'), formatSizeBytes(row.size)].join(' · ')
}

export function Combination({ packs, stock, context, busy, disabled, error, close, submit }: {
  packs: Summary[]; stock?: SeasonStock; context: string; busy: boolean; disabled?: boolean; error?: string
  close: () => void; submit: (parts: ReleasePart[]) => void
}) {
  const [refs, setRefs] = useState<string[]>([])
  const [quality, setQuality] = useState('')
  const visible = packs.filter(row => !quality || row.release.resolution_tags.some(tag => tag === quality))
  const [choices, setChoices] = useState<Record<number, string>>({})
  const selected = packs.filter(row => refs.includes(row.release.download_ref))
  const protectedEpisodes = new Set(stock?.episodes.map(e => e.number))
  const eligible = selected.map(row => ({
    ...row, used: new Set([...row.used].filter(n => !protectedEpisodes.has(n))),
    selection: { ...row.selection, files: Object.fromEntries(Object.entries(row.selection.files).filter(([, n]) => !protectedEpisodes.has(n))) },
  }))
  const { sources, missing, duplicates, unresolved, parts } = combineEpisodes(eligible, choices)
  const count = parts.reduce((n, p) => n + Object.keys(p.selection.files).length, 0)
  const [plan, setPlan] = useState('')
  function fewest() {
    const rows = visible.map(row => ({ row, numbers: [...row.used].filter(n => !protectedEpisodes.has(n)) }))
      .sort((a, b) => b.numbers.length - a.numbers.length)
    const all = new Set(rows.flatMap(r => r.numbers))
    let best = rows.filter(r => r.numbers.length)
    let budget = 20000
    function cover(left: Set<number>, chosen: typeof rows) {
      if (--budget < 0 || chosen.length >= best.length) return
      if (!left.size) { best = chosen; return }
      const n = left.values().next().value
      if (n === undefined) return
      for (const option of rows) {
        if (budget < 0) return
        if (!option.numbers.includes(n)) continue
        const remain = new Set(left)
        option.numbers.forEach(x => remain.delete(x))
        cover(remain, [...chosen, option])
      }
    }
    cover(all, [])
    setRefs(best.map(r => r.row.release.download_ref))
    setChoices({})
    setPlan((budget < 0 ? '候选较多，当前可行方案' : '最少包方案') + ' · ' + best.length + ' 包')
  }
  const stale = selected.length !== refs.length
  return <>
    <div className="line"><h2>组合入库</h2><button disabled={busy} className="close" onClick={close}>关闭</button></div>
    <p className="sub">{context} · 已选 {count} / {packs[0]?.expected ?? 0} 集</p>
    <div className="bars" style={{ gridTemplateColumns: 'repeat(' + Math.min(80, sources.length || 1) + ',1fr)' }}>
      {sources.map(({ n, options }) => <i key={n} title={'第 ' + n + ' 集'}
        className={!options.length ? '' : options.length > 1 && !choices[n] ? 'maybe' : 'yes'} />)}
    </div>
    <fieldset disabled={busy}>
      <div className="line">
        <select aria-label="按清晰度筛选资源包" value={quality} onChange={e => { setQuality(e.target.value); setPlan('') }}>
          <option value="">全部清晰度</option>
          {[...new Set(packs.flatMap(p => p.release.resolution_tags))].map(tag => <option key={tag}>{tag}</option>)}
        </select>
        <button onClick={fewest}>最少包方案</button>
        <button onClick={() => { setRefs([]); setChoices({}); setPlan('') }}>清空</button>
        <small>{plan}</small>
      </div>
      {visible.map(row => {
        const { release } = row
        const ref = release.download_ref
        return <label className="line file" key={ref}>
          <input type="checkbox" checked={refs.includes(ref)} onChange={e => {
            setRefs(e.target.checked ? [...refs, ref] : refs.filter(id => id !== ref))
            setChoices({}); setPlan('')
          }} />
          <span>{release.title}<br />{description(row)}</span>
        </label>
      })}
      {duplicates.map(({ n, options }) => <fieldset className="match" key={n}>
        <legend>第 {pad(n)} 集重复，请保留一个来源</legend>
        {options.map(({ release, files, selection }) => <label className="line file" key={release.download_ref}>
          <input type="radio" name={'episode-' + n} checked={choices[n] === release.download_ref}
            onChange={() => setChoices({ ...choices, [n]: release.download_ref })} />
          <span>{release.title}<br />{description(packs.find(row => row.release === release)!)}</span>
          <small>{formatSizeBytes(files.find(file => file.key && selection.files[file.key] === n)?.bytes ?? null)}</small>
        </label>)}
      </fieldset>)}
    </fieldset>
    {quality && selected.some(row => !visible.includes(row)) && <p className="sub">筛选外另有 {selected.filter(row => !visible.includes(row)).length} 个已选包，仍计入下方清单。</p>}
    <p className="sub">将提交 {parts.length} 包 · 仅提交包计入额度，下载整包后按选集整理</p>
    {selected.map(row => {
      const part = parts.find(p => p.release.download_ref === row.release.download_ref)
      return <p key={row.release.download_ref} className="sub">{row.release.title} · {[...row.used].map(n => {
        const state = stock?.episodes.find(e => e.number === n)
        return 'E' + pad(n) + ' ' + (stock?.blocked ? '拦截' : state ? '跳过 · ' + state.state
          : part && Object.values(part.selection.files).includes(n) ? '下载' : choices[n] ? '跳过' : '待选来源')
      }).join('，')}</p>
    })}
    {!!missing.length && <p className="sub">本次不入库第 {missing.map(pad).join('、')} 集。</p>}
    {stale && <p role="alert">所选资源已更新，请关闭后重新组合。</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="act end"><button disabled={busy} onClick={close}>取消</button>
      <button className="btn" disabled={busy || disabled || stale || unresolved || !parts.length}
        onClick={() => submit(parts)}>{busy ? '正在提交…' : '入库 ' + count + ' 集'}</button></div>
  </>
}
