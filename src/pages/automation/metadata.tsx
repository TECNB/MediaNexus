import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, Loader2, RefreshCw, Settings2 } from 'lucide-react'
import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { javaApiClient, getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/javdb-automation'
import { validManualRating } from './manual-rating'
import { AutomationNavigation } from './navigation'

type Settings = { ingest: boolean; daily: boolean; time: string }
type Snapshot = { rating: string; badge: string; cover: string }
type Item = {
  created?: string | null
  changes?: string[] | null
  evidence?: string | null
  version?: string | null
  identity?: string | null
  before?: Snapshot | null
  after?: Snapshot | null
  id: string; name: string; source: string; status: string; detail: string; code: string | null }
type Overview = {
  settings: Settings
  running: boolean
  progress?: { source: string; itemId?: string; completed: number; total: number }
  report: { checked: string | null; error: string | null; items: Item[] }
}
const filters = ['已检查', '已完整', '本次补齐', '待处理', '系统处理中', '需要修复', '待人工补充', '已暂缓']
const box = 'rounded-2xl bg-white px-4 py-3 shadow-shell ring-1 ring-slate-200'
const field = 'min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm'
const keyOf = (item: Item) => item.source + ':' + item.id
function category(item: Item) {
  if (item.status.startsWith('LATER_')) return 7
  return ({ OK: 1, FIXED: 2, WAIT: 4, SYSTEM: 5, MISSING: 6, CONFIRM: 6 } as Record<string, number>)[item.status] ?? 5
}

function inFilter(row: Item, filter: number) {
  const value = category(row)
  return filter === 0 || (filter === 3 ? value >= 4 && value < 7 : value === filter)
}

function dateLabel(created: Item['created']) {
  if (!created || Number.isNaN(Date.parse(created))) return '收录日期未知'
  return new Date(created).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' }) + ' 收录'
}

const fields = [['rating', '评分'], ['badge', '角标'], ['cover', '封面']] as const
function Changes({ item }: { item: Item }) {
  if (!item.before || !item.after) return <p>旧报告没有前后记录，重新核验后可查看。</p>
  return <div className="space-y-2 break-words">
    <dl className="divide-y divide-slate-200">{fields.map(([key, label]) => {
      const after = item.after?.[key]
      const unknown = !after || /未核实|待核实|未知/.test(after)
      return <div key={key} className="grid gap-1 py-2 sm:grid-cols-[1fr_2fr_2fr]">
        <dt className="font-medium">{label}</dt>
        <dd>补全前 · {item.before?.[key] || '待核实'}</dd>
        <dd className={unknown ? 'font-semibold text-amber-800' : after !== item.before?.[key] ? 'font-medium text-emerald-700' : ''}>
          补全后 · {after || '待核实'}</dd>
      </div>
    })}</dl>
    {item.changes?.length ? <ul className="list-inside list-disc">{item.changes.map((value, i) => <li key={i}>{value}</li>)}</ul>
      : <p>{!item.changes ? '历史报告未记录其他字段与登记变化' : item.evidence === '读回未确认' ? '尚无法确认实际变化' : '核对字段未见变化'}</p>}
    {item.evidence && <small>{item.evidence}</small>}
  </div>
}

function versionLabel(item: Item) {
  return [item.name, item.version || '文件版本未记录，请先重新核验', 'Emby ' + item.id,
    item.created && Number.isFinite(Date.parse(item.created)) ? new Date(item.created).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai' }) + ' 收录（北京时间）' : '收录时间未知'].join(' · ')
}

function ManualRating({ item, blocked, save }: { item: Item; blocked: boolean; save: (score: number) => void }) {
  const [input, setInput] = useState('')
  const valid = validManualRating(input)
  return <form className="flex flex-wrap items-center gap-2" onSubmit={e => {
    e.preventDefault()
    if (valid && item.version && !blocked && window.confirm(versionLabel(item) + '\n确认保存评分 ' + input + '？')) save(Number(input))
  }}>
    <label>人工评分 <input value={input} onChange={e => setInput(e.target.value)} inputMode="decimal" required
      aria-invalid={!valid} aria-describedby="score-help" placeholder="0–10" className={field + ' w-24'} /></label>
    <Button size="sm" disabled={blocked || !valid || !item.version}>保存评分</Button>
    <small aria-live="polite" id="score-help" className={valid ? '' : 'text-amber-800'}>
      {valid ? '保留人工评分，不参与冠军评选' : '请输入 0–10 分，最多一位小数'}</small>
  </form>
}

function summary(item: Item) {
  if (item.changes?.length) return item.changes.join(' · ')
  const changes = fields.filter(([k]) => item.after?.[k] && item.before?.[k] !== item.after[k] && item.after[k] !== '待核实')
  return changes.length ? changes.map(([k, label]) => label + ' ' + item.after?.[k]).join(' · ') : item.detail
}

export function MetadataCompletionPage() {
  const [data, setData] = useState<Overview>()
  const [seconds, setSeconds] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Settings>()
  const [filter, setFilter] = useState(3)
  const [source, setSource] = useState('')
  const [newestFirst, setNewestFirst] = useState(true)
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState('')
  const [confirmed, setConfirmed] = useState('')
  const [feedback, setFeedback] = useState('')
  const [result, setResult] = useState<Item>()
  const running = useRef(false)
  const [page, setPage] = useState(0)
  const request = useRef<AbortController | null>(null)
  const load = useCallback(async (action = '', payload?: Item | Settings, score?: number) => {
    const current = new AbortController()
    request.current?.abort()
    request.current = current
    if (action && action !== '/progress') { setFeedback(''); setResult(undefined) }
    setBusy(true)
    setError('')
    try {
      if (action === '/progress') {
        const poll = await javaApiClient.get<JavaApiResponse<Pick<Overview, 'running' | 'progress'>>>(
          '/api/v1/admin/metadata-completion/progress', { signal: current.signal })
        if (current.signal.aborted) return
        const execution = poll.data.data
        if (poll.data.code !== 200 || !execution) throw new Error(poll.data.message || '进度读取失败')
        if (execution.running) {
          setData(previous => previous && { ...previous, ...execution })
          return
        }
        action = ''
      }
      const response = await javaApiClient.request<JavaApiResponse<Overview>>({
        url: '/api/v1/admin/metadata-completion' + action,
        method: !action ? 'GET' : action === '/settings' ? 'PUT' : 'POST',
        data: action === '/rating' && payload && 'id' in payload ? { id: payload.id, score }
          : payload && 'id' in payload ? { source: payload.source, id: payload.id, code: payload.code } : payload,
        signal: current.signal,
      })
      if (current.signal.aborted) return
      if (response.data.code !== 200 || !response.data.data) throw new Error(response.data.message || '检查失败')
      const next = response.data.data
      setData(next)
      if (!next.running && (running.current || action === '/check' || action === '/rating')) {
        const target = action === '/rating' && payload && 'id' in payload
          ? payload : next.progress
        const id = target && ('id' in target ? target.id : target.itemId)
        const item = id ? next.report.items.find(r => r.id === id && r.source === target?.source) : undefined
        if (next.report.error && action !== '/rating') setFeedback('本次检查未全部完成，请查看检查结果')
        else if (item) {
          setOpen('')
          setResult(item)
          setFeedback((action === '/rating' ? '评分已保存' : '核验结束') + ' · ' + item.name)
        } else setFeedback('全库检查结束 · 共 ' + next.report.items.length + ' 部，补齐 ' +
          next.report.items.filter(r => r.status === 'FIXED').length + ' 部')
      }
      if (!next.running) setSeconds(0)
      running.current = next.running
      if (action === '/settings') setEditing(undefined)
      if (action) setConfirmed('')
      if (action === '/defer' || action === '/rating' || (!next.running && action === '/check')) setOpen('')
    } catch (e) {
      if (!current.signal.aborted && !isJavaRequestCanceledError(e))
        setError(getJavaErrorMessage(e) ?? (e instanceof Error ? e.message : '读取失败，请重试'))
    } finally {
      if (!current.signal.aborted) setBusy(false)
    }
  }, [])
  useEffect(() => {
    void load()
    return () => request.current?.abort()
  }, [load])
  useEffect(() => {
    if (!data?.running || error || busy) return
    const timer = window.setTimeout(() => void load('/progress'), 2000)
    return () => window.clearTimeout(timer)
  }, [data, busy, error, load])

  useEffect(() => {
    if (!data?.running) return
    const start = Date.now()
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [data?.running])

  const blocked = busy || !!data?.running
  const rows = data?.report.items ?? []
  const shown = useMemo(() => {
    const search = query.trim().toLowerCase()
    return (data?.report.items ?? [])
      .filter(r => inFilter(r, filter) && (!source || source === r.source)
        && (r.name + ' ' + r.id + ' ' + (r.version ?? '') + ' ' + (r.code ?? '')).toLowerCase().includes(search))
      .map(item => ({ item, time: Date.parse(item.created ?? '') }))
      .sort((a, b) => {
        if (Number.isNaN(a.time)) return Number.isNaN(b.time) ? 0 : 1
        if (Number.isNaN(b.time)) return -1
        return newestFirst ? b.time - a.time : a.time - b.time
      })
      .map(({ item }) => item)
  }, [data?.report.items, filter, source, query, newestFirst])
  const progress = data?.progress
  const active = progress?.itemId ? rows.find(r => r.id === progress.itemId && r.source === progress.source) : null
  const pages = Math.max(1, Math.ceil(shown.length / 20))
  const current = Math.min(page, pages - 1)
  const choose = (i: number) => {
    setFilter(i); setSource(''); setQuery(''); setPage(0); setOpen(''); setConfirmed('')
  }
  return <PageContainer title="自动化" description="管理 JAVDB、Telegram 与 Sehuatang 入库后的封面、评分和角标。">
    <AutomationNavigation active="metadata" />
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}
      <Button variant="outline" size="sm" onClick={() => void load()}>重新读取</Button></div>}
    {!data && busy && <p role="status">正在读取补全设置…</p>}
    {data && <>
      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-slate-100 p-2">{data.settings.ingest
              ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Settings2 className="size-5" />}</span>
            <div><h2 className="text-lg font-semibold">元数据补全</h2>
              <p className="text-sm text-slate-500">入库补全{data.settings.ingest ? '已开启' : '已关闭'} · {data.settings.daily ? '每日 ' + data.settings.time + ' 全库检查' : '每日检查已关闭'}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" aria-expanded={!!editing} onClick={() => setEditing(editing ? undefined : data.settings)}>补全设置<ChevronDown className="size-4" /></Button>
            <Button disabled={blocked} onClick={() => void load('/check')}>{data.running ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{data.running ? active ? '核验中' : '检查中' : '立即检查'}</Button>
          </div>
        </div>
        {editing && <form className="mt-5 space-y-4 rounded-xl bg-slate-50 p-4 text-sm" onSubmit={e => { e.preventDefault(); void load('/settings', editing) }}>
          {(['ingest', 'daily'] as const).map(k => <label className="flex items-center justify-between" key={k}>
            {k === 'ingest' ? '影片入库时自动补全' : '每天检查整个媒体库'}
            <input type="checkbox" checked={editing[k]} className="size-4 accent-slate-900" onChange={e => setEditing({ ...editing, [k]: e.target.checked })} /></label>)}
          <label className="flex items-center justify-between">执行时间（北京时间）
            <input className={field} type="time" required disabled={!editing.daily} value={editing.time} onChange={e => setEditing({ ...editing, time: e.target.value })} /></label>
          <div className="flex gap-2"><Button disabled={blocked || !editing.time}>保存设置</Button><Button type="button" variant="outline" onClick={() => setEditing(undefined)}>取消</Button></div>
        </form>}
      </section>
      {data.running && <div role="status" className={box + ' flex flex-wrap items-center gap-3 text-sm'}>
        <Loader2 className="size-4 animate-spin" />
        {active ? '正在核验 ' + active.name + ' 的评分、角标和封面' :
          '全库检查 · ' + (progress?.source ?? '') + (progress?.total ? ' · 已检查 ' + progress.completed + ' / ' + progress.total : ' · 正在读取影片')}
        <span className="text-xs tabular-nums text-slate-500">已等待 {seconds} 秒</span>
        {!active && !!progress?.total && <progress className="h-1.5 flex-1 accent-emerald-600" value={progress.completed} max={progress.total} />}
      </div>}
      {!data.running && feedback && <div role="status" className={box + ' space-y-2 text-sm'}>
        <div className="flex justify-between gap-3"><strong>{feedback}</strong><button onClick={() => setFeedback('')}>关闭</button></div>
        {result && <><p className="[overflow-wrap:anywhere]">{versionLabel(result)}</p><p>{result.detail}</p><Changes item={result} /></>}
      </div>}
      <section className={box}>
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">全库检查结果</h3>
          <span role="status" className="text-xs text-slate-500">{data.running ? '正在检查，暂时保留上次结果' : data.report.checked?.replace('T', ' ') ?? '尚未执行全库检查'}</span></div>
        {data.report.error && <p role="alert" className="mt-3 text-amber-700">{data.report.error}</p>}
        <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {filters.slice(0, 4).map((label, i) => <button type="button" key={label} aria-pressed={filter === i} onClick={() => choose(i)}
            className="rounded-xl flex items-center justify-between bg-slate-50 px-3 py-2 text-left text-sm text-slate-500 aria-pressed:ring-1 aria-pressed:ring-slate-400">
            {label}<strong className={'block text-xl tabular-nums ' + ['text-slate-950', 'text-slate-950', 'text-emerald-700', 'text-amber-700'][i]}>
              {i ? rows.filter(r => inFilter(r, i)).length : rows.length}</strong></button>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-600">{filters.slice(4).map((label, i) =>
          <button key={label} onClick={() => choose(i + 4)}>{label}（{rows.filter(r => category(r) === i + 4).length}） ›</button>)}</div>
      </section>
      <section className={box}>
        <h3 className="font-semibold">影片明细 · {shown.length} 部</h3>
        <div className="my-2 flex flex-wrap gap-2">
          <select className={field} aria-label="来源" value={source} onChange={e => { setSource(e.target.value); setPage(0) }}>
            <option value="">全部来源</option><option>JAVDB</option><option>Telegram</option><option>Sehuatang</option></select>
          <select className={field} aria-label="状态" value={filter} onChange={e => choose(Number(e.target.value))}>{filters.map((label, i) => <option key={i} value={i}>{i ? label : '全部状态'}</option>)}</select>
          <select className={field} aria-label="收录时间排序" value={newestFirst ? 'newest' : 'oldest'}
            onChange={e => { setNewestFirst(e.target.value === 'newest'); setPage(0) }}>
            <option value="newest">最新优先</option>
            <option value="oldest">最早优先</option>
          </select>
          <input className={field + ' grow'} type="search" value={query} placeholder="搜索影片或番号" onChange={e => { setQuery(e.target.value); setPage(0) }} />
        </div>
        {!shown.length && <p className="py-6 text-center text-sm text-slate-500">{data.report.checked ? '当前筛选下没有影片' : '首次检查后显示结果'}</p>}
        {shown.slice(current * 20, current * 20 + 20).map(r => {
          const key = keyOf(r)
          const pending = category(r) >= 3
          return <div className="border-t border-slate-100 text-sm" key={key}>
            <button className="flex w-full items-center gap-2 py-2 text-left" aria-expanded={key === open} onClick={() => { setOpen(key === open ? '' : key); setConfirmed(''); setFeedback('') }}>
              <span className="min-w-0 flex-1"><b className="block truncate">{r.name || '未命名影片'}</b><small className="text-slate-500">{r.source} · {dateLabel(r.created)}</small></span>
              <span className="hidden min-w-0 flex-1 truncate text-slate-600 md:block">{open === key ? null : summary(r)}</span>
              <span className={'rounded-full px-2 py-1 text-xs ' + (pending ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>{filters[category(r)]}</span>
              {r.code ? '核对来源' : '详情'}<ChevronDown className="size-4" />
            </button>
            {key === open && <div className="mb-3 space-y-3 rounded-xl bg-slate-50 p-4">
              <p className="[overflow-wrap:anywhere] font-semibold">{versionLabel(r)}</p>
              <p className="break-words">{r.detail}</p>
              <Changes item={r} />
              {r.identity && r.source === 'Telegram' && ['MISSING', 'LATER_MISSING'].includes(r.status) &&
                <ManualRating key={key} item={r} blocked={blocked} save={score => void load('/rating', r, score)} />}
              {r.code && <label className="flex items-center gap-2"><input type="checkbox" checked={confirmed === key} onChange={e => setConfirmed(e.target.checked ? key : '')} />已核实该影片为 {r.code}，允许匹配详情并补缺</label>}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={blocked || (!!r.code && confirmed !== key)} onClick={() => void load('/check', r)}>{data.running && active === r ? '核验中…' : r.code ? '确认并补全' : '重新核验'}</Button>
                {pending && <Button size="sm" variant="outline" disabled={blocked} onClick={() => void load('/defer', r)}>{category(r) === 7 ? '恢复提醒' : '暂缓提醒'}</Button>}
              </div>
            </div>}
          </div>
        })}
        {pages > 1 && <div className="mt-4 flex items-center justify-end gap-3 text-sm"><Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>上一页</Button>{current + 1} / {pages}<Button size="sm" variant="outline" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>下一页</Button></div>}
      </section>
    </>}
  </PageContainer>
}
