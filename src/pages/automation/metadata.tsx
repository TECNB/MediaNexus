import { useCallback, useEffect, useRef, useState } from 'react'
import { CheckCircle2, ChevronDown, Loader2, RefreshCw, Settings2 } from 'lucide-react'
import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { javaApiClient, getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/javdb-automation'
import { AutomationNavigation } from './navigation'

type Settings = { ingest: boolean; daily: boolean; time: string }
type Item = { id: string; name: string; source: string; status: string; detail: string; code: string | null }
type Overview = {
  settings: Settings
  running: boolean
  report: { checked: string | null; error: string | null; items: Item[] }
}
const filters = ['已检查', '已完整', '本次补齐', '待处理', '等待系统', '缺少依据', '已暂缓']
const box = 'rounded-2xl bg-white p-5 shadow-shell ring-1 ring-slate-200'
const field = 'min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm'
const keyOf = (item: Item) => item.source + ':' + item.id
function category(item: Item) {
  if (item.status.startsWith('LATER_')) return 6
  return ({ OK: 1, FIXED: 2, SYSTEM: 4, MISSING: 5 } as Record<string, number>)[item.status] ?? 3
}

export function MetadataCompletionPage() {
  const [data, setData] = useState<Overview>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, setEditing] = useState<Settings>()
  const [filter, setFilter] = useState(3)
  const [source, setSource] = useState('')
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState('')
  const [confirmed, setConfirmed] = useState('')
  const [page, setPage] = useState(0)
  const request = useRef<AbortController | null>(null)
  const load = useCallback(async (action = '', payload?: Item | Settings) => {
    const current = new AbortController()
    request.current?.abort()
    request.current = current
    setBusy(true)
    setError('')
    try {
      const response = await javaApiClient.request<JavaApiResponse<Overview>>({
        url: '/api/v1/admin/metadata-completion' + action,
        method: !action ? 'GET' : action === '/settings' ? 'PUT' : 'POST',
        data: payload && 'id' in payload ? { source: payload.source, id: payload.id, code: payload.code } : payload,
        signal: current.signal,
      })
      if (current.signal.aborted) return
      if (response.data.code !== 200 || !response.data.data) throw new Error(response.data.message || '检查失败')
      setData(response.data.data)
      if (action === '/settings') setEditing(undefined)
      if (action) { setOpen(''); setConfirmed(''); setPage(0) }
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
    const timer = window.setTimeout(() => void load(), 2500)
    return () => window.clearTimeout(timer)
  }, [data, busy, error, load])

  const blocked = busy || !!data?.running
  const rows = data?.report.items ?? []
  const shown = rows.filter(r => (!filter || category(r) === filter) && (!source || source === r.source)
    && (r.name + ' ' + r.id + ' ' + (r.code ?? '')).toLowerCase().includes(query.trim().toLowerCase()))
  const pages = Math.max(1, Math.ceil(shown.length / 20))
  const current = Math.min(page, pages - 1)
  const choose = (i: number) => {
    setFilter(i); setSource(''); setQuery(''); setPage(0); setOpen(''); setConfirmed('')
  }
  return <PageContainer title="自动化" description="管理 JAVDB 与 Telegram 入库后的封面、评分和角标。">
    <AutomationNavigation active="metadata" />
    {error && <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700">{error}
      <Button variant="outline" size="sm" onClick={() => void load()}>重新读取</Button></div>}
    {!data && busy && <p role="status">正在读取补全设置…</p>}
    {data && <>
      <section className={box}>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="rounded-xl bg-slate-100 p-3">{data.settings.ingest
              ? <CheckCircle2 className="size-5 text-emerald-600" /> : <Settings2 className="size-5" />}</span>
            <div><h2 className="text-lg font-semibold">元数据补全</h2>
              <p className="text-sm text-slate-500">入库补全{data.settings.ingest ? '已开启' : '已关闭'} · {data.settings.daily ? '每日 ' + data.settings.time + ' 全库检查' : '每日检查已关闭'}</p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" aria-expanded={!!editing} onClick={() => setEditing(editing ? undefined : data.settings)}>补全设置<ChevronDown className="size-4" /></Button>
            <Button disabled={blocked} onClick={() => void load('/check')}>{data.running ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}{data.running ? '检查中' : '立即检查'}</Button>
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
      <section className={box}>
        <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">全库检查结果</h3>
          <span role="status" className="text-xs text-slate-500">{data.running ? '正在检查，暂时保留上次结果' : data.report.checked?.replace('T', ' ') ?? '尚未执行全库检查'}</span></div>
        {data.report.error && <p role="alert" className="mt-3 text-amber-700">{data.report.error}</p>}
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {filters.slice(0, 4).map((label, i) => <button type="button" key={label} aria-pressed={filter === i} onClick={() => choose(i)}
            className="rounded-xl bg-slate-50 px-4 py-3 text-left text-sm text-slate-500 aria-pressed:ring-1 aria-pressed:ring-slate-400">
            {label}<strong className={'block text-2xl tabular-nums ' + ['text-slate-950', 'text-slate-950', 'text-emerald-700', 'text-amber-700'][i]}>
              {i ? rows.filter(r => category(r) === i).length : rows.length}</strong></button>)}
        </div>
        <div className="mt-3 flex flex-wrap gap-4 text-sm text-slate-600">{filters.slice(4).map((label, i) =>
          <button key={label} onClick={() => choose(i + 4)}>{label}（{rows.filter(r => category(r) === i + 4).length}） ›</button>)}</div>
      </section>
      <section className={box}>
        <h3 className="font-semibold">影片明细 · {shown.length} 部</h3>
        <div className="my-4 flex flex-wrap gap-2">
          <select className={field} aria-label="来源" value={source} onChange={e => { setSource(e.target.value); setPage(0) }}>
            <option value="">全部来源</option><option>JAVDB</option><option>Telegram</option></select>
          <select className={field} aria-label="状态" value={filter} onChange={e => choose(Number(e.target.value))}>{filters.map((label, i) => <option key={i} value={i}>{i ? label : '全部状态'}</option>)}</select>
          <input className={field + ' grow'} type="search" value={query} placeholder="搜索影片、番号或 Emby ID" onChange={e => { setQuery(e.target.value); setPage(0) }} />
        </div>
        {!shown.length && <p className="py-6 text-center text-sm text-slate-500">{data.report.checked ? '当前筛选下没有影片' : '首次检查后显示结果'}</p>}
        {shown.slice(current * 20, current * 20 + 20).map(r => {
          const key = keyOf(r)
          const pending = category(r) >= 3
          return <div className="border-t border-slate-100 text-sm" key={key}>
            <button className="flex w-full items-center gap-3 py-4 text-left" aria-expanded={key === open} onClick={() => { setOpen(key === open ? '' : key); setConfirmed('') }}>
              <span className="min-w-0 flex-1"><b className="block truncate">{r.name || r.id}</b><small className="text-slate-500">{r.source} · {r.id}</small></span>
              <span className="hidden flex-1 text-slate-600 md:block">{r.detail}</span>
              <span className={'rounded-full px-2 py-1 text-xs ' + (pending ? 'bg-amber-50 text-amber-700' : 'bg-emerald-50 text-emerald-700')}>{filters[category(r)]}</span>
              {r.code ? '核对来源' : '详情'}<ChevronDown className="size-4" />
            </button>
            {key === open && <div className="mb-3 space-y-3 rounded-xl bg-slate-50 p-4">
              <p>{r.detail}</p>
              {r.code && <label className="flex items-center gap-2"><input type="checkbox" checked={confirmed === key} onChange={e => setConfirmed(e.target.checked ? key : '')} />已核实该影片为 {r.code}，允许匹配详情并补缺</label>}
              {pending && <div className="flex flex-wrap gap-2">
                <Button size="sm" disabled={blocked || (!!r.code && confirmed !== key)} onClick={() => void load('/check', r)}>{r.code ? '确认并补全' : '重新核验'}</Button>
                <Button size="sm" variant="outline" disabled={blocked} onClick={() => void load('/defer', r)}>{category(r) === 6 ? '恢复提醒' : '暂缓提醒'}</Button>
              </div>}
            </div>}
          </div>
        })}
        {pages > 1 && <div className="mt-4 flex items-center justify-end gap-3 text-sm"><Button size="sm" variant="outline" disabled={!current} onClick={() => setPage(current - 1)}>上一页</Button>{current + 1} / {pages}<Button size="sm" variant="outline" disabled={current + 1 === pages} onClick={() => setPage(current + 1)}>下一页</Button></div>}
      </section>
    </>}
  </PageContainer>
}
