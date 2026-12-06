import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, CalendarDays, Clock3, Download, Loader2, RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { getAnimeFollowOverview } from '@/lib/api/anime-follow'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { AnimeFollowOverview, AnimeFollowSubscription } from '@/types/anime-follow'
import { FollowHistory, FollowPoster, FollowTaskLink, FollowTimes } from './follow-components'
import {
  FOLLOW_TASKS_PATH, episodeLabel, followEvents, followStatusCopy, formatDelay, formatFollowTime,
  isInProgress, isSuspectedStale, isTracking, matchesFollowFilter, matchesWeekday, needsAttention,
  stageCopy, taskStatusCopy, type FollowFilter, type WeekdayFilter,
} from './follow-state'
import { RssSelectionModal, type LocalRssSelection } from './rss-selection-modal'

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2'
const filters: Array<[FollowFilter, string]> = [
  ['ALL', '全部状态'], ['TRACKING', '追踪中'], ['ACTIVE', '下载中 / 异常'], ['STALE', '疑似停更'],
  ['WAITING_FIRST', '待首次收种'], ['PAUSED', '暂停 / 归档'], ['COMPLETE', '已完结'], ['MISSING', '数据暂缺'],
]
const days: Array<[WeekdayFilter, string]> = [
  ['ALL', '全部 7 天'], [1, '周一'], [2, '周二'], [3, '周三'], [4, '周四'], [5, '周五'], [6, '周六'], [7, '周日'], ['UNKNOWN', '星期未知'],
]

function tabKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const tabs = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]'))
  const index = tabs.indexOf(document.activeElement as HTMLButtonElement)
  if (index < 0) return
  event.preventDefault()
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : (index + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
  tabs[next]?.focus()
  tabs[next]?.click()
}

function SubscriptionCard({ item, stale, onHistory, onRss, localSelection }: { item: AnimeFollowSubscription; stale: boolean; onHistory: () => void; onRss: () => void; localSelection?: LocalRssSelection }) {
  const received = item.history.find(event => event.episode === item.received_episode)
  const receivedPending = item.received_episode !== null && received?.status !== 'SUCCEEDED'
  const progressKnown = item.delivered_count !== null && item.total_episodes !== null && item.total_episodes > 0
  return <article className={cn('flex min-w-0 items-center gap-3 rounded-xl border bg-white p-3 shadow-sm sm:gap-4 sm:p-4', stale ? 'border-l-[3px] border-l-rose-600 border-t-slate-200 border-r-slate-200 border-b-slate-200' : 'border-slate-200')}>
    <FollowPoster cover={item.cover} title={item.title} />
    <div className="min-w-0 flex-1 space-y-3">
      <div><div className="flex flex-wrap items-center gap-2"><h3 className="break-words text-base font-semibold text-slate-950">{item.title}</h3><span className={cn('rounded-md px-2 py-1 text-xs font-medium', stale ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600')}>{followStatusCopy[item.status] ?? item.status}</span></div>
        <p className="mt-1 break-words text-xs leading-5 text-slate-500">第 {item.season} 季 · {[item.group || '字幕组未知', item.resolution, item.subtitle].filter(Boolean).join(' · ')}</p>
        <p className="mt-1 text-xs text-slate-500">当前{item.current_enabled ? '启用' : '停用'} · {item.binding_status === 'BOUND' ? '已绑定' : '未绑定'}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs"><span className="rounded-md border border-emerald-100 bg-emerald-50 px-2 py-1 font-semibold text-emerald-800">已入库 {item.delivered_count ?? '?'} / {item.total_episodes ?? '?'} 集</span>{receivedPending && <span className="rounded-md bg-sky-50 px-2 py-1 font-medium text-sky-800">已收种 {episodeLabel(item.received_episode)}{received && ` · ${taskStatusCopy[received.status] ?? received.status}`}</span>}</div>
      {progressKnown && <progress aria-label={`${item.title}已入库集数`} value={item.delivered_count ?? 0} max={item.total_episodes ?? 1} className="block h-1.5 w-full accent-emerald-600" />}
      <p className="text-xs text-slate-500">{item.delivered_count === null ? '历史入库未知' : item.delivered_count > 0 ? `最高成功集号 ${episodeLabel(item.delivered_episode)}` : '尚无成功入库'}</p>
      <FollowTimes airedAt={item.last_aired_at} airDate={item.last_air_date} receivedAt={item.last_received_at} delay={item.delay_minutes} />
      {localSelection && <p className="break-words rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-800">本地已选：{localSelection.label} · 未保存，当前 RSS 未改变</p>}
      <div className="flex flex-wrap gap-2"><Button type="button" variant="outline" onClick={onHistory} className="h-11 rounded-lg">更新记录</Button><Button type="button" variant="ghost" onClick={onRss} className="h-11 rounded-lg">替换 RSS</Button></div>
    </div>
  </article>
}

export function AnimeFollowPage() {
  const [data, setData] = useState<AnimeFollowOverview | null>(null)
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [day, setDay] = useState<WeekdayFilter>(() => new Date().getDay() || 7)
  const [filter, setFilter] = useState<FollowFilter>('ALL')
  const [search, setSearch] = useState('')
  const [activityTab, setActivityTab] = useState<'active' | 'history'>('active')
  const [modal, setModal] = useState<{ kind: 'history' | 'rss'; subscription: AnimeFollowSubscription } | null>(null)
  const [localSelections, setLocalSelections] = useState<Record<number, LocalRssSelection>>({})
  const [notice, setNotice] = useState<string | null>(null)
  const calendarRef = useRef<HTMLElement>(null)
  const today = new Date().getDay() || 7

  useEffect(() => {
    const controller = new AbortController()
    setStatus('loading')
    setError(null)
    void getAnimeFollowOverview(controller.signal).then(result => {
      if (controller.signal.aborted) return
      setData(result)
      setStatus('success')
    }).catch(cause => {
      if (controller.signal.aborted || isJavaRequestCanceledError(cause)) return
      setError(getJavaErrorMessage(cause) ?? '追更看板加载失败。')
      setStatus('error')
    })
    return () => controller.abort()
  }, [attempt])

  function applyMetric(next: FollowFilter) {
    setFilter(next)
    setDay('ALL')
    setSearch('')
    calendarRef.current?.focus()
    calendarRef.current?.scrollIntoView({ block: 'start', behavior: 'auto' })
  }

  const subscriptions = data?.subscriptions ?? []
  const generatedAt = data?.generated_at ?? ''
  const stale = subscriptions.filter(item => isSuspectedStale(item, generatedAt)).sort((a, b) => Date.parse(a.last_received_at ?? '') - Date.parse(b.last_received_at ?? ''))
  const events = followEvents(subscriptions)
  const activeEvents = events.filter(({ event }) => isInProgress(event.status) || needsAttention(event.status))
  const historyEvents = events.filter(({ event }) => !isInProgress(event.status))
  const keyword = search.trim().toLocaleLowerCase()
  const visible = subscriptions.filter(item => matchesWeekday(item, day) && matchesFollowFilter(item, filter, generatedAt) && (!keyword || `${item.title} ${item.group ?? ''}`.toLocaleLowerCase().includes(keyword)))
  const metrics = [
    { label: '追踪中订阅', value: String(subscriptions.filter(isTracking).length), hint: `共 ${subscriptions.length} 条规则 · 显示当前状态`, filter: 'TRACKING' as const, icon: CalendarDays },
    { label: '下载中与需关注', value: String(activeEvents.length), hint: '逐集任务 · 含等待、下载、整理与异常', filter: 'ACTIVE' as const, icon: Download },
    { label: '疑似停更 ≥ 7 天', value: String(stale.length), hint: '距上次首次收种满 7 天 · 不自动停用', filter: 'STALE' as const, icon: AlertTriangle },
    { label: '平均收种延迟', value: data?.average_delay_minutes === null ? '暂无数据' : formatDelay(data?.average_delay_minutes ?? null), hint: '缺精确播出时刻 · 点击查看数据暂缺', filter: 'MISSING' as const, icon: Clock3 },
  ]

  return <div className="mx-auto w-full max-w-7xl"><PageContainer title="动漫追更" description="区分实际播出、首次收种与成功入库；跟踪每集任务，识别满 7 天无新种的疑似停更订阅。" actions={<div className="flex flex-wrap gap-2"><Button type="button" variant="outline" disabled={status === 'loading'} onClick={() => setAttempt(value => value + 1)} className="h-11"><RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />刷新</Button><Button asChild variant="outline" className="h-11"><Link to={FOLLOW_TASKS_PATH}>前往任务中心 →</Link></Button></div>}>
    {notice && <p role="status" className="break-words rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">{notice}</p>}
    {status === 'loading' && <div role="status" className="flex min-h-64 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-500"><Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />正在读取追更看板…</div>}
    {status === 'error' && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{error}<Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)} className="ml-3 h-11">重试</Button></div>}
    {status === 'success' && data && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{metrics.map(({ label, value, hint, filter: target, icon: Icon }) => <button key={label} type="button" aria-pressed={filter === target && day === 'ALL'} onClick={() => applyMetric(target)} className={cn('rounded-xl border bg-white p-4 text-left shadow-sm transition-colors hover:border-slate-400', focus, filter === target && day === 'ALL' ? 'border-slate-700 ring-1 ring-slate-700' : 'border-slate-200')}><span className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-500">{label}<Icon aria-hidden="true" className="h-4 w-4" /></span><span className="mt-3 block text-2xl font-semibold text-slate-950">{value}</span><span className="mt-2 block text-xs leading-5 text-slate-500">{hint}</span></button>)}</div>
      <p className="text-xs leading-5 text-slate-500">更新于 {formatFollowTime(generatedAt)}（本地时区）</p>
      <section ref={calendarRef} tabIndex={-1} aria-labelledby="follow-calendar-title" className="rounded-xl border border-slate-200 bg-white p-4 focus:outline-none focus:ring-2 focus:ring-slate-500 sm:p-5">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4"><div><h2 id="follow-calendar-title" className="text-lg font-semibold text-slate-950">本周放送时间带</h2><p className="mt-1 text-xs leading-5 text-slate-500">按星期查看，每条规则独立统计；星期未知的订阅单独列出。</p></div><div className="w-full sm:w-64"><label htmlFor="follow-dashboard-search" className="mb-2 block text-xs font-medium text-slate-500">搜索番剧 / 字幕组</label><input id="follow-dashboard-search" type="search" value={search} onChange={event => setSearch(event.target.value)} className={cn('h-11 w-full rounded-lg border border-slate-200 px-3 text-sm', focus)} /></div></div>
        <div role="tablist" aria-label="放送星期" onKeyDown={tabKeys} className="flex gap-2 overflow-x-auto pb-3">{days.map(([value, label]) => <button key={value} id={`follow-day-${value}`} type="button" role="tab" aria-selected={day === value} aria-controls="follow-calendar-cards" tabIndex={day === value ? 0 : -1} onClick={() => setDay(value)} className={cn('min-h-11 shrink-0 rounded-lg px-4 py-2 text-sm font-medium', focus, day === value ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-600 hover:bg-slate-100')}>{label}{value === today ? ' · 今天' : ''}<span className="ml-2 text-xs">{subscriptions.filter(item => matchesWeekday(item, value)).length}</span></button>)}</div>
        <div aria-label="订阅状态筛选" className="mt-2 flex flex-wrap gap-2 border-t border-slate-100 pt-4">{filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => setFilter(value)} className={cn('min-h-11 rounded-lg border px-3 py-2 text-xs font-medium', focus, filter === value ? 'border-slate-700 bg-slate-100 text-slate-950' : 'border-slate-200 text-slate-500 hover:bg-slate-50')}>{label}</button>)}</div>
        <div id="follow-calendar-cards" role="tabpanel" aria-labelledby={`follow-day-${day}`} className="mt-4" tabIndex={0}>
          <p aria-live="polite" className="mb-4 text-xs text-slate-500">显示 {visible.length} / {subscriptions.length} 条订阅</p>
          {!visible.length ? <div className="py-12 text-center text-sm text-slate-500"><p>{!subscriptions.length ? '暂无追更规则。' : '当前星期或筛选下暂无订阅。'}</p>{subscriptions.length > 0 && <Button type="button" variant="outline" onClick={() => { setDay('ALL'); setFilter('ALL'); setSearch('') }} className="mt-4 h-11">查看全部订阅（含星期未知）</Button>}</div> : <div className="grid gap-4 xl:grid-cols-2">{visible.map(item => <SubscriptionCard key={item.rule_id} item={item} stale={isSuspectedStale(item, generatedAt)} localSelection={localSelections[item.rule_id]} onHistory={() => setModal({ kind: 'history', subscription: item })} onRss={() => setModal({ kind: 'rss', subscription: item })} />)}</div>}
        </div>
      </section>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="follow-activity-title"><h2 id="follow-activity-title" className="text-lg font-semibold text-slate-950">追更下载动态</h2>
          <div role="tablist" aria-label="追更动态类型" onKeyDown={tabKeys} className="my-4 flex flex-wrap gap-2">{([['active', `下载中 / 异常 (${activeEvents.length})`], ['history', `历史追更记录 (${historyEvents.length})`]] as const).map(([value, label]) => <button key={value} id={`follow-activity-${value}`} type="button" role="tab" aria-selected={activityTab === value} aria-controls="follow-activity-panel" tabIndex={activityTab === value ? 0 : -1} onClick={() => setActivityTab(value)} className={cn('min-h-11 rounded-lg px-3 py-2 text-xs font-semibold', focus, activityTab === value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}>{label}</button>)}</div>
          <div id="follow-activity-panel" role="tabpanel" aria-labelledby={`follow-activity-${activityTab}`} tabIndex={0} className="max-h-[560px] space-y-3 overflow-y-auto">{(activityTab === 'active' ? activeEvents : historyEvents).length === 0 ? <p className="py-10 text-center text-sm text-slate-500">{activityTab === 'active' ? '暂无下载中或异常任务。' : '暂无历史追更记录。'}</p> : (activityTab === 'active' ? activeEvents : historyEvents).map(({ subscription, event, key }) => <article key={key} className="flex items-start gap-3 rounded-lg border border-slate-100 p-3"><FollowPoster small cover={subscription.cover} title={subscription.title} /><div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold">{subscription.title} · {episodeLabel(event.episode)}</h3><p className={cn('mt-1 text-xs font-medium', needsAttention(event.status) ? 'text-rose-700' : 'text-sky-700')}>{taskStatusCopy[event.status] ?? event.status} · {stageCopy[event.stage ?? ''] ?? event.stage ?? '阶段未知'}</p><p className="mt-2 text-xs leading-5 text-slate-500">首次收种 {formatFollowTime(event.first_received_at)}</p>{event.error_message && <p className="mt-2 break-words text-xs text-rose-700">{event.error_message}</p>}<div className="mt-3 flex flex-wrap gap-2"><FollowTaskLink event={event} /><Button type="button" variant="ghost" className="h-11" onClick={() => setModal({ kind: 'history', subscription })}>更新记录</Button></div></div></article>)}</div>
        </section>
        <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4 sm:p-5" aria-labelledby="follow-stale-title"><div className="flex flex-wrap items-center gap-2"><h2 id="follow-stale-title" className="text-lg font-semibold text-slate-950">疑似停更列表</h2><span className="rounded-md bg-rose-50 px-2 py-1 text-xs font-medium text-rose-700">≥ 7 天无新种</span></div><p className="mb-4 mt-2 text-xs leading-5 text-slate-500">仅提醒换源，不自动停用；排除首次无收种、暂停、归档及已完结订阅。</p>
          <div className="max-h-[560px] space-y-3 overflow-y-auto">{!stale.length ? <p className="py-10 text-center text-sm text-slate-500">暂无疑似停更订阅。</p> : stale.map(item => <article key={item.rule_id} className="flex items-start gap-3 rounded-lg border border-rose-100 p-3"><FollowPoster small cover={item.cover} title={item.title} /><div className="min-w-0 flex-1"><h3 className="break-words text-sm font-semibold">{item.title}</h3><p className="mt-1 text-xs text-slate-500">{item.group || '字幕组未知'} · 第 {item.season} 季</p><p className="mt-2 text-xs leading-5 text-rose-700">已 {Math.floor((Date.parse(generatedAt) - Date.parse(item.last_received_at ?? '')) / 86400000)} 天无新种 · 上次 {formatFollowTime(item.last_received_at)}</p><div className="mt-3 flex flex-wrap gap-2"><Button type="button" variant="outline" className="h-11" onClick={() => setModal({ kind: 'rss', subscription: item })}>替换 RSS</Button><Button type="button" variant="ghost" className="h-11" onClick={() => setModal({ kind: 'history', subscription: item })}>更新记录</Button></div></div></article>)}</div>
        </section>
      </div>
    </>}
    {modal?.kind === 'history' && <FollowHistory subscription={modal.subscription} onClose={() => setModal(null)} />}
    {modal?.kind === 'rss' && <RssSelectionModal key={modal.subscription.rule_id} subscription={modal.subscription} onClose={() => setModal(null)} onConfirm={selection => { setLocalSelections(current => ({ ...current, [modal.subscription.rule_id]: selection })); setNotice(`已在本地选择「${modal.subscription.title}」的 RSS：${selection.label}。未保存，当前订阅未改变，也未触发下载。`); setModal(null) }} />}
  </PageContainer></div>
}
