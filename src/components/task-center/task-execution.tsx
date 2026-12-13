import { useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, Check, ChevronDown, ChevronRight, CircleX, Clock3, Film, History, Link2, ListChecks, Loader2 } from 'lucide-react'

import { TaskLogPanel, type TaskLogPanelProps } from '@/components/operation-log/task-log-panel'
import { Button } from '@/components/ui/button'
import { aggregateTaskLogs, isTaskDelivering, sanitizeLogText } from '@/lib/task-log'
import { useAuth } from '@/lib/use-auth'
import { cn } from '@/lib/utils'
import type { OpenListTaskCenterDetail as Detail, OpenListTaskCenterLog, TaskDecision, TaskExecution } from '@/types/task-center'
import { Badge, Checks, Files, type CheckKey, type EvidenceTarget } from './task-evidence'
import { card, duration, elapsed, episodeLabel, magnetHint, tones, workTitle, type Tone } from './execution-format'

const statuses = {
  PENDING: '等待中', SUBMITTED: '已提交', DOWNLOADING: '下载中', ORGANIZING: '整理中',
  SUCCEEDED: '已完成', PARTIAL_SUCCESS: '部分完成', FAILED: '失败', INTERRUPTED: '已中断',
}
const products = { MOVIE: '电影入库', SERIES: '剧集入库', ANIME: '动漫入库', ADULT: 'Adult 批量入库' }
const sources: Record<string, string> = {
  MANUAL_MAGNET: '手动磁力', PROWLARR_RELEASE: '发布资源', PANSOU: '盘搜磁力',
  JAVDB_AUTOMATION: 'JAVDB 自动化', LTX: 'LTX 原位替换', AUTOBANGUMI: '动漫追更',
}
const phaseLabels = {
  IDENTITY_CONFIRM: '整理 · 媒体身份待确认', REPLACE_CONFIRM: '整理 · 替换待确认', MISSING_CONFIRM: '整理 · 缺集待确认',
  REVIEW: '整理 · 结果待核查', STOPPED: '整理 · 已停止', ORGANIZING: '整理文件', MOUNT: '入库 · CD2 挂载',
  STRM: '入库 · STRM 指针', EMBY: '入库 · Emby 收录', COMPLETE: '交付完成', REJECTED: '已停止整理',
}
const primary = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-50'
const outline = 'inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 hover:border-slate-500'
const source = (key: string) => sources[key] ?? sanitizeLogText(key)
const date = (time: string | null) => time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '未知'
const isFailure = (status: Detail['status']) => ['FAILED', 'PARTIAL_SUCCESS', 'INTERRUPTED'].includes(status)
const isCheck = (target: EvidenceTarget): target is CheckKey => ['identity', 'episodes', 'keep', 'extra'].includes(target)

function Side({ detail, status, tone }: { detail: Detail; status: string; tone: Tone }) {
  const attempts = detail.attempt_chain.attempts
  const published = detail.execution?.milestones.T4 != null && detail.execution.files.some(file => file.kind === 'VIDEO')
  const fields = [
    ['提交方式', source(detail.source_type)], ['发布标题', detail.release_title], ['索引器', detail.release_indexer],
    ['计划目录', detail.execution?.target_directory || '未记录'], ['整理结果', published ? `已发布 ${detail.execution?.files.filter(file => file.kind === 'VIDEO').length} 个正片文件` : detail.progress_summary],
    ['创建时间', date(detail.created_at)], ['更新时间', date(detail.updated_at)],
  ]
  return <>
    <section className={cn(card, 'space-y-2 p-3 sm:p-4')}>
      <h2 className="flex items-center gap-2 font-semibold"><History className="h-4 w-4" />任务尝试链</h2>
      {attempts.map((attempt, index) => {
        const current = detail.task_type === attempt.task_type && detail.id === attempt.id
        const parent = attempts.findIndex(item => item.task_type === attempt.retry_of_task_type && item.id === attempt.retry_of_task_id)
        const label = isTaskDelivering(attempt) ? '入库中' : statuses[attempt.status]
        const content = <>
          <div className="flex items-center justify-between"><b>第 {index + 1} 次</b>{current ? '查看中' : <ChevronRight className="h-4 w-4" />}</div>
          <div className="flex items-center justify-between gap-1">{source(attempt.source_type)}<Badge text={current ? status : label} tone={current ? tone : isFailure(attempt.status) ? 'bad' : attempt.status === 'SUCCEEDED' ? 'ok' : 'active'} /></div>
          <p className="text-slate-600">{date(attempt.created_at)}{parent >= 0 && ` · 来自第 ${parent + 1} 次`}</p>
        </>
        const key = `${attempt.task_type}:${attempt.id}`
        return current ? <div key={key} aria-current="page" className="space-y-1 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs">{content}</div>
          : <Link key={key} to={attempt.detail_path} className="block space-y-1 rounded-xl border border-slate-200 p-3 text-xs hover:border-blue-400">{content}</Link>
      }).reverse()}
    </section>
    <section className={cn(card, 'p-3 sm:p-4')}>
      <h2 className="flex items-center gap-2 font-semibold"><Link2 className="h-4 w-4" />本次来源</h2>
      <dl className="space-y-3 pt-4 text-xs leading-5">
        {fields.map(([label, value]) => value && <div key={label}><dt className="text-slate-600">{label}</dt><dd className="font-semibold">{sanitizeLogText(value)}</dd></div>)}
        <div><dt className="text-slate-600">磁力链接 · 已脱敏</dt><dd className="mt-1 break-all rounded-lg bg-slate-100 p-2 font-mono">{magnetHint(detail.execution?.magnet_hint)}</dd></div>
      </dl>
    </section>
  </>
}

type DecisionProps = {
  detail: Detail
  busy: TaskDecision | null
  decide: (action: TaskDecision, revision: number) => void
}

function Decisions({ detail, busy, decide }: DecisionProps) {
  const { user } = useAuth()
  const [expanded, setExpanded] = useState(detail.execution?.phase === 'MISSING_CONFIRM')
  const [accepted, setAccepted] = useState(false)
  const execution = detail.execution
  if (!execution || execution.revision == null || !user || (detail.task_type === 'ADULT' && user.role !== 'ADMIN')) return null
  const { actions, revision, phase, missing_episodes: missing, season } = execution
  const replacement = phase === 'REPLACE_CONFIRM' || phase === 'MISSING_CONFIRM'
  const movie = detail.product_type === 'MOVIE'
  const scope = movie ? '整部电影' : season == null ? '指定季' : `第 ${season} 季`
  const owner = user.id === detail.created_by_user_id
  const needsAck = phase === 'MISSING_CONFIRM'
  const confirm = needsAck ? 'CONFIRM_MISSING' : replacement ? 'CONFIRM_REPLACE' : 'CONFIRM_IDENTITY'
  const canChoose = owner && (actions.includes(confirm) || actions.includes('REJECT'))
  const recovery = actions.filter(action => action === 'RECHECK' || action === 'RESUME')
  if (!canChoose && !recovery.length) return null
  return <div className="mt-3 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
    {canChoose && <>
      <div className="flex items-center justify-between gap-2">
        <b>{sanitizeLogText(execution.message || (replacement ? `未确认前保留旧版 · ${scope}` : '请核对作品与季度后再继续'))}</b>
        <button type="button" aria-expanded={expanded} className={outline} onClick={() => setExpanded(!expanded)}>{needsAck ? '查看差异' : '查看并确认'}<ChevronDown className="h-4 w-4" /></button>
      </div>
      {expanded && <div className="space-y-2 border-t border-amber-200 pt-3">
        <b>{workTitle(sanitizeLogText(detail.title), season)} · {replacement ? scope : '媒体身份'}</b>
        {execution.target_directory && <p>{sanitizeLogText(execution.target_directory)}</p>}
        {replacement && <p>仅替换同盘{movie ? '整部电影' : '整季'}。未确认或选择保留旧版时，原文件不会移动。</p>}
        {missing.length > 0 && <p>替换后将缺少原有第 {missing.map(episodeLabel).join('、')} 集。</p>}
        {needsAck && <label className="flex min-h-11 cursor-pointer items-center gap-2"><input className="h-5 w-5 shrink-0 accent-slate-950" type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} />我接受替换后缺少上述 {missing.length} 集</label>}
        <div className="flex flex-wrap gap-2">
          {actions.includes('REJECT') && <Button type="button" className="min-h-11" variant="outline" disabled={!!busy} onClick={() => decide('REJECT', revision)}>{replacement ? '保留旧版' : '拒绝并停止'}</Button>}
          {actions.includes(confirm) && <button type="button" className={primary} disabled={!!busy || (needsAck && (!accepted || !missing.length))} onClick={() => decide(confirm, revision)}>{needsAck ? `仍要替换${scope}` : replacement && missing.length ? '下一步：核对缺集' : replacement ? `确认替换${scope}` : '确认媒体身份'}</button>}
        </div>
      </div>}
    </>}
    {recovery.length > 0 && <div className="flex flex-wrap items-center gap-2">
      {recovery.map(action => <button key={action} className={primary} type="button" disabled={!!busy} onClick={() => decide(action, revision)}>{action === 'RECHECK' ? '核查并继续' : '续接原任务'}</button>)}
    </div>}
    {busy && <p role="status">正在处理…</p>}
  </div>
}

function Progress({ detail, tone }: { detail: Detail; tone: Tone }) {
  const summary = aggregateTaskLogs(detail, detail.logs, !detail.logs_has_older && !detail.logs_has_newer)
  const m = detail.execution?.milestones
  const phase = detail.execution?.phase
  const stage = detail.status === 'SUCCEEDED' ? 'succeeded' : !phase ? summary.currentStage
    : ['STRM', 'MOUNT', 'EMBY', 'COMPLETE'].includes(phase) ? 'delivery' : 'organizing'
  const times = [['T0', 'T1'], ['T1', 'T2'], ['T2', 'T4'], ['T4', 'T8']]
  return <ol className="mt-4 grid grid-cols-5 border-t border-slate-100 pt-3" aria-label="五阶段进度">
    {summary.stages.map((entry, index) => {
      const current = entry.key === stage
      const measured = times[index] && elapsed(m, times[index][0], times[index][1])
      const passed = entry.completed || measured != null
      const Icon = passed ? Check : tone === 'bad' ? CircleX : tone === 'warn' ? AlertTriangle : Loader2
      return <li key={entry.key} aria-current={current ? 'step' : undefined} className="relative flex min-w-0 flex-col items-center gap-1 text-center text-xs">
        {index < 4 && <div className={cn('absolute left-1/2 top-3.5 w-full border-t-2', passed ? 'border-emerald-300' : 'border-slate-200')} />}
        <span className={cn('relative flex h-7 w-7 items-center justify-center rounded-full border ring-4 ring-white', passed ? tones.ok : current ? tones[tone] : tones.neutral)}>
          {passed || current ? <Icon className="h-4 w-4" /> : index + 1}
        </span>
        <b className="mt-0.5">{['创建', '下载', '整理', '入库', '完成'][index]}</b>
        <span className="text-slate-600">{entry.key === 'succeeded' && passed ? '已完成' : measured != null || entry.durationMs != null ? duration(measured ?? entry.durationMs) : entry.message === '尚未开始' && !current ? '未开始' : '未知'}</span>
      </li>
    })}
  </ol>
}

function logTarget(log: OpenListTaskCenterLog): EvidenceTarget | null {
  const text = `${log.stage} ${log.message}`
  if (/缺集|集号|episodes|missing_confirm/i.test(text)) return 'episodes'
  if (/身份|季度|作品|identity/i.test(text)) return 'identity'
  if (/清理|无关|extra/i.test(text)) return 'extra'
  if (/筛选|字幕|保留正片|keep/i.test(text)) return 'keep'
  if (/emby|收录/i.test(text)) return 'emby'
  if (/strm|指针/i.test(text)) return 'strm'
  if (/挂载|mount/i.test(text)) return 'mount'
  return /移动|命名|整理计划/.test(text) ? 'VIDEO' : null
}

function focusTarget(execution: TaskExecution): EvidenceTarget {
  switch (execution.phase) {
    case 'MISSING_CONFIRM': return 'episodes'
    case 'IDENTITY_CONFIRM': return 'identity'
    case 'STRM': return 'strm'
    case 'EMBY': return 'emby'
    case 'MOUNT': return 'mount'
    case 'STOPPED': return execution.checks.find(check => check.result === 'CONFLICT')?.key ?? 'identity'
    default: return 'VIDEO'
  }
}

export function TaskExecutionView({ detail, busy, decide, logProps, notice, children }: DecisionProps & {
  logProps: TaskLogPanelProps
  notice: ReactNode
  children: ReactNode
}) {
  const { user } = useAuth()
  const [tab, setTab] = useState(0)
  const [target, setTarget] = useState<EvidenceTarget>('identity')
  const [showSide, setShowSide] = useState(false)
  const [brokenPoster, setBrokenPoster] = useState<string | null>(null)
  const panel = useRef<HTMLElement>(null)
  const execution = detail.execution
  const phase = execution?.phase
  const waiting = phase?.endsWith('_CONFIRM')
  const deliveryFailed = detail.stage === 'delivery_failed'
  const rejected = phase === 'REJECTED'
  const failed = !rejected && (deliveryFailed || isFailure(detail.status) || phase === 'STOPPED')
  const tone: Tone = rejected ? 'neutral' : failed ? 'bad' : waiting || phase === 'REVIEW' ? 'warn' : detail.status === 'SUCCEEDED' ? 'ok' : 'active'
  const status = rejected ? '已拒绝' : deliveryFailed ? '交付失败' : waiting ? '待确认' : phase === 'REVIEW' ? '待核查' : isTaskDelivering(detail, detail.logs) || (detail.is_active && ['STRM', 'MOUNT', 'EMBY'].includes(phase ?? '')) ? '入库中' : statuses[detail.status]
  const videos = execution?.files.filter(file => file.kind === 'VIDEO') ?? []
  const strm = videos.filter(file => file.strm === 'VERIFIED').length
  const emby = videos.filter(file => file.emby === 'VERIFIED').length
  const hasDelivery = videos.some(file => [file.emby, file.strm].some(state => state && state !== 'UNKNOWN'))
  const choosing = waiting && user?.id === detail.created_by_user_id && !!execution?.actions.length
  const showMessage = !choosing && (failed || waiting || phase === 'REVIEW' || !hasDelivery)
  const message = [execution?.message, detail.error_message, detail.pending_explanation].filter((value, index, all) => value && all.indexOf(value) === index).join(' · ') || (failed && detail.last_warning_or_error_log?.message)
  const headline = phase === 'EMBY' && !failed && hasDelivery ? `Emby 已收录 ${emby} / ${videos.length}` : phase ? phaseLabels[phase] : detail.progress_summary
  const attempts = detail.attempt_chain.attempts
  const number = attempts.findIndex(item => item.task_type === detail.task_type && item.id === detail.id) + 1
  const attemptLabel = number ? `第 ${number} 次尝试` : '任务来源'
  const title = workTitle(sanitizeLogText(detail.title), execution?.season)
  const poster = execution?.poster_url
  const total = elapsed(execution?.milestones, 'T0', 'T8') ?? (detail.created_at && detail.finished_at ? Date.parse(detail.finished_at) - Date.parse(detail.created_at) : null)
  const runtime = detail.is_active && detail.created_at ? Date.now() - Date.parse(detail.created_at) : total
  const view = (destination: EvidenceTarget) => {
    setTab(isCheck(destination) ? 1 : 2)
    setTarget(destination)
    window.requestAnimationFrame(() => {
      panel.current?.scrollIntoView({ block: 'start' })
      panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({ preventScroll: true })
    })
  }
  const tabs = <div className="flex gap-2 sm:gap-4">{['执行日志', '核验依据', '文件明细'].map((label, index) => <button type="button" key={label} aria-pressed={tab === index} className="min-h-12 border-b-2 border-transparent text-xs font-semibold text-slate-600 aria-pressed:border-blue-800 aria-pressed:text-slate-950 sm:text-sm" onClick={() => setTab(index)}>{label}</button>)}</div>
  const side = <Side detail={detail} status={status} tone={tone} />
  const locate = (log: OpenListTaskCenterLog) => {
    const destination = logTarget(log)
    if (!destination || !(isCheck(destination) ? execution?.checks.length : execution?.files.length)) return null
    return <button type="button" onClick={() => view(destination)} className="inline-flex min-h-11 shrink-0 items-center text-xs font-semibold text-blue-700">{isCheck(destination) ? '依据' : '文件'}<ChevronRight className="h-3.5 w-3.5" /></button>
  }
  return <div className="mx-auto max-w-6xl space-y-3 text-sm text-slate-900 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
      <Link to={detail.source_type === 'LTX' ? '/tasks?source=LTX' : '/tasks'} className="flex min-h-11 items-center gap-1 hover:text-blue-700"><ListChecks className="h-4 w-4" />任务中心<ChevronRight className="h-3 w-3" />磁力入库<ChevronRight className="h-3 w-3" /><b>任务详情</b></Link>
      <button type="button" aria-expanded={showSide} className="flex min-h-11 items-center gap-1 lg:hidden" onClick={() => setShowSide(!showSide)}><History className="h-4 w-4" />{attemptLabel}<ChevronDown className="h-3 w-3" /></button>
      <span className="hidden lg:block">{date(detail.created_at)} · {attemptLabel}</span>
    </header>
    {showSide && <aside className="space-y-3 lg:hidden">{side}</aside>}
    <section className={cn(card, 'p-3 sm:p-5')}>
      <div className="flex items-center gap-3 sm:gap-5">
        {poster && brokenPoster !== poster ? <img src={poster} alt={`${title}竖版海报`} className="h-[78px] w-[52px] shrink-0 rounded-lg object-cover shadow-md sm:h-[102px] sm:w-[68px]" onError={() => setBrokenPoster(poster)} />
          : <div aria-label="暂无封面" className="flex h-[78px] w-[52px] shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-500 sm:h-[102px] sm:w-[68px]"><Film /></div>}
        <div className="min-w-0 flex-1 space-y-1.5">
          <h1 className="text-xl font-bold tracking-tight sm:text-3xl">{title}{execution?.season != null && <span className="ml-2 inline-block text-xs text-slate-600 sm:text-base">第 {execution.season} 季</span>}</h1>
          <p className="text-xs leading-5 text-slate-600">{[products[detail.product_type], source(detail.source_type), detail.quality_tag, ...detail.resolution_tags].filter(Boolean).map(item => sanitizeLogText(item!)).join(' · ')}</p>
          <div aria-live="polite" className="flex flex-wrap items-center gap-2 text-xs sm:text-sm"><Badge tone={tone} text={status} /><b>{sanitizeLogText(headline || '')}</b></div>
        </div>
        <div className="hidden border-l border-slate-200 pl-4 sm:block"><span className="flex items-center gap-1 text-xs text-slate-600"><Clock3 className="h-4 w-4" />{detail.is_active ? '已用时' : '总用时'}</span><b className="text-lg">{duration(runtime)}</b></div>
      </div>
      <Progress detail={detail} tone={tone} />
      {showMessage && (message || failed || waiting || phase === 'REVIEW') && <div className={cn('mt-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs leading-5 sm:text-sm', tones[tone])}>
        <span className="min-w-[50%] flex-1 font-medium">{sanitizeLogText(message || detail.progress_summary || '未记录原因')}</span>
        {execution && (execution.files.length || execution.checks.length) ? <button type="button" className={outline} onClick={() => view(focusTarget(execution))}>{failed || phase === 'REVIEW' ? '定位问题' : isCheck(focusTarget(execution)) ? '查看依据' : '查看文件'}<ChevronRight className="h-4 w-4" /></button> : null}
      </div>}
      {execution && <Decisions key={`${detail.task_type}:${detail.id}:${execution.phase}:${execution.revision}`} detail={detail} busy={busy} decide={decide} />}
      {choosing && execution && <button type="button" className="mt-1 min-h-11 text-xs font-semibold text-blue-700" onClick={() => view(focusTarget(execution))}>{isCheck(focusTarget(execution)) ? '查看核验依据' : '查看文件明细'} ›</button>}
      {notice}
      {hasDelivery && <button type="button" onClick={() => view(phase === 'STRM' ? 'strm' : 'emby')} className="mt-3 flex min-h-11 w-full items-center gap-2 rounded-xl border border-blue-100 bg-blue-50 px-3 text-xs font-semibold text-blue-900">
        STRM {strm}/{videos.length}<span className="h-1.5 flex-1 overflow-hidden rounded-full bg-blue-100"><span className="block h-full bg-blue-500" style={{ width: `${100 * emby / videos.length}%` }} /></span>Emby {emby}/{videos.length}<ChevronRight className="h-4 w-4" />
      </button>}
    </section>
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_30%]">
      <div className="min-w-0 space-y-3">
        <section ref={panel} className={cn(card, 'scroll-mt-20')}>
          {tab === 0 ? <TaskLogPanel {...logProps} tabs={tabs} locate={locate} /> : <>
            <div className="border-b border-slate-200 px-2 sm:px-4">{tabs}</div>
            {tab === 1 ? <Checks key={target} checks={execution?.checks ?? []} target={isCheck(target) ? target : 'identity'} navigate={view} /> : <Files key={target} execution={execution} target={target} />}
          </>}
        </section>
        {children}
      </div>
      <aside className="hidden space-y-3 lg:block">{side}</aside>
    </div>
  </div>
}
