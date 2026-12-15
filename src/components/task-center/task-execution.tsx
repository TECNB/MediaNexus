import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ChevronLeft, ChevronDown, ChevronRight, Clock3, Film, History, Link2, ListChecks } from 'lucide-react'

import { TaskStock } from '@/components/resources/season-stock'
import { autoFiles } from './organization-motion'
import { DeliveryMeters } from './organization-motion-view'
import { SubtitleFollowup } from './subtitle-followup'
import { TaskProgress } from './task-progress'
import { TaskLogPanel, type TaskLogPanelProps } from '@/components/operation-log/task-log-panel'
import { aggregateTaskLogs, sanitizeLogText } from '@/lib/task-log'
import { presentation, sourceLabel as source } from './task-display'
import { useElapsedNow } from '@/lib/use-elapsed-time'
import { cn } from '@/lib/utils'
import type { OpenListTaskCenterDetail as Detail, OpenListTaskCenterLog, TaskDecision, TaskExecution } from '@/types/task-center'
import { Badge, Checks, Files, type CheckKey, type EvidenceTarget } from './task-evidence'
import { card, duration, elapsed, magnetHint, tones, workTitle, type Tone } from './execution-format'

const products = { MOVIE: '电影入库', SERIES: '剧集入库', ANIME: '动漫入库', ADULT: 'Adult 批量入库' }
const phaseLabels = {
  IDENTITY_CONFIRM: '整理 · 媒体身份待确认', REPLACE_CONFIRM: '整理 · 替换待确认', MISSING_CONFIRM: '整理 · 缺集待确认',
  REVIEW: '整理 · 结果待核查', STOPPED: '整理 · 整理受阻', ORGANIZING: '整理文件', MOUNT: '入库 · CD2 挂载',
  STRM: '入库 · STRM 指针', EMBY: '入库 · Emby 收录', COMPLETE: '交付完成', REJECTED: '已停止整理',
}
const primary = 'inline-flex min-h-11 items-center justify-center gap-1 rounded-lg bg-slate-900 px-3 text-xs font-semibold text-white disabled:opacity-50'
const outline = 'inline-flex min-h-11 shrink-0 items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 text-xs font-semibold text-slate-900 hover:border-slate-500'
const date = (time: string | null) => time && Number.isFinite(Date.parse(time)) ? new Date(time).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '未知'
const isCheck = (target: EvidenceTarget): target is CheckKey => ['identity', 'episodes', 'keep', 'extra'].includes(target)

function Side({ detail }: { detail: Detail }) {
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
        const { label, tone } = presentation(current ? detail.display : attempt.display)
        const content = <>
          <div className="flex items-center justify-between"><b>第 {index + 1} 次</b>{current ? '查看中' : <ChevronRight className="h-4 w-4" />}</div>
          <div className="flex items-center justify-between gap-1">{source(attempt.source_type)}<Badge text={label} tone={tone} /></div>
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
  const [expanded, setExpanded] = useState(false)
  const execution = detail.execution
  if (!execution || execution.revision == null) return null
  const { actions, revision, phase, missing_episodes: missing, season } = execution
  const replacement = phase === 'REPLACE_CONFIRM' || phase === 'MISSING_CONFIRM'
  const movie = detail.product_type === 'MOVIE'
  const scope = movie ? '整部电影' : season == null ? '指定季' : `第 ${season} 季`
  const needsAck = phase === 'MISSING_CONFIRM'
  const confirm = needsAck ? 'CONFIRM_MISSING' : replacement ? 'CONFIRM_REPLACE' : 'CONFIRM_IDENTITY'
  const canChoose = actions.includes(confirm) || actions.includes('REJECT')
  const recovery = actions.filter(action => action === 'RECHECK' || action === 'RESUME' || action === 'REQUEUE')
  if (actions.includes('CANCEL_DOWNLOAD')) return <div className="mt-3 flex flex-wrap items-center gap-2">
    {expanded && <p className="w-full text-sm">确认取消这次离线下载？已有文件会保留，任务将停止，不再整理入库。</p>}
    <button type="button" className={outline} disabled={!!busy} aria-busy={!!busy}
      onClick={() => expanded ? decide('CANCEL_DOWNLOAD', revision) : setExpanded(true)}>
      {busy ? '正在取消…' : expanded ? '确认取消下载' : '取消下载'}
    </button>
    {expanded && !busy && <button type="button" className={outline} onClick={() => setExpanded(false)}>继续下载</button>}
  </div>
  if (recovery.length) return <div className="mt-2 flex flex-wrap gap-2">
    {recovery.map(action => <button key={action} className={primary} type="button" disabled={!!busy} onClick={() => decide(action, revision)}>{action === 'RECHECK' ? '核查并继续' : action === 'REQUEUE' ? '原任务重新排队 · 将首次提交下载' : '续接原任务'}</button>)}
  </div>
  if (!canChoose && !replacement) return null
  const videos = execution.files.filter(file => file.kind === 'VIDEO')
  const previous = execution.previous_video_count
  return <div className="mt-3 border-t border-slate-100 pt-3">
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
      <div className="min-w-0 grow">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <b className="text-sm">{needsAck ? missing.length ? <>{scope}将缺少 <span className="text-amber-800">{missing.map(n => '第 ' + n + ' 集').join('、')}</span></> : '缺集信息不完整' : replacement ? scope + '已有旧版' : '请核对作品身份'}</b>
          {replacement && <button type="button" className="inline-flex min-h-7 items-center gap-1 text-xs text-slate-600" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起' : '版本差异'}<ChevronDown className={cn('h-3.5 w-3.5', expanded && 'rotate-180')} /></button>}
        </div>
        <p className="text-xs leading-5 text-slate-600">{needsAck ? '整季替换后，旧版中这些集将不再保留。' : sanitizeLogText(execution.message || (replacement ? '确认前原文件不变。' : detail.title))}</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.includes('REJECT') && <button type="button" className={outline} disabled={!!busy} onClick={() => decide('REJECT', revision)}>{replacement ? '保留旧版' : '拒绝并停止'}</button>}
        {actions.includes(confirm) && <button type="button" className={primary} disabled={!!busy || (needsAck && !missing.length)} onClick={() => decide(confirm, revision)}>{needsAck ? '缺 ' + missing.length + ' 集仍替换' : !replacement ? '确认是这部' : missing.length ? '下一步：核对缺集' : '确认替换' + scope}</button>}
      </div>
    </div>
    {expanded && <div className="mt-2 text-xs leading-6 text-slate-600">
      <p>旧版 {previous == null ? '数量未记录' : previous + ' 个播放指针'}　→　新版 {videos.length ? videos.length + ' 个正片文件' : '数量未记录'} {sanitizeLogText(detail.resolution_tags.join(' · '))}</p>
      <p>同盘{movie ? '整部电影' : scope + '整季'}替换 · {sanitizeLogText(execution.target_directory || '目录未记录')}</p>
      {!!missing.length && <p>缺少第 {missing.join('、')} 集</p>}
    </div>}
    {busy && <p role="status" className="text-xs">正在处理…</p>}
  </div>
}

function TaskRuntime({ detail }: { detail: Detail }) {
  const start = detail.created_at ? Date.parse(detail.created_at) : NaN
  const now = useElapsedNow(detail.is_active && Number.isFinite(start))
  const runtime = detail.is_active
    ? Math.floor(Math.max(0, now - start) / 1000) * 1000
    : detail.finished_at ? Date.parse(detail.finished_at) - start : null

  return <div className="hidden border-l border-slate-200 pl-4 sm:block">
    <span className="flex items-center gap-1 text-xs text-slate-600"><Clock3 className="h-4 w-4" />{detail.is_active ? '已用时' : '总用时'}</span>
    <b className="text-lg tabular-nums">{duration(runtime)}</b>
  </div>
}

function Progress({ detail, tone }: { detail: Detail; tone: Tone }) {
  const summary = aggregateTaskLogs(detail, detail.logs, !detail.logs_has_older && !detail.logs_has_newer)
  const m = detail.execution?.milestones
  const { step, label } = presentation(detail.display)
  const times = [['T0', 'T1'], ['T1', 'T2'], ['T2', 'T4'], ['T4', 'T8']]
  const captions = summary.stages.map((entry, index) => {
    const measured = times[index] && elapsed(m, times[index][0], times[index][1])
    const passed = index < step || tone === 'ok'
    if (index === 3 && m?.T8 != null) return duration(measured)
    if (index === 3 && passed && !m?.T8) return '未知'
    return index === step && !passed ? label : entry.key === 'succeeded' && passed ? '已完成' : measured != null || (detail.source_type !== 'LTX' && entry.durationMs != null) ? duration(measured ?? entry.durationMs) : index > step && step >= 0 ? '未开始' : '未知'
  })
  return <TaskProgress step={step} tone={tone} captions={captions} />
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
  const location = useLocation()
  const navigate = useNavigate()
  const paths: string[] = location.state?.paths ?? []
  const position = paths.indexOf(location.pathname)
  useEffect(() => {
    if (position < 0) return
    const back = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented && !busy) navigate(-1)
    }
    window.addEventListener('keydown', back)
    return () => window.removeEventListener('keydown', back)
  }, [position, navigate, busy])
  const [tab, setTab] = useState(0)
  const [target, setTarget] = useState<EvidenceTarget>('identity')
  const [navigation, setNavigation] = useState(0)
  const tabChosen = useRef(false)
  const entering = useRef(false)
  const previousStep = useRef<string>()
  useEffect(() => {
    const step = detail.display.step
    if (detail.execution && autoFiles(step, previousStep.current, tabChosen.current)) {
      entering.current = true
      tabChosen.current = true
      setTarget('VIDEO')
      setTab(2)
    }
    previousStep.current = step
  }, [detail.display.step, !!detail.execution])
  const [showSide, setShowSide] = useState(false)
  const [brokenPoster, setBrokenPoster] = useState<string | null>(null)
  const panel = useRef<HTMLElement>(null)
  const execution = detail.execution
  const phase = execution?.phase
  const { label: status, tone, stage } = presentation(detail.display)
  const waiting = tone === 'warn'
  const rejected = tone === 'neutral'
  const failed = tone === 'bad'
  const videos = execution?.files.filter(file => file.kind === 'VIDEO') ?? []
  const emby = videos.filter(file => file.emby === 'VERIFIED').length
  const hasDelivery = videos.some(file => file.emby === 'VERIFIED' || file.emby === 'PENDING')
  const choosing = waiting && !!execution?.actions.some(action => action === 'REJECT' || action.startsWith('CONFIRM_'))
  const comparing = phase === 'MISSING_CONFIRM' || phase === 'REPLACE_CONFIRM'
  const showMessage = !choosing && (failed || (waiting && !comparing) || rejected || !!detail.pending_explanation)
  const message = [execution?.message, detail.error_message, detail.pending_explanation].filter((value, index, all) => value && all.indexOf(value) === index).join(' · ') || (failed && detail.last_warning_or_error_log?.message)
  const reason = detail.status === 'CANCELLED' ? '已取消'
    : rejected ? '已按选择停止整理'
    : detail.stage === 'delivery_failed' ? '交付失败'
    : detail.status === 'PARTIAL_SUCCESS' ? '部分完成'
    : detail.status === 'INTERRUPTED' ? '执行中断'
    : failed && phase !== 'REVIEW' && phase !== 'STOPPED' ? '执行失败'
    : phase === 'ORGANIZING' && execution?.verification ? execution.verification.label + ' · 已强刷 ' + execution.verification.forced + ' 次'
    : phase === 'ORGANIZING' && detail.display.step === 'DELIVER' ? '核对交付结果'
    : phase === 'EMBY' && hasDelivery ? `Emby 已收录 ${emby} / ${videos.length}`
    : phase ? phaseLabels[phase]?.split(' · ').pop() ?? '执行环节待核实'
    : detail.status === 'PENDING' ? '等待调度' : detail.status === 'SUBMITTED' ? '已提交，等待云端响应'
    : detail.status === 'DOWNLOADING' ? '云端下载中' : detail.progress_summary
  const headline = tone === 'ok' ? detail.progress_summary || '交付完成' : [stage.label, reason].filter(Boolean).join(' · ')
  const attempts = detail.attempt_chain.attempts
  const number = attempts.findIndex(item => item.task_type === detail.task_type && item.id === detail.id) + 1
  const attemptLabel = number ? `第 ${number} 次尝试` : '任务来源'
  const title = workTitle(sanitizeLogText(detail.title), execution?.season)
  const poster = execution?.poster_url
  const view = (destination: EvidenceTarget) => {
    entering.current = false
    tabChosen.current = true
    setTab(isCheck(destination) ? 1 : 2)
    setNavigation(value => value + 1)
    setTarget(destination)
    window.requestAnimationFrame(() => {
      panel.current?.scrollIntoView({ block: 'start' })
      panel.current?.querySelector<HTMLButtonElement>('button[aria-pressed=true]')?.focus({ preventScroll: true })
    })
  }
  const warning = execution?.checks.find(check => check.result === 'WARN')
  const tabs = <div className="flex gap-2 sm:gap-4">{['执行日志', '核验依据', '文件明细'].map((label, index) => <button type="button" key={label} aria-pressed={tab === index} className="min-h-12 border-b-2 border-transparent text-xs font-semibold text-slate-600 aria-pressed:border-blue-800 aria-pressed:text-slate-950 sm:text-sm" onClick={() => { entering.current = false; tabChosen.current = true; setTab(index) }}>{label}</button>)}</div>
  const side = <Side detail={detail} />
  const locate = (log: OpenListTaskCenterLog) => {
    const destination = logTarget(log)
    if (!destination || !(isCheck(destination) ? execution?.checks.length : execution?.files.length)) return null
    return <button type="button" onClick={() => view(destination)} className="inline-flex min-h-11 shrink-0 items-center text-xs font-semibold text-blue-700">{isCheck(destination) ? '依据' : '文件'}<ChevronRight className="h-3.5 w-3.5" /></button>
  }
  return <div className="mx-auto max-w-6xl space-y-3 text-sm text-slate-900 [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-1 text-xs text-slate-600">
      {position >= 0 ? <div className="flex w-full items-center justify-between">
        <button type="button" className="inline-flex min-h-10 items-center" onClick={() => navigate(-1)}><ChevronLeft size={16} />{location.state?.fromLtx ? '返回 LTX 原位替换' : '返回列表'}</button>
        {paths.length > 1 && <div className="flex items-center gap-2">
          <Link replace state={location.state} className={outline} aria-label="上一条" to={paths[(position + paths.length - 1) % paths.length]}><ChevronLeft size={16} /></Link>
          {position + 1} / {paths.length}
          <Link replace state={location.state} className={outline} aria-label="下一条" to={paths[(position + 1) % paths.length]}><ChevronRight size={16} /></Link>
        </div>}
      </div> : <Link to={detail.source_type === 'LTX' ? '/tasks?source=LTX' : '/tasks'} className="flex min-h-11 items-center gap-1 hover:text-blue-700"><ListChecks className="h-4 w-4" />任务中心<ChevronRight className="h-3 w-3" />磁力入库<ChevronRight className="h-3 w-3" /><b>任务详情</b></Link>}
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
        <TaskRuntime key={detail.id} detail={detail} />
      </div>
      <Progress detail={detail} tone={tone} />
      {detail.source_type === 'LTX' && <small>阶段耗时来自原轮次记录，单项续接不改写归档。缺少的阶段标为未知。</small>}
      {detail.task_type === 'ANIME' && detail.status === 'SUCCEEDED' && execution?.milestones.T4 == null &&
        elapsed(execution?.milestones, 'T2', 'T8') != null && <small>历史未分段，整理与入库合计 {duration(elapsed(execution?.milestones, 'T2', 'T8'))}</small>}
      {['ANIME', 'SERIES'].includes(detail.task_type) && <TaskStock key={detail.id} type={detail.task_type} id={detail.id} />}
      {!!execution?.milestones.CHECK_ACCEPTED && <p role="status" className="text-xs">
        核查受理 {date(new Date(execution.milestones.CHECK_ACCEPTED).toISOString())}
        {execution.milestones.CHECKED >= execution.milestones.CHECK_ACCEPTED ? ' · 最近核查 ' + date(new Date(execution.milestones.CHECKED).toISOString()) + ' · 等待手动续接' : detail.is_active ? ' · 原任务处理中' : ' · 已处理'}
      </p>}
      {showMessage && (message || failed || waiting || phase === 'REVIEW') && <div className={cn('mt-3 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs leading-5 sm:text-sm', waiting ? 'border-slate-200 text-slate-700' : tones[tone])}>
        <span className="min-w-[50%] flex-1 font-medium">{sanitizeLogText(message || detail.progress_summary || '未记录原因')}</span>
        {execution && (execution.files.length || execution.checks.length) ? <button type="button" className={outline} onClick={() => view(focusTarget(execution))}>{failed || phase === 'REVIEW' ? '定位问题' : isCheck(focusTarget(execution)) ? '查看依据' : '查看文件'}<ChevronRight className="h-4 w-4" /></button> : null}
      </div>}
      {warning && <button type="button" className="mt-2 flex min-h-11 w-full items-center gap-2 rounded-xl bg-amber-50 px-3 text-left text-sm text-amber-900" onClick={() => view(warning.key)}>
        <span className="flex-1">{detail.status === 'SUCCEEDED' ? '已完成（有提醒）' : '核验提醒'} · {sanitizeLogText(warning.reason || warning.label)}</span>
        <ChevronRight className="h-4 w-4 shrink-0" />
      </button>}
      {execution && <Decisions key={`${detail.task_type}:${detail.id}:${execution.phase}:${execution.revision}`} detail={detail} busy={busy} decide={decide} />}
      {choosing && execution && <button type="button" className="mt-1 min-h-11 text-xs font-semibold text-blue-700" onClick={() => view(focusTarget(execution))}>{isCheck(focusTarget(execution)) ? '查看核验依据' : '查看文件明细'} ›</button>}
      {notice}
      {execution && <DeliveryMeters execution={execution} open={view} />}
      {detail.status === 'SUCCEEDED' && detail.task_type !== 'ADULT' && detail.release_title && (
        <SubtitleFollowup key={detail.task_type + detail.id} detail={detail} />
      )}
    </section>
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_30%]">
      <div className="min-w-0 space-y-3">
        <section ref={panel} className={cn(card, 'scroll-mt-20')}>
          {tab === 0 ? <TaskLogPanel {...logProps} tabs={tabs} locate={locate} /> : <>
            <div className="border-b border-slate-200 px-2 sm:px-4">{tabs}</div>
            {tab === 1 ? <Checks key={target} checks={execution?.checks ?? []} target={isCheck(target) ? target : 'identity'} navigate={view} /> : <Files key={navigation} entering={entering.current} execution={execution} target={target} />}
          </>}
        </section>
        {children}
      </div>
      <aside className="hidden space-y-3 lg:block">{side}</aside>
    </div>
  </div>
}
