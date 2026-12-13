import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import { AlertTriangle, CalendarDays, CalendarCheck, CircleDashed, Download, Loader2, RefreshCw } from 'lucide-react'
import { Link, useSearchParams } from 'react-router-dom'
import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { getAnimeFollowOverview, refreshAnimeProgress } from '@/lib/api/anime-follow'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { AnimeBackfillBatch, AnimeFollowOverview, AnimeFollowSource, AnimeFollowSubscription } from '@/types/anime-follow'
import { FollowDetails, FollowPoster, FollowTaskLink, type DetailTab } from './follow-components'
import {
  FOLLOW_TASKS_PATH, episodeLabel, followCalendar, followEvents, followMetrics, followStatusCopy,
  formatFollowTime, inventoryLabel, isActiveAttempt, isSuspectedStale, issueReason, taskLabel, taskProblem, waitingForCollection,
  type FollowFilter, type WeekdayFilter,
} from './follow-state'
import { CardProgress } from './episode-steps'
import { BackfillPanel } from './backfill-panel'
import { SubscriptionActions } from './subscription-actions'
import { RssSelectionModal } from './rss-selection-modal'

const focus = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2'
const filters: Array<[FollowFilter, string]> = [
  ['TRACKING', '正在追更'], ['WAITING_FIRST', '待首次收种'], ['STALE', '疑似停更'],
  ['NEEDS_FILL', '待补齐'], ['COMPLETE', '已完结'], ['UNVERIFIED', '完结待核实'], ['PAUSED', '暂停 / 归档'],
  ['ACTIVE', '下载中'], ['GAPS', '缺集待补'], ['ATTENTION', '异常关注'], ['MISSING', '资料暂缺'],
]
const metrics = [
  ['TRACKING', '正在追更', '部', CalendarDays, 'bg-sky-50 text-sky-700'],
  ['TODAY', '今日更新', '部计划', CalendarCheck, 'bg-emerald-50 text-emerald-700'],
  ['ACTIVE', '下载中', '个任务', Download, 'bg-indigo-50 text-indigo-700'],
  ['GAPS', '缺集待补', '部', CircleDashed, 'bg-amber-50 text-amber-700'],
  ['ATTENTION', '异常关注', '部', AlertTriangle, 'bg-rose-50 text-rose-700'],
] as const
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

function SubscriptionCard({ item, stale, generatedAt, onOpen }: { item: AnimeFollowSubscription; stale: boolean; generatedAt: string; onOpen: () => void }) {
  const waitingDays = item.waiting_since ? Math.floor((Date.parse(generatedAt) - Date.parse(item.waiting_since)) / 86400000) : null
  const badge = item.category && item.category !== 'TRACKING' ? item.category : item.status
  const facts = [
    item.catalog_aired_episode != null && `目录已播至 ${episodeLabel(item.catalog_aired_episode)}`,
    item.next_air_date && `下集排期 ${item.next_air_date}`,
    item.source_episode != null && `迁移前处理至 ${episodeLabel(item.source_episode)}`,
    item.source_collected_count != null && `迁移前已收集 ${item.source_collected_count} 集`,
    item.total_basis === 'MIGRATION' && `迁移记录共 ${item.total_episodes} 集`,
    item.delivered_count != null && `本站任务成功 ${item.delivered_count} 集`,
  ].filter(Boolean)
  const issues = item.history.filter(event => issueReason(item, event))
  const active = item.history.filter(event => isActiveAttempt(event) || waitingForCollection(item, event))
  const possible = item.possible_missing_episodes?.filter(n => ![...issues, ...active].some(event => event.episode === n))
  return <article className={cn('relative flex min-w-0 items-start gap-3 rounded-xl border bg-white p-3.5 shadow-sm transition-colors hover:border-slate-400', stale ? 'border-l-[3px] border-l-rose-600 border-y-slate-200 border-r-slate-200' : 'border-slate-200')}>
    <FollowPoster cover={item.cover} fallbacks={[item.migration_cover, item.cover_fallback]} title={item.title} />
    <div className="flex min-w-0 flex-1 flex-col gap-2 self-stretch">
      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2"><div className="min-w-0"><h3 className="break-words text-base font-bold leading-5 text-slate-950">{item.title}</h3><p className="mt-1 break-words text-xs leading-5 text-slate-500">第 {item.season} 季 · {[item.group || '字幕组未知', item.resolution, item.subtitle].filter(Boolean).join(' · ')}</p></div><span className={cn('shrink-0 rounded-md px-2 py-1 text-xs font-semibold', stale ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600')}>{followStatusCopy[badge] ?? badge}</span></div>
      <div className="space-y-1 break-words text-xs leading-5 text-slate-500">
        <p className={cn('font-semibold', item.inventory?.status === 'VERIFIED' ? 'text-emerald-800' : 'text-amber-800')}>{inventoryLabel(item)}</p>
        {item.inventory?.checked_at && <p>库存核查 {formatFollowTime(item.inventory.checked_at)}</p>}
        {!!item.missing_episodes?.length && <p className="text-rose-700">缺集 {item.missing_episodes.map(episodeLabel).join('、')}</p>}
        {!!possible?.length && <p className="text-amber-700">{possible.map(episodeLabel).join('、')} 已排播，收录待确认</p>}
        {facts.length > 0 && <p>{facts.join(' · ')}</p>}
        {item.received_episode != null && <p>最近收种 {episodeLabel(item.received_episode)} · {formatFollowTime(item.last_received_at)}</p>}
        {item.status === 'WAITING_FIRST' && <p>{waitingDays !== null && waitingDays >= 0 ? `自本站绑定起已等待 ${waitingDays} 天` : '等待首次收种 · 起始时间未知'}</p>}
      </div>
      <CardProgress events={active} item={item} />
      {issues.filter(event => !active.includes(event)).slice(0, 2).map(event => <p key={event.task_id ?? event.episode} className="break-words text-xs text-rose-700">{episodeLabel(event.episode)} · {issueReason(item, event)}</p>)}
      <div className="mt-auto flex flex-wrap items-center gap-2">
        <button type="button" onClick={onOpen} aria-label={`查看${item.title}第${item.season}季详情`}
          className="min-h-11 rounded-lg border border-slate-200 px-3 text-sm font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-sky-600">查看详情</button>
      </div>
    </div>
  </article>
}

export function AnimeFollowPage() {
  const [data, setData] = useState<AnimeFollowOverview | null>(null)
  const [status, setStatus] = useState<'loading' | 'success' | 'error'>('loading')
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [day, setDay] = useState<WeekdayFilter>('ALL')
  const [filter, setFilter] = useState<FollowFilter>('TRACKING')
  const [search, setSearch] = useState('')
  const [activityTab, setActivityTab] = useState<'active' | 'history'>('active')
  const [modal, setModal] = useState<{ rule: number; tab: DetailTab } | null>(null)
  const [savedBatch, setSavedBatch] = useState<AnimeBackfillBatch | null>(null)
  const [rss, setRss] = useState<AnimeFollowSubscription | null>(null)
  const [params, setParams] = useSearchParams()
  const linkedRule = Number(params.get('rule'))
  const [notice, setNotice] = useState<string | null>(null)
  const calendarRef = useRef<HTMLElement>(null)
  const subscriptions = data?.subscriptions ?? []
  const generatedAt = data?.generated_at ?? ''
  const selected = modal && subscriptions.find(item => item.rule_id === modal.rule || item.sources?.some(source => source.rule_id === modal.rule))

  useEffect(() => {
    if (!linkedRule || !data || status !== 'success') return
    if (data.subscriptions.some(item => item.rule_id === linkedRule || item.sources?.some(source => source.rule_id === linkedRule))) {
      setModal({ rule: linkedRule, tab: 'subscription' })
    } else setNotice('未找到对应订阅，请刷新后核对。')
    setParams(current => { current.delete('rule'); return current }, { replace: true })
  }, [linkedRule, data, status, setParams])

  useEffect(() => {
    const controller = new AbortController()
    let timer: ReturnType<typeof setTimeout>
    let current = data
    let fullAt = 0
    async function poll() {
      if (!current) setStatus('loading')
      const rules = current?.subscriptions.filter(item => item.history.some(event =>
        isActiveAttempt(event) || waitingForCollection(item, event))).map(item => item.rule_id) ?? []
      try {
        if (current && rules.length && Date.now() - fullAt < 60000) {
          const partial = await refreshAnimeProgress(rules, controller.signal)
          if (controller.signal.aborted) return
          const updates = new Map(partial.subscriptions.map(item => [item.rule_id, item]))
          current = { ...current, generated_at: partial.generated_at,
            subscriptions: current.subscriptions.map(item => updates.get(item.rule_id) ?? item) }
        } else {
          current = await getAnimeFollowOverview(controller.signal)
          if (controller.signal.aborted) return
          fullAt = Date.now()
        }
        setData(current)
        setStatus('success')
        setError(null)
        const processing = current.subscriptions.some(item => item.history.some(event =>
          isActiveAttempt(event) || waitingForCollection(item, event)))
        timer = setTimeout(poll, processing ? 5000 : 60000)
      } catch (cause) {
        if (controller.signal.aborted || isJavaRequestCanceledError(cause)) return
        setError(getJavaErrorMessage(cause) ?? '追更看板加载失败。')
        setStatus('error')
        timer = setTimeout(poll, 15000)
      }
    }
    poll()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [attempt])

  const calendar = followCalendar(subscriptions, generatedAt, filter, search, day)
  const counts = followMetrics(subscriptions, calendar.today)
  const events = followEvents(subscriptions)
  const activeEvents = events.filter(({ subscription, event }) => isActiveAttempt(event) || issueReason(subscription, event))
  const visibleEvents = activityTab === 'active' ? activeEvents : events
  const stale = subscriptions.filter(item => isSuspectedStale(item, generatedAt))
    .sort((a, b) => Date.parse(a.last_progress_at ?? a.last_received_at ?? '') - Date.parse(b.last_progress_at ?? b.last_received_at ?? ''))

  function applyMetric(next: (typeof metrics)[number][0]) {
    setFilter(next === 'TODAY' ? 'TRACKING' : next)
    setDay(next === 'TODAY' ? calendar.today : 'ALL')
    setSearch('')
    calendarRef.current?.focus()
    calendarRef.current?.scrollIntoView({ block: 'start' })
  }

  function subscriptionChanged(message: string) {
    setSavedBatch(null)
    setNotice(message)
    setModal(null)
    setAttempt(value => value + 1)
  }

  function openRss(source: AnimeFollowSource) {
    if (selected) setRss({ ...selected, ...source })
  }

  return <div className="mx-auto w-full max-w-7xl">
    <PageContainer title="动漫追更" description="按北京时间查看本周放送，核对收种记录与媒体库库存。" actions={
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={status === 'loading'} onClick={() => setAttempt(value => value + 1)} className="h-11"><RefreshCw aria-hidden="true" className="mr-2 h-4 w-4" />刷新</Button>
        <Button asChild variant="outline" className="h-11"><Link to={FOLLOW_TASKS_PATH}>前往任务中心 →</Link></Button>
      </div>}>
    {notice && <p role="status" className="break-words rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-900">{notice}</p>}
    {!data && status === 'loading' && <div role="status" className="flex min-h-64 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm text-slate-500"><Loader2 aria-hidden="true" className="h-5 w-5 animate-spin" />正在读取追更看板…</div>}
    {status === 'error' && <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-sm text-rose-800">{error}<Button type="button" variant="outline" onClick={() => setAttempt(value => value + 1)} className="ml-3 h-11">重试</Button></div>}
    {data && <>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {metrics.map(([key, label, unit, Icon, tone]) => <button key={key} type="button" onClick={() => applyMetric(key)}
          aria-pressed={!search && (key === 'TODAY' ? filter === 'TRACKING' && day === calendar.today : filter === key && day === 'ALL')}
          className={cn('flex items-center justify-between gap-2 rounded-xl border bg-white p-3 text-left hover:border-slate-400 aria-pressed:border-sky-600 sm:p-4', focus)}>
          <span className="text-sm text-slate-600">{label}<span className="mt-1 block text-xs">
            <strong className="mr-1 text-2xl tabular-nums text-slate-950">{counts[key]}</strong>{unit}
          </span></span>
          <span className={cn('rounded-xl p-2 sm:p-3', tone)}><Icon className="h-5 w-5" aria-hidden="true" /></span>
        </button>)}
      </div>
      <section ref={calendarRef} tabIndex={-1} aria-labelledby="follow-calendar-title" className="scroll-mt-20 space-y-4 rounded-xl border border-slate-200 bg-white p-3 focus:outline-none sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="follow-calendar-title" className="text-lg font-semibold">本周放送时间带</h2>
          <input type="search" aria-label="搜索番剧或字幕组" placeholder="搜索番剧名或字幕组" value={search} onChange={event => setSearch(event.target.value)}
            className={cn('h-11 w-full rounded-lg border border-slate-200 px-3 text-sm sm:w-64', focus)} />
        </div>
        <div role="group" aria-label="订阅状态筛选" className="flex flex-wrap gap-1">
          {filters.map(([value, label]) => <button key={value} type="button" aria-pressed={filter === value} onClick={() => { setFilter(value); setDay('ALL') }}
            className={cn('min-h-10 rounded-lg px-2 text-xs font-medium sm:px-3', focus, filter === value ? 'bg-sky-100 text-sky-900' : 'bg-slate-50 text-slate-600')}>{label}</button>)}
        </div>
        <div role="tablist" aria-label="放送星期" onKeyDown={tabKeys} className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 xl:grid-cols-9">
          {days.map(([value, label]) => <button key={value} id={`follow-day-${value}`} type="button" role="tab" aria-selected={day === value}
            aria-controls="follow-calendar-cards" tabIndex={day === value ? 0 : -1} onClick={() => setDay(value)}
            className={cn('min-h-14 rounded-lg border p-1.5 text-left text-xs', focus, day === value ? 'border-slate-900 bg-slate-900 text-white'
              : value === calendar.today ? 'border-sky-400 bg-sky-50 text-sky-900' : 'border-slate-200 text-slate-700')}>
            <span className="flex flex-wrap items-center justify-between gap-1 font-semibold">{label}<span>{calendar.counts[value]}</span></span>
            <span className="mt-1 block opacity-80">{typeof value === 'number' ? `${value === calendar.today ? '今天 ' : ''}${calendar.dates[value]}` : value === 'ALL' ? '含星期未知' : '排期待定'}</span>
          </button>)}
        </div>
        <div id="follow-calendar-cards" role="tabpanel" aria-labelledby={`follow-day-${day}`} className="grid gap-4 min-[660px]:grid-cols-2 [&>*]:col-span-full" tabIndex={0}>
          <p aria-live="polite" className="text-xs text-slate-500">
            {filters.find(([value]) => value === filter)?.[1]} · 显示 {calendar.counts[day]} / {calendar.total} 部
            {filter === 'ACTIVE' && ' · 统计按任务计，卡片按作品季合并'}
            {filter === 'GAPS' && ' · 含在播与完结待补齐的已知缺口'}
            {filter === 'ATTENTION' && ' · 仅显示仍需核查的任务'}
          </p>
          {!calendar.groups.length && <div className="py-10 text-center text-sm text-slate-500">
            <p>{!subscriptions.length ? '暂无追更规则。' : '当前星期或筛选下暂无订阅。'}</p>
            {!!subscriptions.length && <Button type="button" variant="outline" onClick={() => applyMetric('TRACKING')} className="mt-4 h-11">返回全部追更</Button>}
          </div>}
          {calendar.groups.map(group => <section key={group.day} className={group.items.length === 1 ? 'min-[660px]:!col-auto' : undefined}>
            <h3 className="mb-2 text-sm font-semibold text-slate-600">{group.day === calendar.today && '今天 · '}{days.find(([value]) => value === group.day)?.[1]} · {group.items.length} 部</h3>
            <div className={cn('grid gap-3', group.items.length > 1 && 'min-[660px]:grid-cols-2')}>{group.items.map(item =>
              <SubscriptionCard key={item.rule_id} item={item} generatedAt={generatedAt} stale={isSuspectedStale(item, generatedAt)} onOpen={() => setModal({ tab: 'progress', rule: item.rule_id })} />)}
            </div>
          </section>)}
        </div>
      </section>
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <section className="min-w-0 rounded-xl border bg-white p-4 sm:p-5">
          <h2 className="text-lg font-semibold">全局追更动态</h2>
          <div role="group" aria-label="追更动态类型" className="my-3 flex flex-wrap gap-2">
            {([['active', `下载中 / 异常 (${activeEvents.length})`], ['history', `全部记录 (${events.length})`]] as const).map(([value, label]) =>
              <button key={value} type="button" aria-pressed={activityTab === value} onClick={() => setActivityTab(value)}
                className={cn('min-h-11 rounded-lg px-3 py-2 text-xs font-semibold', focus, activityTab === value ? 'bg-slate-900 text-white' : 'bg-slate-100 text-slate-600')}>{label}</button>)}
          </div>
          <div className="max-h-[560px] space-y-3 overflow-y-auto [scrollbar-width:thin]">
            {!visibleEvents.length && <p className="py-8 text-center text-sm text-slate-500">暂无对应任务</p>}
            {visibleEvents.map(({ subscription, event, key }) => <article key={key} className="flex items-start gap-3 rounded-lg border border-slate-100 p-3">
              <FollowPoster small cover={subscription.cover ?? subscription.migration_cover} fallbacks={[subscription.cover_fallback]} title={subscription.title} />
              <div className="min-w-0 flex-1 break-words">
                <h3 className="text-sm font-semibold">{subscription.title} · S{subscription.season} · {episodeLabel(event.episode)}</h3>
                <p className="my-1 text-xs text-slate-600">{taskLabel(event)} · {formatFollowTime(event.task_created_at ?? event.first_received_at)}</p>
                {subscription.inventory?.status === 'VERIFIED' && subscription.inventory.episodes?.includes(event.episode)
                  ? <p className="text-xs text-emerald-700">当前已收录{event.error_message && ' · 历史原因 ' + taskProblem(event)}</p>
                  : <p className="text-xs text-rose-700">{issueReason(subscription, event) ?? (event.error_message ? taskProblem(event) : null)}</p>}
                <div className="mt-2 flex flex-wrap gap-2"><FollowTaskLink event={event} />
                  <Button type="button" variant="ghost" onClick={() => setModal({ tab: 'history', rule: subscription.rule_id })}>追更记录</Button>
                </div>
              </div>
            </article>)}
          </div>
        </section>
        <section className="min-w-0 rounded-xl border bg-white p-4 sm:p-5">
          <h2 className="text-lg font-semibold">全局疑似停更 · {stale.length} 部</h2>
          <p className="my-3 text-xs leading-5 text-slate-500">满 7 天无新集，仅提醒人工核查。补旧集和重试不重置计时。</p>
          <div className="max-h-[560px] space-y-3 overflow-y-auto [scrollbar-width:thin]">
            {!stale.length && <p className="py-8 text-center text-sm text-slate-500">暂无疑似停更订阅。</p>}
            {stale.map(item => <article key={item.rule_id} className="flex items-start gap-3 rounded-lg border border-rose-100 p-3">
              <FollowPoster small cover={item.cover ?? item.migration_cover} fallbacks={[item.cover_fallback]} title={item.title} />
              <div className="min-w-0 flex-1 break-words">
                <h3 className="text-sm font-semibold">{item.title} · 第 {item.season} 季</h3>
                <p className="mt-1 text-xs text-rose-700">上次推进 {formatFollowTime(item.last_progress_at ?? item.last_received_at)}</p>
                <Button className="mt-2 h-11" type="button" variant="outline" onClick={() => setModal({ tab: 'subscription', rule: item.rule_id })}>检查订阅</Button>
              </div>
            </article>)}
          </div>
        </section>
      </div>
    </>}
    {selected && modal && <FollowDetails key={savedBatch?.operation_id ?? modal.rule} subscription={selected} initialTab={modal.tab} selectedRule={modal.rule}
      onClose={() => { setModal(null); setSavedBatch(null) }} onRss={openRss}
      backfill={<BackfillPanel key={savedBatch?.operation_id ?? selected.rule_id} subscription={selected} initialBatch={savedBatch} onRss={() => openRss(selected)} onRefresh={() => setAttempt(value => value + 1)} />}
      subscriptionActions={source => <SubscriptionActions key={source.rule_id} subscription={source}
        onChanged={subscriptionChanged} onLocate={rule => setModal({ rule, tab: 'subscription' })}
        onRss={() => openRss(source)} />}
    />}
    {rss && <RssSelectionModal key={rss.rule_id} subscription={rss} onClose={() => setRss(null)} onConfirmed={result => {
      setRss(null)
      if (result.batch) {
        setModal({ rule: rss.rule_id, tab: 'progress' })
        setSavedBatch(result.batch)
        setAttempt(value => value + 1)
      } else subscriptionChanged(`「${rss.title}」${result.message ?? 'RSS 已保存'}`)
    }} />}
    </PageContainer>
  </div>
}
