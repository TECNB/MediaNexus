import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import {
  getLtxReplacement, getLtxRunItems, saveLtxReplacement, startLtxReplacement,
  type LtxReplacementView, type LtxRun, type LtxOutcome, type LtxSkipReason, type LtxItemsPage,
} from '@/lib/api/ltx-replacement'
import { AutomationNavigation } from './navigation'
import './ltx.css'

const tabs: { value: LtxOutcome; label: string; count: 'replaced' | 'failed' | 'skipped' }[] = [
  { value: 'REPLACED', label: '已替换', count: 'replaced' },
  { value: 'FAILED', label: '失败项', count: 'failed' },
  { value: 'SKIPPED', label: '已跳过', count: 'skipped' },
]
const reasons: { value: LtxSkipReason; label: string }[] = [
  { value: 'NO_LTX_SOURCE', label: '暂无单文件 LTX 源' },
  { value: 'ALREADY_LTX', label: '已是 LTX 版本' },
  { value: 'STRM_COUNT', label: 'STRM 数量异常' },
  { value: 'OTHER_SKIP', label: '其他条件跳过' },
]
const statuses: Record<string, { label: string; tone: string }> = {
  PENDING: { label: '等待中', tone: 'sky' }, SUBMITTED: { label: '已提交', tone: 'sky' },
  DOWNLOADING: { label: '下载中', tone: 'sky' }, ORGANIZING: { label: '整理中', tone: 'sky' },
  SUCCEEDED: { label: '已完成', tone: 'emerald' }, PARTIAL_SUCCESS: { label: '部分完成', tone: 'amber' },
  FAILED: { label: '失败', tone: 'rose' }, INTERRUPTED: { label: '已中断', tone: 'rose' },
}
function Badge({ children, tone = 'slate' }: { children: ReactNode; tone?: string }) {
  return <span className={`ltx-badge ltx-${tone}`}>{children}</span>
}
function dayError(daily: string, weekly: string) {
  if (!/^\d+$/.test(daily.trim()) || !/^\d+$/.test(weekly.trim()) || Number(daily) < 1 || Number(daily) > 365 || Number(weekly) < 1 || Number(weekly) > 365) return '天数必须是 1 到 365 之间的整数。'
  return Number(weekly) < Number(daily) ? '每周补看天数不能小于每日回看天数。' : ''
}
function formatTime(value: string | null) {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false })
}
function duration(run: LtxRun) {
  if (!run.finished_at) return '—'
  const seconds = Math.round((Date.parse(run.finished_at) - Date.parse(run.started_at)) / 1000)
  if (!Number.isFinite(seconds) || seconds < 0) return '—'
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}
function EmptyResults({ run, outcome, filtered }: { run: LtxRun; outcome: LtxOutcome; filtered: boolean }) {
  if (filtered) return <div className="ltx-empty">当前搜索或筛选条件下没有匹配记录。</div>
  if (outcome === 'REPLACED') return <div className="ltx-empty"><strong>本轮没有新替换的作品</strong><p>{run.failed ? `本轮有 ${run.failed} 项失败，请切换到「失败项」前往任务中心排查。` : `本轮共检查 ${run.skipped} 项，均已按规则跳过。可切换到「已跳过」按原因分页查看全部明细。`}</p></div>
  if (outcome === 'FAILED') return <div className="ltx-empty"><strong className="text-emerald-700">本轮无失败项</strong><p>所有任务均正常完成或按规则跳过。</p></div>
  return <div className="ltx-empty">本轮没有跳过项。</div>
}

function RunResults({ run, running }: { run: LtxRun; running: boolean }) {
  const [query, setQuery] = useState<{ outcome: LtxOutcome; reason: LtxSkipReason | ''; q: string; page: number; pageSize: number }>({ outcome: 'REPLACED', reason: '', q: '', page: 1, pageSize: 10 })
  const [search, setSearch] = useState('')
  const [data, setData] = useState<LtxItemsPage | null>(null)
  const [reasonCounts, setReasonCounts] = useState<Record<string, number> | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [retry, setRetry] = useState(0)
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([])
  useEffect(() => {
    const timer = window.setTimeout(() => setQuery(current => current.q === search.trim() ? current : { ...current, q: search.trim(), page: 1 }), 300)
    return () => window.clearTimeout(timer)
  }, [search])
  useEffect(() => {
    if (!run.details_available) return
    const controller = new AbortController()
    setLoading(true)
    setData(null)
    setError('')
    void getLtxRunItems(run.id, {
      outcome: query.outcome, reason_code: query.outcome === 'SKIPPED' ? query.reason || undefined : undefined,
      q: query.q || undefined, page: query.page, page_size: query.pageSize,
    }, controller.signal).then(next => {
      if (!controller.signal.aborted) { setData(next); setReasonCounts(next.reason_counts); setLoading(false) }
    }).catch(failure => {
      if (!controller.signal.aborted) { setError(failure instanceof Error ? failure.message : '明细读取失败'); setLoading(false) }
    })
    return () => controller.abort()
  }, [run.id, run.details_available, run.status, run.finished_at, run.replaced, run.skipped, run.failed, running, query, retry])

  function selectTab(outcome: LtxOutcome) {
    setQuery(current => ({ ...current, outcome, reason: '', page: 1 }))
  }
  const total = run.replaced + run.failed + run.skipped
  const status = run.status === 'SUCCEEDED' && run.failed > 0 ? statuses.PARTIAL_SUCCESS : statuses[run.status] ?? { label: `未识别状态 (${run.status})`, tone: 'amber' }
  const page = data?.page ?? query.page
  const pageSize = data?.page_size ?? query.pageSize
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / pageSize))
  return <section className="ltx-card" aria-label={running ? '上一轮执行归档' : '最近一轮执行结果'}>
    <div className="ltx-between">
      <div className="min-w-0">
        <div className="ltx-inline"><h2>{running ? '上一轮执行归档' : '最近一轮执行结果'}</h2><Badge>{run.scope === 'WEEKLY' ? '每周补看' : '每日窗口'}</Badge><Badge tone={status.tone}>{status.label}</Badge></div>
        <p className="ltx-muted ltx-small mt-1">{formatTime(run.started_at)} — {formatTime(run.finished_at)}（耗时 {duration(run)} · 共处理 {total} 项）</p>
      </div>
      <div className="ltx-inline ltx-counts">{tabs.map(tab => <button type="button" key={tab.value} disabled={!run.details_available} onClick={() => selectTab(tab.value)} aria-pressed={query.outcome === tab.value}>{tab.label} <strong className={run[tab.count] > 0 ? tab.value === 'REPLACED' ? 'text-emerald-700' : tab.value === 'FAILED' ? 'text-rose-700' : '' : ''}>{run[tab.count]}</strong></button>)}</div>
    </div>
    <div className="ltx-composition" aria-hidden="true"><span style={{ width: `${total ? run.replaced / total * 100 : 0}%`, background: '#10b981' }} /><span style={{ width: `${total ? run.failed / total * 100 : 0}%`, background: '#e11d48' }} /><span style={{ width: `${total ? run.skipped / total * 100 : 0}%`, background: '#cbd5e1' }} /></div>
    {run.failed > 0 && <p className="ltx-banner ltx-amber mt-3">本轮存在 {run.failed} 项失败或中断记录，可在「失败项」中查看并前往任务中心排查。</p>}
    {!run.details_available ? <div className="ltx-empty mt-4"><strong>历史轮次仅保留汇总，结构化明细不可用</strong><p>该轮次无法分页查看；后续新轮次将提供完整明细。</p></div> : <>
      <div className="ltx-between mt-4">
        <div className="ltx-tabs" role="tablist" aria-label="按结果状态切换">{tabs.map((tab, index) => <button type="button" key={tab.value} role="tab" id={`ltx-tab-${tab.value}`} aria-selected={query.outcome === tab.value} aria-controls="ltx-result-panel" tabIndex={query.outcome === tab.value ? 0 : -1} ref={node => { tabRefs.current[index] = node }} className={`ltx-tab ltx-tab-${tab.value.toLowerCase()} ${query.outcome === tab.value ? 'active' : ''}`} onClick={() => selectTab(tab.value)} onKeyDown={event => {
          const next = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : event.key === 'ArrowRight' ? (index + 1) % 3 : event.key === 'ArrowLeft' ? (index + 2) % 3 : null
          if (next !== null) { event.preventDefault(); selectTab(tabs[next].value); tabRefs.current[next]?.focus() }
        }}>{tab.label}<span className={run[tab.count] > 0 ? 'has-val' : ''}>{run[tab.count]}</span></button>)}</div>
        <form role="search" className="ltx-search" onSubmit={event => { event.preventDefault(); setQuery(current => ({ ...current, q: search.trim(), page: 1 })) }}>
          <input type="search" aria-label="在当前标签页中搜索" value={search} placeholder="在当前标签页中搜索…" onChange={event => { setSearch(event.target.value); if (!event.target.value) setQuery(current => ({ ...current, q: '', page: 1 })) }} />
        </form>
      </div>
      {query.outcome === 'SKIPPED' && <div className="ltx-chips" aria-label="按跳过原因细分">
        <button type="button" aria-pressed={!query.reason} className={!query.reason ? 'active' : ''} onClick={() => setQuery(current => ({ ...current, reason: '', page: 1 }))}>全部跳过 <span>{run.skipped}</span></button>
        {reasons.map(reason => <button type="button" key={reason.value} aria-pressed={query.reason === reason.value} className={query.reason === reason.value ? 'active' : ''} onClick={() => setQuery(current => ({ ...current, reason: reason.value, page: 1 }))}>{reason.label} <span>{reasonCounts ? reasonCounts[reason.value] ?? 0 : '—'}</span></button>)}
      </div>}
      <div id="ltx-result-panel" role="tabpanel" aria-labelledby={`ltx-tab-${query.outcome}`} aria-busy={loading} tabIndex={0} className="mt-3">
        {loading ? <div className="ltx-empty" role="status">正在读取本轮明细…</div> : error ? <div className="ltx-banner ltx-rose" role="alert"><span>{error}</span><Button size="sm" variant="outline" onClick={() => setRetry(value => value + 1)}>重新读取明细</Button></div> : data && <>
          <div className="ltx-items">{data.items.length === 0 ? <EmptyResults run={run} outcome={query.outcome} filtered={!!query.q || !!query.reason} /> : data.items.map((item, index) => <article key={item.id} className={`ltx-item ltx-row-${item.outcome.toLowerCase()}`} style={{ animationDelay: `${Math.min(index, 5) * 24}ms` }}>
            <div className="min-w-0 flex-1"><div className="ltx-inline"><Badge><span className="font-mono font-medium">{item.date_dir}</span></Badge><strong className="ltx-folder font-mono">{item.folder}</strong>{item.is_temp && <Badge>临时目录</Badge>}{item.task_status ? <Badge tone={statuses[item.task_status]?.tone ?? 'amber'}>任务：{statuses[item.task_status]?.label ?? `未识别状态 (${item.task_status})`}</Badge> : item.outcome === 'FAILED' && !item.task_id ? <Badge tone="rose">前置检查失败</Badge> : <Badge>{item.reason_label}</Badge>}</div><p className="ltx-small ltx-muted mt-1">{item.reason_label} · {item.detail}</p></div>
            {item.detail_path ? <Link className="ltx-task-link" to={item.detail_path}>任务详情 →</Link> : item.task_id ? <span className="ltx-small ltx-muted">任务详情暂不可用</span> : item.outcome === 'FAILED' ? <span className="ltx-small ltx-muted">未进入任务中心</span> : null}
          </article>)}</div>
          <div className="ltx-pager"><span>{data.total === 0 ? '共 0 条' : `第 ${(page - 1) * pageSize + 1}–${Math.min((page - 1) * pageSize + data.items.length, data.total)} 条，共 ${data.total} 条（全量保留，无截断）`}</span><div className="ltx-inline">
            <select aria-label="每页条数" value={query.pageSize} onChange={event => setQuery(current => ({ ...current, pageSize: Number(event.target.value), page: 1 }))}>{[10, 20, 50].map(size => <option key={size} value={size}>{size} 条/页</option>)}</select>
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setQuery(current => ({ ...current, page: page - 1 }))}>上一页</Button><span>{page} / {pages}</span><Button size="sm" variant="outline" disabled={page >= pages} onClick={() => setQuery(current => ({ ...current, page: page + 1 }))}>下一页</Button>
          </div></div>
        </>}
      </div>
    </>}
  </section>
}

export function LtxReplacementPage() {
  const [view, setView] = useState<LtxReplacementView | null>(null)
  const [draft, setDraft] = useState({ daily: '', weekly: '', enabled: false })
  const [drawer, setDrawer] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState<'save' | 'DAILY' | 'WEEKLY' | ''>('')
  const [uncertain, setUncertain] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const initialized = useRef(false)
  const busy = useRef(false)
  const readController = useRef<AbortController | null>(null)
  const actionController = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; actionController.current?.abort() } }, [])
  useEffect(() => {
    const controller = new AbortController()
    readController.current = controller
    let pollRunning = false
    let timer = 0
    async function load() {
      if (controller.signal.aborted) return
      try {
        const next = await getLtxReplacement(controller.signal)
        if (controller.signal.aborted) return
        pollRunning = next.running
        setView(next)
        setLoading(false)
        setUncertain(false)
        setError('')
        if (!initialized.current) { initialized.current = true; setDraft({ daily: String(next.daily_days), weekly: String(next.weekly_days), enabled: next.enabled }) }
        if (next.running) timer = window.setTimeout(load, 3000)
      } catch (failure) {
        if (!controller.signal.aborted) {
          setLoading(false)
          setError(failure instanceof Error ? failure.message : '读取失败')
          // Read failures may retry polling; writes are never replayed.
          if (pollRunning) timer = window.setTimeout(load, 3000)
        }
      }
    }
    void load()
    return () => { controller.abort(); window.clearTimeout(timer) }
    // Only explicit reconciliation and completed mutations create a new read generation.
  }, [refresh])
  const invalid = dayError(draft.daily, draft.weekly)
  const dirty = !!view && (draft.daily.trim() !== String(view.daily_days) || draft.weekly.trim() !== String(view.weekly_days) || draft.enabled !== view.enabled)
  function resetDraft() {
    if (view) setDraft({ daily: String(view.daily_days), weekly: String(view.weekly_days), enabled: view.enabled })
  }
  async function mutate(action: 'save' | 'DAILY' | 'WEEKLY') {
    if (!view || busy.current || (action !== 'save' && (view.running || uncertain)) || (action === 'save' && (invalid || !dirty))) return
    busy.current = true
    readController.current?.abort()
    const controller = new AbortController()
    actionController.current = controller
    setWorking(action)
    setError('')
    setNotice('')
    try {
      const next = action === 'save'
        ? await saveLtxReplacement({ enabled: draft.enabled, daily_days: Number(draft.daily), weekly_days: Number(draft.weekly) }, controller.signal)
        : await startLtxReplacement(action, controller.signal)
      if (!mounted.current || controller.signal.aborted) return
      setView(next)
      if (action === 'save') {
        setDraft({ daily: String(next.daily_days), weekly: String(next.weekly_days), enabled: next.enabled })
        setNotice(next.enabled ? '设置已保存（定时已开启：每日 03:40 / 每周一 04:40 北京时间）。' : '设置已保存（定时处于关闭状态，仅手动运行生效）。')
      } else setNotice('已按服务端已保存配置异步启动。触发下载的单项将同步写入任务中心。')
      setRefresh(value => value + 1)
    } catch (failure) {
      if (!mounted.current || controller.signal.aborted) return
      setError(`${failure instanceof Error ? failure.message : '请求失败'}${action !== 'save' ? '；启动结果尚未确认，请先重新读取状态，勿重复提交。' : ''}`)
      if (action !== 'save') setUncertain(true)
    } finally {
      busy.current = false
      if (mounted.current) setWorking('')
    }
  }
  return <PageContainer title="LTX 原位替换" description="在原来的 STRM 路径上换入单文件 LTX。不改云盘文件名，不发送 Emby 删除请求。" actions={<Link className="ltx-task-link" to="/tasks?source=LTX">前往任务中心查看 LTX 任务 →</Link>}>
    <AutomationNavigation active="ltx" />
    <div className="ltx-page">
      {!view ? <section className="ltx-card">{loading ? <p role="status" className="ltx-muted">正在读取 LTX 替换配置与状态…</p> : <div className="ltx-banner ltx-rose" role="alert"><div><strong>无法读取 LTX 替换配置与状态</strong><p className="mt-2">{error}</p><p className="ltx-small mt-2">未取得服务端配置前，不展示默认值，也不允许发起写操作。</p><Button className="mt-3" size="sm" variant="outline" onClick={() => { setLoading(true); setRefresh(value => value + 1) }}>重新读取（只读）</Button></div></div>}</section> : <>
        <section className="ltx-card">
          <div className="ltx-between"><div className="ltx-inline"><Badge tone={view.enabled ? 'emerald' : 'slate'}>{view.enabled ? '定时已开启' : '定时未开启'}</Badge><div className="text-sm"><strong>每日近 {view.daily_days} 天</strong><span className="ltx-muted"> · </span><strong>每周补 {view.daily_days === view.weekly_days ? '空窗口' : `${view.daily_days}–${view.weekly_days} 天`}</strong><span className="ltx-small ltx-muted ml-2">定时 03:40 / 周一 04:40（北京时间）</span></div></div>
            <div className="ltx-inline"><Button size="sm" variant="outline" aria-expanded={drawer || dirty} aria-controls="ltx-policy" onClick={() => setDrawer(value => !value)}>{drawer || dirty ? '收起策略设置' : '调整策略设置'}{dirty ? ' · 未保存' : ''}</Button><Button size="sm" disabled={!!working || view.running || uncertain} onClick={() => void mutate('DAILY')}>{working === 'DAILY' ? '启动中…' : '执行每日窗口'}</Button><Button size="sm" variant="outline" disabled={!!working || view.running || uncertain} onClick={() => void mutate('WEEKLY')}>{working === 'WEEKLY' ? '启动中…' : '执行每周补看'}</Button></div>
          </div>
          {(drawer || dirty) && <form id="ltx-policy" className="ltx-policy" onSubmit={event => { event.preventDefault(); void mutate('save') }}>
            <fieldset disabled={!!working} className="ltx-policy-fields"><label className="ltx-day">每日回看（天）<input inputMode="numeric" aria-describedby="ltx-day-hint" aria-invalid={!!invalid} value={draft.daily} onChange={event => setDraft(current => ({ ...current, daily: event.target.value }))} /></label><label className="ltx-day">每周补看（天）<input inputMode="numeric" aria-describedby="ltx-day-hint" aria-invalid={!!invalid} value={draft.weekly} onChange={event => setDraft(current => ({ ...current, weekly: event.target.value }))} /></label>
              <label className="ltx-switch-wrap"><button type="button" role="switch" aria-label="启用定时任务" aria-checked={draft.enabled} className="ltx-switch" onClick={() => setDraft(current => ({ ...current, enabled: !current.enabled }))}><span /></button><span>启用定时任务</span></label>
              <div className="ltx-inline sm:ml-auto">{dirty && <Button size="sm" variant="ghost" type="button" onClick={resetDraft}>放弃修改</Button>}<Button size="sm" type="submit" disabled={!!invalid || !dirty || !!working}>{working === 'save' ? '保存中…' : '保存设置'}</Button></div>
            </fieldset>
            <p id="ltx-day-hint" className="ltx-small ltx-muted mt-2">按 Adult/JAV 月.日目录计算（非 Emby 入库日）；手动执行始终使用服务端已保存配置。</p>
            {!invalid && Number(draft.daily) === Number(draft.weekly) && <p className="ltx-banner ltx-amber mt-2">每日与每周天数相等时，每周补看窗口为空。</p>}
            {invalid && <p className="ltx-banner ltx-rose mt-2" role="alert">{invalid}</p>}
          </form>}
          {error && <div className="ltx-banner ltx-rose mt-3" role="alert"><span>{error}</span><Button size="sm" variant="outline" disabled={!!working} onClick={() => setRefresh(value => value + 1)}>重新读取状态（只读）</Button></div>}
          {notice && <p className="ltx-banner ltx-slate mt-3" role="status">{notice}</p>}
        </section>
        {view.running && <div className="ltx-banner ltx-sky ltx-running" role="status"><span className="ltx-live-dot" /><div className="min-w-0 flex-1"><strong>后台有一轮 LTX 替换正在执行中</strong><p className="ltx-small mt-1">页面每 3 秒自动同步；触发离线下载的单项会同步出现在「任务中心」。{view.last_run ? '下方展示的是上一轮已完成的结果，本轮结束后将自动刷新。' : '尚无历史完成记录，本轮结束后将在此展示。'}</p>{view.current_run && <p className="ltx-small mt-1">当前轮次：{view.current_run.scope === 'WEEKLY' ? '每周补看' : '每日窗口'} · {statuses[view.current_run.status]?.label ?? view.current_run.status} · 开始于 {formatTime(view.current_run.started_at)}</p>}</div><Link className="ltx-task-link" to="/tasks?source=LTX">前往任务中心 →</Link></div>}
        {view.last_run ? <RunResults key={view.last_run.id} run={view.last_run} running={view.running} /> : <section className="ltx-card"><div className="ltx-empty"><strong>还没有已完成的替换记录</strong><p>{view.running ? '当前轮次结束后将在此展示结果。' : '点击上方「执行每日窗口」即可立即运行，或展开策略设置开启定时。'}</p></div></section>}
      </>}
    </div>
  </PageContainer>
}
