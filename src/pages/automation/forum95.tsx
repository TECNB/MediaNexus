import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, RefreshCw } from 'lucide-react'
import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { javaApiClient, getJavaErrorMessage } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/javdb-automation'
import { AutomationNavigation } from './navigation'

type Config = { enabled: boolean; time: string; minimum: number; maximum: number }
type Batch = { id: string; first: string; last: string; history: boolean; quota: number; state: string; detail: string }
type Row = {
  tid: number; title: string; pos?: number; views?: number; replies?: number; rating?: number
  badge?: string; reason?: string; state: string; stage?: string; detail?: string; day?: string
  updated?: string; manual?: boolean; batch?: string; heat?: number; task_id?: string
}
type View = { settings: Config; paused: boolean; selected: string; windows: Batch[]; rows: Row[]; jobs: Row[] }
const api = '/api/v1/admin/automation/forum95'
const field = 'rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm min-w-0'
const panel = 'rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 space-y-4'
const names: Record<string,string> = {
  QUEUED: '排队中', SCANNING: '采集中', READY: '已排名', FINISHED: '已结束', WORK: '入库中',
  ART: '已入库 · 补图中', ART_FAILED: '已入库 · 补图异常', DONE: '已入库', FAILED: '失败', SKIPPED: '已跳过', MANUAL: '待手动',
}
const delivered = (r: Row) => ['DONE','ART','ART_FAILED'].includes(r.state)
const failed = (r: Row) => ['FAILED','ART_FAILED'].includes(r.state)
const label = (b: Batch) => b.history ? b.first+' 至 '+b.last+' · 区间榜' : b.first+' · 日榜'
const status = (r: Row) => names[r.state] || (r.pos === 0 ? '不参排' : r.reason ? '待手动' : '候选')
function shanghai(days: number) {
  return new Date(Date.now()+8*3600000-days*86400000).toISOString().slice(0,10)
}

export function ForumPage() {
  const [data,setData] = useState<View>()
  const [config,setConfig] = useState<Config>()
  const [batch,setBatch] = useState('')
  const [first,setFirst] = useState(shanghai(30))
  const [last,setLast] = useState(shanghai(1))
  const [quota,setQuota] = useState(0)
  const [page,setPage] = useState(0)
  const [mode,setMode] = useState('排行榜')
  const [filter,setFilter] = useState('全部')
  const [search,setSearch] = useState('')
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  const [busy,setBusy] = useState(false)
  const pending = useRef<AbortController | null>(null)
  const refresh = useCallback(async () => {
    pending.current?.abort()
    const ctrl = new AbortController()
    pending.current = ctrl
    try {
      const { data: reply } = await javaApiClient.get<JavaApiResponse<View>>(api,{ params:{ batch },signal:ctrl.signal })
      if (ctrl.signal.aborted) return
      if (reply.code !== 200 || !reply.data) throw new Error(reply.message)
      const current = reply.data
      setData(current)
      setConfig(previous => previous ?? current.settings)
      setError('')
    } catch(e) {
      if (!ctrl.signal.aborted) setError(getJavaErrorMessage(e) || '读取失败，请刷新')
    } finally {
      if (pending.current === ctrl) pending.current = null
    }
  },[batch])
  useEffect(() => {
    void refresh()
    const id = window.setInterval(() => {
      if (!document.hidden && !pending.current) void refresh()
    },15000)
    return () => { window.clearInterval(id); pending.current?.abort() }
  },[refresh])
  async function submit(action: string, body: unknown, prompt?: string) {
    if (busy || (prompt && !window.confirm(prompt))) return
    setBusy(true); setNotice(''); setError('')
    try {
      const { data: reply } = await javaApiClient.post<JavaApiResponse<boolean|string>>(api+'/'+action,body)
      if (reply.code !== 200 || !reply.data) throw new Error(reply.message)
      if (typeof reply.data === 'string') {
        setMode('排行榜');setPage(0);setFilter('全部');setSearch('');setBatch(reply.data)
      }
      setNotice(action === 'settings' ? '每日规则已保存' : action === 'collect' ? '已打开对应区间。同一区间复用首次排行。' : '请求已受理')
      await refresh()
    } catch(e) { setError(getJavaErrorMessage(e) || (e instanceof Error ? e.message : '提交失败')) }
    finally { setBusy(false) }
  }
  const selected = data?.windows.find(w => w.id === data.selected)
  const jobs = mode === '入库记录'
  const rows = (jobs ? data?.jobs : data?.rows) ?? []
  const matches = rows.filter(r => (filter === '全部' || (filter === '已入库' ? delivered(r) :
    filter === '异常' ? failed(r) : filter === '处理中' ? ['QUEUED','WORK'].includes(r.state) :
    status(r) === filter)) && (r.title.includes(search.trim()) || String(r.tid).includes(search.trim())))
  const pages = Math.max(1,Math.ceil(matches.length/30))
  const current = Math.min(page,pages-1)
  const disabled = busy || !data || (!!batch && batch !== data.selected)
  return <PageContainer title="自动化" description="色花堂 · 情色分享区。每日自动入库榜单评分超过 7 分的单视频，其他作品可手动选择。">
    <AutomationNavigation active="forum95" />
    {data?.paused && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
      论坛需要登录或人工验证。采集和入库已暂停，已收录内容继续补图。
      <Button disabled={busy} onClick={()=>void submit('resume',{})}>已完成验证，恢复任务</Button>
    </div>}
    {error ? <p className="text-sm text-red-700" role="alert">{error}</p> : notice && <p className="text-sm text-emerald-700" role="status">{notice}</p>}
    <div className="flex flex-wrap gap-2">
      {['排行榜','入库记录','历史回溯','每日规则'].map(key=><Button key={key} size="sm" variant={mode===key?'default':'outline'}
        onClick={()=>{setMode(key);setPage(0);setFilter('全部');setSearch('');setNotice('')}}>{key}</Button>)}
      <Button variant="outline" size="sm" className="ml-auto" onClick={()=>void refresh()}><RefreshCw size={14}/>刷新</Button>
    </div>
    {!data && !error && <p role="status">正在读取任务…</p>}
    {mode==='每日规则' && config && <form className={panel} onSubmit={e=>{e.preventDefault();void submit('settings',config)}}>
      <label className="flex items-center gap-2 font-medium"><input type="checkbox" checked={config.enabled}
        onChange={e=>setConfig({...config,enabled:e.target.checked})}/>每日自动处理昨日帖子</label>
      <div className="grid gap-4 sm:grid-cols-3">
        <label>上海时间<input className={field+' mt-2 w-full'} type="time" required value={config.time} onChange={e=>setConfig({...config,time:e.target.value})}/></label>
        {(['minimum','maximum'] as const).map((key,i)=><label key={key}>{['最小容量（MB）','最大容量（MB）'][i]}
          <input className={field+' mt-2 w-full'} type="number" required min={1} max={1000000} value={config[key]||''}
            onChange={e=>setConfig({...config,[key]:Number(e.target.value)})}/></label>)}
      </div>
      <p className="text-sm text-slate-600">只自动入库榜单评分超过 7 分的单视频，数量不限。按浏览量百分位 60% 和回复量百分位 40% 排名，跳过奖励帖、重复、混图和多视频。榜首获当日最佳，评分和角标在首次入库时固定。</p>
      <Button disabled={busy}>保存每日规则</Button>
    </form>}
    {mode==='历史回溯' && <form className={panel} onSubmit={e=>{e.preventDefault();void submit('collect',{first,last,quota},
      quota ? '将从整个区间按排名自动入库最多 '+quota+' 部，确认继续？' : undefined)}}>
      <h2 className="font-semibold">按整个区间排名</h2>
      <div className="flex flex-wrap items-end gap-4">
        <label>开始日期<input className={field+' mt-2 block'} type="date" required max={last} value={first} onChange={e=>setFirst(e.target.value)}/></label>
        <label>结束日期<input className={field+' mt-2 block'} type="date" required max={shanghai(1)} min={first} value={last} onChange={e=>setLast(e.target.value)}/></label>
        <label>入库数量<input className={field+' mt-2 block w-32'} type="number" min={0} max={100} required value={quota} onChange={e=>setQuota(Number(e.target.value))}/></label>
        <Button disabled={disabled}>{quota?'排名并入库':'只生成榜单'}</Button>
      </div>
      <p className="text-sm text-slate-600">最多 30 天，截至昨天。填 0 可先预览，再用同一区间指定数量。区间前 1% 获热门精选，既有评分和角标不变。</p>
    </form>}
    {(jobs || mode==='排行榜') && data && <section className={panel}>
      {!jobs && <div className="flex flex-wrap items-center gap-3">
        <select aria-label="选择榜单" className={field+' max-w-full'} value={data.selected} onChange={e=>{setBatch(e.target.value);setPage(0)}}>
          {!data.windows.length && <option value="">暂无榜单</option>}
          {data.windows.map(w=><option key={w.id} value={w.id}>{label(w)}</option>)}
        </select>
        {selected && <span className="text-sm text-slate-600">{names[selected.state]} · {selected.detail} · {selected.quota === -1 ? '评分超过 7 分' : selected.quota ? '自动目标 '+selected.quota : '仅排名'}</span>}
        {selected?.state==='FAILED' && <Button size="sm" disabled={disabled} onClick={()=>void submit('retry',{batch:data.selected,tid:0})}>重新采集</Button>}
      </div>}
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <strong>{jobs?'最近 300 条任务':'全部 '+rows.length+' 帖'}</strong>
        <span className="text-emerald-700">已入库 {rows.filter(delivered).length}</span>
        <span className="text-amber-700">异常 {rows.filter(failed).length}</span>
        <input className={field+' sm:ml-auto'} placeholder="搜索标题或帖子编号" value={search} onChange={e=>{setSearch(e.target.value);setPage(0)}}/>
        <select aria-label="任务状态" className={field} value={filter} onChange={e=>{setFilter(e.target.value);setPage(0)}}>
          {['全部','已入库','待手动','处理中','异常','已跳过','候选','不参排'].map(f=><option key={f}>{f}</option>)}
        </select>
      </div>
      <div className="divide-y border-y border-slate-100">
        {matches.slice(current*30,current*30+30).map(r=><article key={r.tid} className="flex flex-wrap items-center gap-3 py-4">
          {!jobs && <span className="w-10 text-center font-semibold tabular-nums text-slate-500">{r.pos?'#'+r.pos:'—'}</span>}
          <div className="min-w-0 flex-1 basis-56">
            <a className="break-words font-medium hover:text-blue-700" href={'https://www.sehuatang.org/forum.php?mod=viewthread&tid='+r.tid} target="_blank" rel="noreferrer">{r.title} <ArrowUpRight className="inline" size={14}/></a>
            <div className="mt-1 text-xs leading-6 text-slate-500">{jobs ? (r.manual?'手动':'自动')+' · '+r.updated :
              <>{r.day} · 浏览 {r.views} · 回复 {r.replies} {!!r.pos && <> · 热度 {r.heat} · 榜单评分 {r.rating}</>}</>}
              {r.badge && <span className={'ml-2 rounded px-2 py-1 '+(r.badge==='当日最佳'?'bg-red-50 text-red-700':'bg-orange-50 text-orange-700')}>{r.badge}</span>}
            </div>
          </div>
          <div className="w-full text-sm sm:w-56">
            <div className="flex flex-wrap items-center gap-2">
              <strong className={failed(r)?'text-red-700':delivered(r)?'text-emerald-700':'text-slate-700'}>{status(r)}</strong>
              {r.task_id && r.state && r.state !== 'MANUAL' && (
                <Link to={'/tasks/adult/' + r.task_id} className="text-xs font-medium text-blue-600 hover:underline">查看日志 →</Link>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-500">{[r.stage,r.detail||r.reason].filter(Boolean).join(' · ')}</p>
          </div>
          <div className="w-24">
            {failed(r) ? <Button variant="outline" size="sm" disabled={disabled} onClick={()=>void submit('retry',{tid:r.tid,batch:r.batch||data.selected},'从失败阶段继续，已完成的步骤会先核对。确认重试？')}>重试</Button> :
            ((!r.state && !!r.pos) || r.state==='MANUAL') && <Button size="sm" disabled={disabled} onClick={()=>void submit('manual',{tid:r.tid,batch:r.batch||data.selected},'请确认已核对原帖。手动入库将处理全部支持的视频，多个新视频将组成合集。确认继续？')}>手动入库</Button>}
          </div>
        </article>)}
        {!matches.length && <p className="py-10 text-center text-sm text-slate-500">{!jobs && !selected?'等待每日采集，也可以先到历史回溯生成榜单。':'暂无符合条件的记录'}</p>}
      </div>
      <div className="flex items-center justify-end gap-3 text-sm">
        <span>共 {matches.length} 条 · {current+1} / {pages}</span>
        <Button variant="outline" size="sm" disabled={!current} onClick={()=>setPage(current-1)}>上一页</Button>
        <Button variant="outline" size="sm" disabled={current+1>=pages} onClick={()=>setPage(current+1)}>下一页</Button>
      </div>
    </section>}
  </PageContainer>
}
