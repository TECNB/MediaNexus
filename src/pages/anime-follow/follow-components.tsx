import { EpisodeSteps } from './episode-steps'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { AnimeFollowEpisode, AnimeFollowSource, AnimeFollowSubscription } from '@/types/anime-follow'
import { episodeLabel, episodeProgress, formatFollowTime, inventoryLabel, issueReason, sourceLabel, taskLabel, taskPath, taskProblem } from './follow-state'

export function FollowPoster({ cover, fallbacks = [], title, small = false }: { cover: string | null; fallbacks?: Array<string | null>; title: string; small?: boolean }) {
  const [failed, setFailed] = useState<string[]>([])
  const sources = [...new Set([cover, ...fallbacks].filter((value): value is string => Boolean(value)))]
  const current = sources.find(source => !failed.includes(source))
  return <div className={cn('relative flex aspect-[2/3] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-slate-500', small ? 'w-12' : 'w-16')}>
    {current ? <img src={current} alt={`${title}海报`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(value => [...value, current])} className="absolute inset-0 h-full w-full object-cover" />
      : <span className="px-2 text-center text-xs font-semibold leading-5">{title}</span>}
  </div>
}

export function FollowModal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  const titleId = useId()
  const descriptionId = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const dialog = ref.current
    dialog?.showModal()
    closeRef.current?.focus()
    return () => {
      dialog?.close()
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [])
  return <dialog ref={ref} aria-labelledby={titleId} aria-describedby={descriptionId} onCancel={event => { event.preventDefault(); onClose() }} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-3xl overflow-hidden open:flex open:flex-col rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/40 sm:p-6">
    <div className="mb-5 flex shrink-0 items-start justify-between gap-4">
      <div className="min-w-0"><h2 id={titleId} className="break-words text-lg font-semibold">{title}</h2><p id={descriptionId} className="mt-2 text-sm leading-6 text-slate-500">{description}</p></div>
      <Button ref={closeRef} type="button" variant="outline" aria-label="关闭弹窗" onClick={onClose} className="h-11 w-11 shrink-0 p-0"><X aria-hidden="true" className="h-4 w-4" /></Button>
    </div>
    <div className="min-h-0 overflow-y-auto overscroll-contain [scrollbar-width:thin] has-[footer]:flex has-[footer]:flex-col has-[footer]:overflow-hidden">{children}</div>
  </dialog>
}

export function FollowTaskLink({ event }: { event: AnimeFollowEpisode }) {
  const path = taskPath(event)
  return path ? <Button asChild variant="outline" className="h-11 shrink-0 rounded-lg"><Link to={path}>查看任务 →</Link></Button> : <span className="text-xs text-slate-500">任务关联缺失</span>
}

export type DetailTab = 'progress' | 'history' | 'subscription'
const tabs = [
  ['progress', '剧集进度'], ['history', '追更记录'], ['subscription', '订阅信息'],
] as const

type DetailProps = {
  subscription: AnimeFollowSubscription
  initialTab?: DetailTab
  selectedRule?: number
  onClose: () => void
  onRss: (source: AnimeFollowSource) => void
  backfill?: ReactNode
  subscriptionActions?: (source: AnimeFollowSource) => ReactNode
}

function jumpTo(target: HTMLElement | null) {
  target?.focus({ preventScroll: true })
  target?.scrollIntoView({ block: 'start' })
}

function issueHint(event: AnimeFollowEpisode, reason: string) {
  return event.status === 'SUCCEEDED'
    ? reason + '。请先核查云端正片、STRM 入口和 Emby 收录，避免重复下载。'
    : taskProblem(event, true)
}

export function FollowDetails({ subscription, initialTab = 'progress', selectedRule, onClose, onRss, backfill, subscriptionActions }: DetailProps) {
  const [tab, setTab] = useState<DetailTab>(initialTab)
  const actions = useRef<HTMLDivElement>(null)
  const issueTarget = useRef<HTMLLIElement>(null)
  const progress = episodeProgress(subscription)
  const firstIssue = tab === 'history' ? subscription.history.find(event => issueReason(subscription, event))
    : progress.find(row => row.issue)?.event
  const collectedEpisodes = new Set(subscription.inventory?.status === 'VERIFIED' ? subscription.inventory.episodes : [])
  const sources: AnimeFollowSource[] = [...(subscription.sources ?? [subscription])].sort((a, b) =>
    Number(b.rule_id === selectedRule) - Number(a.rule_id === selectedRule))
  return <FollowModal title={subscription.title} description={`第 ${subscription.season} 季 · ${inventoryLabel(subscription)}`} onClose={onClose}>
    <div ref={actions} tabIndex={-1} className="mb-4 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label="追更详情">
      {tabs.map(([value, label]) => <button key={value} type="button" aria-pressed={tab === value} aria-controls={`detail-${value}`}
        onClick={() => setTab(value)} className={cn('min-h-11 rounded-lg text-sm font-semibold', tab === value ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-600')}>{label}</button>)}
    </div>
    <section id="detail-progress" hidden={tab !== 'progress'} aria-label="剧集进度">
      {backfill}
      {subscription.inventory?.checked_at && <p className="my-3 text-xs text-slate-500">库存核查 {formatFollowTime(subscription.inventory.checked_at)}</p>}
      {!progress.length && <p className="py-6 text-center text-sm text-slate-500">暂无可核实的正片集号</p>}
      <ol className="divide-y divide-slate-100">{progress.map(row =>
        <li key={row.episode} tabIndex={-1} ref={tab === 'progress' && row.issue && row.event === firstIssue ? issueTarget : null}
          className="flex scroll-mt-1 flex-wrap items-center gap-3 py-3 text-sm focus:bg-amber-50">
          <strong className="font-mono">{episodeLabel(row.episode)}</strong>
          <div className="min-w-0 flex-1 basis-32 break-words">
            <span className={cn('font-medium', row.status === '已收录' ? 'text-emerald-700' : 'text-slate-700')}>{row.status}</span>
            {row.source && <span className="ml-2 text-slate-500">{row.source}</span>}
            {row.event && row.status !== '已收录' && <p className="text-xs text-slate-500">{taskLabel(row.event)}</p>}
            {row.issue && row.event && <p className="mt-1 text-xs text-amber-800">当前异常 · {issueHint(row.event, row.issue)}</p>}
          </div>
          {row.path && <Button asChild variant="outline" className="h-11"><Link to={row.path}>查看任务</Link></Button>}
          {row.event?.source === 'BACKFILL' && row.status !== '已收录' && <div className="basis-full">
            <EpisodeSteps event={row.event} />
            {row.event.status === 'SUCCEEDED' && !row.issue && <p className="text-xs text-amber-800">任务已完成，等待 Emby 确认收录</p>}
          </div>}
        </li>)}</ol>
    </section>
    <section id="detail-history" hidden={tab !== 'history'} aria-label="追更记录">
      {!subscription.history.length && <p className="py-6 text-center text-sm text-slate-500">暂无本站收种记录</p>}
      <ol className="space-y-3">{subscription.history.map((event, index) => {
        const collected = collectedEpisodes.has(event.episode)
        const issue = issueReason(subscription, event)
        return <li key={event.task_id ?? index} tabIndex={-1} ref={tab === 'history' && event === firstIssue ? issueTarget : null}
          className="scroll-mt-1 space-y-2 break-words rounded-xl border border-slate-200 p-3 text-sm focus:bg-amber-50">
          <h3 className="font-semibold">{episodeLabel(event.episode)} · {taskLabel(event)}{event.current_attempt === false && ' · 历史尝试'}
            {collected && <span className="text-emerald-700"> · 当前已收录</span>}
          </h3>
          <p className="text-xs text-slate-500">{[sourceLabel(event), event.rule_id && `规则 #${event.rule_id}`, event.release_title].filter(Boolean).join(' · ')}</p>
          <p className="text-xs leading-5 text-slate-600">
            {event.air_date && `播出日期 ${event.air_date} · `}首次收种 {formatFollowTime(event.first_received_at)}
            {event.task_created_at && ` · 创建 ${formatFollowTime(event.task_created_at)}`}
            {event.finished_at && ` · ${event.status === 'FAILED' ? '失败' : '结束'} ${formatFollowTime(event.finished_at)}`}
          </p>
          <EpisodeSteps event={event} collected={collected} />
          {issue ? <p className="text-amber-800">当前异常 · {issueHint(event, issue)}</p>
            : event.error_message && <p className="text-xs text-slate-500">历史原因 · {taskProblem(event)}</p>}
          <FollowTaskLink event={event} />
        </li>
      })}</ol>
    </section>
    <section id="detail-subscription" hidden={tab !== 'subscription'} aria-label="订阅信息">
      <p className="mb-3 text-sm text-slate-500">{subscription.binding_status === 'BOUND' ? '已绑定作品' : '绑定待核实'}{subscription.tmdb_id && ` · TMDB #${subscription.tmdb_id}`}</p>
      {sources.map(source => <article key={source.rule_id} className="mb-3 space-y-3 rounded-xl border border-slate-200 p-4">
        <h3 className="text-sm font-semibold">规则 #{source.rule_id} · {source.current_enabled ? '已启用' : '暂停 / 归档'}</h3>
        <p className="break-words text-sm text-slate-600">{[source.site || '站点未知', source.group || '字幕组未知', source.resolution || '清晰度未知', source.subtitle || '字幕未知'].join(' · ')}</p>
        {subscriptionActions?.(source) ?? <Button type="button" variant="outline" onClick={() => onRss(source)}>替换 RSS</Button>}
      </article>)}
    </section>
    {tab !== 'subscription' && <nav aria-label="追更详情快捷操作" className="sticky bottom-0 flex gap-2 border-t bg-white py-2 sm:hidden">
      <Button type="button" variant="outline" className="h-11 flex-1 px-2 text-xs" disabled={!firstIssue} onClick={() => jumpTo(issueTarget.current)}>
        {firstIssue ? '跳到异常 ' + episodeLabel(firstIssue.episode) : '暂无当前异常'}
      </Button>
      <Button type="button" variant="outline" className="h-11 flex-1 px-2 text-xs" onClick={() => { setTab('progress'); jumpTo(actions.current) }}>
        返回操作区
      </Button>
    </nav>}
  </FollowModal>
}
