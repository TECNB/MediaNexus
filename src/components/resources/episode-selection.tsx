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

export function Combination({ packs, context, busy, disabled, error, close, submit }: {
  packs: Summary[]; context: string; busy: boolean; disabled?: boolean; error?: string
  close: () => void; submit: (parts: ReleasePart[]) => void
}) {
  const [refs, setRefs] = useState(() => packs.map(row => row.release.download_ref))
  const [choices, setChoices] = useState<Record<number, string>>({})
  const selected = packs.filter(row => refs.includes(row.release.download_ref))
  const { sources, missing, duplicates, unresolved, parts } = combineEpisodes(selected, choices)
  const stale = selected.length !== refs.length
  return <>
    <div className="line"><h2>组合入库</h2><button disabled={busy} className="close" onClick={close}>关闭</button></div>
    <p className="sub">{context} · 已覆盖 {sources.length - missing.length} / {packs[0]?.expected ?? 0} 集</p>
    <div className="bars" style={{ gridTemplateColumns: 'repeat(' + Math.min(80, sources.length || 1) + ',1fr)' }}>
      {sources.map(({ n, options }) => <i key={n} title={'第 ' + n + ' 集'}
        className={!options.length ? '' : options.length > 1 && !choices[n] ? 'maybe' : 'yes'} />)}
    </div>
    <fieldset disabled={busy}>
      {packs.map(({ release, used }) => {
        const ref = release.download_ref
        return <label className="line file" key={ref}>
          <input type="checkbox" checked={refs.includes(ref)} onChange={e => {
            setRefs(e.target.checked ? [...refs, ref] : refs.filter(id => id !== ref))
            setChoices({})
          }} />
          <span>{release.title}</span><small>第 {[...used].sort((a,b) => a-b).map(pad).join('、')} 集</small>
        </label>
      })}
      {duplicates.map(({ n, options }) => <fieldset className="match" key={n}>
        <legend>第 {pad(n)} 集重复，请保留一个来源</legend>
        {options.map(({ release, files, selection }) => <label className="line file" key={release.download_ref}>
          <input type="radio" name={'episode-' + n} checked={choices[n] === release.download_ref}
            onChange={() => setChoices({ ...choices, [n]: release.download_ref })} />
          <span>{release.title} · {release.indexer}</span>
          <small>{formatSizeBytes(files.find(file => file.key && selection.files[file.key] === n)?.bytes ?? null)}</small>
        </label>)}
      </fieldset>)}
    </fieldset>
    {!!missing.length && <p className="sub">缺第 {missing.map(pad).join('、')} 集，可后续补齐。</p>}
    {stale && <p role="alert">所选资源已更新，请关闭后重新组合。</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="act end"><button disabled={busy} onClick={close}>取消</button>
      <button className="btn" disabled={busy || disabled || stale || unresolved || !parts.length}
        onClick={() => submit(parts)}>{busy ? '正在提交…' : '入库 ' + (sources.length - missing.length) + ' 集'}</button></div>
  </>
}
