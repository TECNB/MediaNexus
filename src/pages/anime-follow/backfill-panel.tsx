import { StockPanel, useSeasonStock } from '@/components/resources/season-stock'
import { requestUuid } from './operation-id'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { readAnimeBackfill, submitAnimeBackfill, verifyAnimeCloud } from '@/lib/api/anime-follow'
import type { AnimeBackfillBatch, AnimeFollowSubscription } from '@/types/anime-follow'

const statuses = { SUBMITTED: '已提交', SKIPPED: '已跳过', VERIFY: '待核实', FAILED: '失败', NOT_FOUND: '暂无资源' }
const sources = { CURRENT: '当前 RSS', HISTORY: '同源历史', OTHER: '其他组 RSS' }

function pendingBatch(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

function rememberBatch(key: string, operation: string | null) {
  try {
    if (operation) sessionStorage.setItem(key, operation)
    else sessionStorage.removeItem(key)
  } catch {
    // The open dialog still retains the operation when browser storage is unavailable.
  }
}

function unavailableReason(sub: AnimeFollowSubscription) {
  if (sub.current_enabled === false) return '请先恢复订阅，再补集。'
  if (sub.binding_status !== 'BOUND') return '请先核实作品和季度绑定。'
  if (sub.inventory?.status !== 'VERIFIED' || !sub.inventory.episodes) return '请先刷新并核实媒体库库存。'
  const owned = new Set(sub.inventory.episodes)
  if (!sub.aired_episodes?.some(number => !owned.has(number))) return sub.aired_episodes?.length ? '已播剧集已收齐。' : '暂未确认已播正片。'
  return null
}

export function BackfillPanel({ subscription, onRefresh, onRss, initialBatch }: { initialBatch?: AnimeBackfillBatch | null; subscription: AnimeFollowSubscription; onRefresh: () => void; onRss: () => void }) {
  const ruleId = subscription.rule_id
  const storageKey = `anime-follow-backfill:${ruleId}`
  const [operation, setOperation] = useState(() => pendingBatch(storageKey))
  const [batch, setBatch] = useState<AnimeBackfillBatch | null>(initialBatch ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const query = useSeasonStock(subscription.tmdb_id ? { tmdb: subscription.tmdb_id, title: subscription.title, original: null,
    season: subscription.season, category: 'ANIME' } : undefined)
  const [includeExceptions, setIncludeExceptions] = useState(false)
  const [chosen, setChosen] = useState<number[]>([])
  const [cloud, setCloud] = useState<Record<string, string>>({})
  const uncertain = subscription.history?.filter(event => event.current_attempt !== false && event.task_id &&
    event.error_message?.includes('OFFLINE_UNRESOLVED') && !subscription.inventory?.episodes?.includes(event.episode)) ?? []
  async function verify(task: string) {
    setCloud(previous => ({ ...previous, [task]: '核实中' }))
    const stopped = await verifyAnimeCloud(ruleId, task).catch(() => false)
    if (active.current) setCloud(previous => ({ ...previous, [task]: stopped ? '已确认无在途任务，可补集' : '云端结果待核实，暂不补集' }))
  }
  const reason = unavailableReason(subscription)
  const available = subscription.aired_episodes?.filter(n => {
    if (!query.stock || query.stock.blocked || query.stock.episodes.some(e => e.number === n)) return false
    if (subscription.inventory?.episodes?.includes(n)) return false
    const task = subscription.history?.find(event => event.episode === n && event.current_attempt !== false)
    if (task?.error_message?.includes('OFFLINE_UNRESOLVED') && cloud[task.task_id ?? ''] !== '已确认无在途任务，可补集') return false
    return !task || includeExceptions && ['SUCCEEDED', 'FAILED', 'INTERRUPTED', 'PARTIAL_SUCCESS'].includes(task.status)
  }) ?? []
  const candidates = available.filter(n => chosen.includes(n))
  useEffect(() => {
    if (!operation || busy || error) return
    const timer = setTimeout(() => void run(), 3500)
    return () => clearTimeout(timer)
  }, [operation, busy, error, batch])

  async function run() {
    if (pending.current || (!operation && (reason || !candidates.length))) return
    const id = operation || requestUuid()
    pending.current = true
    setBusy(true)
    setBatch(null)
    setError('')
    try {
      rememberBatch(storageKey, id)
      setOperation(id)
      const result = await (operation ? readAnimeBackfill(ruleId, id) : submitAnimeBackfill(ruleId, id, includeExceptions, candidates))
      if (!active.current) {
        if (result.complete) {
          rememberBatch(storageKey, null)
          onRefresh()
        }
        return
      }
      setBatch(result)
      if (result.complete) {
        rememberBatch(storageKey, null)
        setOperation(null)
        if (result.results.some(row => row.status === 'SUBMITTED')) onRefresh()
      }
    } catch {
      if (active.current) setError('结果待核实，请查询原批次。')
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }

  return <section className="space-y-3 rounded-xl border border-slate-200 p-3 text-sm">
    <StockPanel query={query} />
    {!operation && <fieldset disabled={busy || query.busy} className="grid gap-1 sm:grid-cols-2">
      <legend>选择待下载集数 · 已选 {candidates.length} 集</legend>
      <button type="button" onClick={() => setChosen(available)}>选择全部可补集</button>
      <button type="button" onClick={() => setChosen([])}>清空选择</button>
      {subscription.aired_episodes?.filter(n => !subscription.inventory?.episodes?.includes(n)).map(n => {
        const task = subscription.history.find(e => e.episode === n && e.current_attempt !== false)
        const state = query.stock?.episodes.find(e => e.number === n)
        const why = query.stock?.blocked || state?.state || (!query.stock ? '等待核查' : available.includes(n)
          ? task ? '异常集，核实原任务后补集' : '缺少正片，可下载'
          : task?.error_message?.includes('OFFLINE_UNRESOLVED') ? '仅核实原任务'
          : task && !includeExceptions ? '未选异常集' : '在途或待核实')
        return <label key={n} className="flex min-h-10 items-center gap-2 text-xs">
          <input type="checkbox" checked={candidates.includes(n)} disabled={!available.includes(n)}
            onChange={e => setChosen(e.target.checked ? [...chosen, n] : chosen.filter(x => x !== n))} />
          E{String(n).padStart(2, '0')} · {why}
        </label>
      })}
    </fieldset>}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-40 flex-1 text-xs leading-5 text-slate-600">
        {operation ? '请先核实本次补集结果。' : reason ?? '优先当前字幕组，资源不足时查找历史和其他组，不更换订阅。'}
      </p>
      {(!reason || operation) && <>
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={includeExceptions}
        disabled={busy || !!operation} onChange={e => {
          setIncludeExceptions(e.target.checked)
          if (!e.target.checked) setChosen(chosen.filter(n => !subscription.history.some(t => t.episode === n && t.current_attempt !== false)))
        }} />同时补异常集</label>
      <Button type="button" className="h-11 shrink-0" disabled={busy || Boolean(!operation && (reason || !candidates.length))} onClick={run}>
        {busy ? '处理中…' : operation ? '查询补集结果' : `一键补集 · ${candidates.length} 集`}
      </Button>
      <Button type="button" variant="outline" className="h-11" disabled={busy || !!operation} onClick={onRss}>换源补集</Button>
      </>}
    </div>
    {uncertain.map(event => <div key={event.task_id} className="flex flex-wrap items-center gap-2 text-xs">
      E{String(event.episode).padStart(2, '0')} · {cloud[event.task_id!] ?? '服务重启，云端结果待核实'}
      <Button variant="outline" disabled={busy || cloud[event.task_id!] === '核实中'} onClick={() => void verify(event.task_id!)}>核实云端</Button>
    </div>)}
    <div role="status">{error || batch?.message}</div>
    {batch && <ol className="divide-y divide-slate-100">{batch.results.filter(row => row.status !== 'SUBMITTED' || !subscription.history?.some(event => event.task_id === row.task_id)).map(row =>
      <li key={row.episode} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div className="min-w-0 flex-1 break-words">
          第 {row.episode} 集 · {statuses[row.status]}{row.source && ` · ${sources[row.source]}`}{row.group && ` · ${row.group}`}
          <p className="text-xs leading-5 text-slate-500">{row.reason}</p>
        </div>
        {row.task_id && <Button asChild variant="outline"><Link to={`/tasks/anime/${encodeURIComponent(row.task_id)}`}>查看任务</Link></Button>}
      </li>)}</ol>}
  </section>
}
