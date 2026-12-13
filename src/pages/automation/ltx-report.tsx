import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ChevronRight, Clock3, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { TaskProgress } from '@/components/task-center/task-progress'
import { presentation, stepKeys } from '@/components/task-center/task-display'
import { duration } from '@/components/task-center/execution-format'
import {
  getLtxHistory, getLtxReport, scopes, type LtxEntry, type LtxHistory, type LtxReplacementView,
  type LtxReport, type LtxRun, type LtxSummary,
} from '@/lib/api/ltx-replacement'

type Scope = keyof typeof scopes
const statuses: Record<string, [string, string]> = {
  SUCCEEDED: ['已完成', 'emerald'], PARTIAL_SUCCESS: ['部分完成', 'amber'],
  PAUSED_MANUAL: ['已手动暂停', 'amber'], PAUSED_READ: ['连续异常已暂停', 'rose'],
  FAILED: ['失败', 'rose'], INTERRUPTED: ['已中断', 'rose'],
}
const trigger = (summary: LtxSummary) => summary.trigger_type === 'SCHEDULED' ? '定时' : summary.trigger_type === 'MANUAL' ? '手动' : '来源未记录 · ' + summary.run.id.slice(0, 8)
const stamp = (value: string) => new Date(value).toLocaleString('zh-CN', {
  month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Shanghai',
})
const processed = (run: LtxRun) => run.replaced + run.failed + run.skipped

export function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: string }) {
  return <span className={'ltx-badge ltx-' + tone}>{children}</span>
}

// 轮次和页码由 URL 恢复。滚动点只留在内存，按原路由条目匹配。
type ReturnPoint = { key: string; y: number }
let returnPoint: ReturnPoint | undefined

function Task({ item, now, interrupted }: { item: LtxEntry; now: number; interrupted: boolean }) {
  const { key } = useLocation()
  const failed = item.outcome === 'FAILED' || interrupted
  const done = item.outcome === 'REPLACED'
  const step = item.display ? presentation(item.display).step : -1
  const tone = failed ? 'bad' : done ? 'ok' : 'active'
  const captions = stepKeys.map((key, index) => {
    if (index === 4 && done) return '已完成'
    if (step >= 0 && index > step) return '未开始'
    const start = item.milestones[key]
    const end = index === step ? item.ended_at ?? (failed ? null : now)
      : item.milestones[stepKeys[index + 1]] ?? (index === 3 && done ? item.ended_at : null)
    return start != null && end != null ? duration(end - start) : '未知'
  })
  const body = <>
    <div className="ltx-inline">
      <strong className="text-base [overflow-wrap:anywhere]">{item.folder}</strong>
      <Badge tone={failed ? 'rose' : done ? 'emerald' : 'sky'}>
        {!failed && !done && <Loader2 className="size-3 motion-safe:animate-spin" />}
        {interrupted ? '待续接' : failed ? '失败项' : done ? '已替换' : '替换中'}
      </Badge>
      <b>{interrupted ? '执行中断' : failed ? item.reason_label : done ? '已完成' : ['正在创建', '正在下载', '正在整理', '正在入库'][step] ?? '阶段待核实'}</b>
      {item.detail_path && <ChevronRight className="ml-auto size-4 text-slate-400" />}
    </div>
    <p className="ltx-muted mt-1">{item.date_dir && item.date_dir + ' · '}{item.detail}</p>
    {item.display && <TaskProgress step={step} tone={tone} captions={captions} />}
  </>
  return item.detail_path
    ? <Link className="ltx-work" to={item.detail_path} state={{ paths: [item.detail_path], fromLtx: true }}
        onClick={() => { returnPoint = { key, y: window.scrollY } }}>{body}</Link>
    : <article className="ltx-work">{body}</article>
}

function Round({ report, running, past, started, resumed }: {
  report: LtxReport; resumed?: string | null; running: boolean; past: boolean; started: string
}) {
  const { summary, items } = report
  const { run, total, daily_days, weekly_days } = summary
  const [now, setNow] = useState(Date.now)
  const finished = !!run.finished_at
  const active = !finished && running && !past
  useEffect(() => {
    if (!active) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [active])
  const name = scopes[run.scope]
  const mine = started === run.id
  const [status, tone] = statuses[run.status] ?? ['待续接', 'amber']
  const title = finished ? name + status : active ? mine ? '你刚刚启动了' + name : name + '已在运行' : name + '待续接'
  const elapsed = (run.finished_at ? Date.parse(run.finished_at) : now) - Date.parse(run.started_at)
  const cards = items.filter(i => i.outcome !== 'SKIPPED' && (i.detail_path || i.outcome === 'FAILED')).reverse()
  const checking = items.find(i => i.outcome === 'PROCESSING' && !i.detail_path)
  const pending = cards.filter(i => i.outcome === 'PROCESSING').length
  const count = processed(run)
  const stage = finished ? '本轮处理完毕' : !active ? '请按原范围继续核实' : pending ? '本轮进度 · ' + pending + ' 项替换中'
    : checking ? '正在检查 ' + checking.folder : run.status === 'PENDING' ? '等待调度' : total == null ? '正在扫描日期目录…' : '正在检查替换条件…'
  return <>
    <div className="ltx-between">
      <div className="ltx-inline" role="status">
        <h2>{title}</h2>
        <Badge tone={active ? 'sky' : tone}>{past ? '历史记录 · 只读' : active ? mine ? '本次手动启动' : '已有任务' : status}</Badge>
      </div>
      {(active || finished) && <time className="ltx-muted">{active && resumed && '本次运行 ' + duration(Math.max(0, now - Date.parse(resumed))) + ' · '}跨暂停总时长 {duration(Math.max(0, Math.floor(elapsed / 1000) * 1000))}</time>}
    </div>
    <p className="ltx-muted mt-1">{trigger(summary)} · {stamp(run.started_at)}{run.finished_at && ' — ' + stamp(run.finished_at)} · {run.scope === 'DAILY' ? '最近 ' + daily_days + ' 天' : daily_days === weekly_days ? '空窗口' : daily_days + '–' + weekly_days + ' 天前'}</p>
    <div className={'mt-4 rounded-xl p-3 ' + (active ? 'bg-sky-50 text-sky-800' : run.failed || !finished ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800')}>
      <div className="ltx-between">
        <strong className="ltx-inline [overflow-wrap:anywhere]">{active && <Loader2 className="size-4 motion-safe:animate-spin" />}{stage}</strong>
        <span>{count}{total != null && ' / ' + total} 项已处理</span>
      </div>
      {run.status === 'PAUSED_READ' && <p role="alert">连续两项未通过核实，已停止领取。请核对下方失败项和原版备份后再继续。</p>}
      {total == null && !active ? <span>Ⅱ 已暂停 · 总数未知</span> : <progress aria-label="本轮处理进度" className="ltx-track" max={total || 1} value={total == null && active ? undefined : total === 0 && finished ? 1 : count} />}
    </div>
    <div className="ltx-between my-4">
      <strong>{cards.length || finished ? '单项任务' : '本轮动态'}</strong>
      <div className="ltx-inline tabular-nums">
        <span className="text-sky-700">替换中 {active ? pending : 0}</span>
        <span className="text-emerald-700">已替换 {run.replaced}</span>
        <span className="text-rose-700">失败 {run.failed}</span>
        {!active && pending > 0 && <span className="text-amber-700">待续接 {pending}</span>}
        <span className="ltx-muted">已跳过 {run.skipped}</span>
      </div>
    </div>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      {cards.map(item => <Task key={item.id} item={item} now={now} interrupted={!active && item.outcome === 'PROCESSING'} />)}
    </div>
    {run.skipped > 0 && <div className="mt-3 max-h-40 divide-y overflow-auto rounded-xl border px-3">
      {items.filter(i => i.outcome === 'SKIPPED').reverse().map(item => <div className="flex items-center gap-3 py-2 text-xs [overflow-wrap:anywhere]" key={item.id}>
        <strong className="w-1/3">{item.folder}</strong>
        <span className="ltx-muted flex-1">{item.reason_label === '其他条件跳过' ? item.detail : item.reason_label}</span>
        <Badge>已跳过</Badge>
      </div>)}
    </div>}
    {finished && !items.length && <p className="ltx-muted">本轮范围内没有可处理的目录。</p>}
  </>
}

type RoundProps = {
  view: LtxReplacementView; selected: string; started: string; submitting: Scope | null
  page: number; changePage: (page: number) => void; select: (id: string) => void
}

export function RunFeedback({ view, selected, started, submitting, page, changePage, select }: RoundProps) {
  const region = useRef<HTMLElement>(null)
  const { key } = useLocation()
  const pending = useRef<ReturnPoint | { run: string } | null>(
    returnPoint?.key === key ? returnPoint : selected ? { run: selected } : null,
  )
  const latest = view.current_run ?? view.last_run
  const id = selected || (latest?.details_available ? latest.id : '')
  const [report, setReport] = useState<LtxReport>()
  const [history, setHistory] = useState<LtxHistory>()
  const [error, setError] = useState('')
  const [historyError, setHistoryError] = useState('')
  const [retry, setRetry] = useState(0)
  const readAgain = () => setRetry(n => n + 1)
  const lastId = view.last_run?.id
  const live = !selected && view.running && !!view.current_run
  const finished = !selected && latest?.finished_at
  useEffect(() => {
    setError('')
    if (!id || submitting) return
    const controller = new AbortController()
    let timer = 0
    async function read() {
      try {
        const next = await getLtxReport(id, controller.signal)
        if (controller.signal.aborted) return
        if (selected && !next.summary.run.finished_at) {
          setError('该轮次尚未结束，请返回当前轮次查看。')
          return
        }
        setReport(next)
        setError('')
        if (next.summary.run.finished_at) return
      } catch (failure) {
        if (controller.signal.aborted) return
        setError(failure instanceof Error ? failure.message : '读取轮次失败')
      }
      if (live) timer = window.setTimeout(read, 2000)
    }
    void read()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [id, live, submitting, finished, retry, selected])
  useEffect(() => {
    const controller = new AbortController()
    setHistoryError('')
    void getLtxHistory(page, controller.signal).then(result => {
      if (!controller.signal.aborted) setHistory(result)
    }).catch(failure => {
      if (!controller.signal.aborted) setHistoryError(failure instanceof Error ? failure.message : '读取历史失败')
    })
    return () => controller.abort()
  }, [page, lastId, retry])
  function switchTo(value: string) {
    pending.current = { run: value }
    select(value)
  }
  const pages = Math.max(1, Math.ceil((history?.total ?? 0) / 5))
  const visible = report?.summary.run.id === id && (!(selected || finished) || report.summary.run.finished_at) ? report : null
  // 等异步内容撑开后定位一次，避免浏览器把视口锚在历史列表或轮询时跳回标题。
  useLayoutEffect(() => {
    const target = pending.current
    if (!target || (id && !visible && !error)) return
    if ('y' in target) {
      if (target.key !== key || (!history && !historyError)) return
      window.scrollTo(0, target.y)
    } else {
      if (target.run !== selected) return
      region.current?.focus({ preventScroll: true })
      region.current?.scrollIntoView({ block: 'start', behavior: 'instant' })
    }
    pending.current = null
  }, [key, selected, id, visible, error, history, historyError])
  return <>
    <section className="ltx-card scroll-mt-16 focus:outline-none" ref={region} tabIndex={-1}>
      {selected && <Button className="mb-3" variant="outline" size="sm" onClick={() => switchTo('')}>返回当前轮次{view.current_run && ' · 已处理 ' + processed(view.current_run) + ' 项'}</Button>}
      {error && <div role="alert" className="ltx-banner ltx-rose">{error}<Button size="sm" variant="outline" onClick={readAgain}>重新读取</Button></div>}
      {submitting ? <div role="status"><h2>正在确认能否启动{scopes[submitting]}</h2><progress className="ltx-track" aria-label="正在提交请求" /></div>
        : view.running && !view.current_run && !selected ? <h2>已有任务正在核实续接</h2>
        : visible ? <Round key={id} report={visible} resumed={view.resumed_at} running={live} past={!!selected} started={started} />
        : id ? !error && <p role="status">{live && latest && started === latest.id ? '你刚刚启动了' + scopes[latest.scope] : '正在读取轮次…'}</p>
        : <><div className="ltx-inline"><h2>当前没有任务在运行</h2><Badge>可执行</Badge></div>
          <p className="ltx-muted mt-2">选择上方任一窗口即可开始。</p>
          {latest && <p>旧版仅保留汇总 · 已替换 {latest.replaced} · 失败 {latest.failed} · 已跳过 {latest.skipped}</p>}</>}
    </section>
    <section className="ltx-card">
      <div className="ltx-between">
        <div><h3 className="text-xs font-semibold tracking-[0.22em] text-slate-500">最近替换历史</h3>
          <p className="ltx-muted mt-1">选择一条记录，在上方查看该轮任务和处理结果。</p></div>
        <span className="ltx-inline ltx-muted"><Clock3 size={16} />{history?.total ?? '—'} 次运行</span>
      </div>
      <div className="my-4 divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200">
        {historyError ? <div role="alert" className="ltx-banner ltx-rose">{historyError}<Button variant="outline" size="sm" onClick={readAgain}>重试</Button></div>
          : history?.page !== page ? <p className="p-4">正在读取历史…</p>
          : !history.items.length ? <p className="ltx-muted p-6 text-center">暂无运行记录。</p>
          : history.items.map(summary => {
            const { run } = summary
            const [label, tone] = statuses[run.status] ?? [run.status, 'slate']
            return <button key={run.id} disabled={!!submitting} aria-pressed={run.id === selected} onClick={() => switchTo(run.id)}
              className="flex w-full flex-col gap-2 px-4 py-3 text-left hover:bg-slate-50 aria-pressed:bg-sky-50 aria-pressed:shadow-[inset_3px_0_0_#0284c7] sm:flex-row sm:items-center sm:justify-between">
              <span className="ltx-inline"><Badge tone={tone}>{label}</Badge><b>{scopes[run.scope]}</b><span className="ltx-muted">{trigger(summary)}</span></span>
              <span className="ltx-muted text-xs">{stamp(run.started_at)} · 已替换 {run.replaced} · 失败 {run.failed} · 已跳过 {run.skipped}</span>
            </button>
          })}
      </div>
      <div className="ltx-between ltx-muted">
        <span>第 {page} / {pages} 页</span>
        <div className="ltx-inline">
          <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => changePage(page - 1)}>‹ 上一页</Button>
          <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => changePage(page + 1)}>下一页 ›</Button>
        </div>
      </div>
    </section>
  </>
}
