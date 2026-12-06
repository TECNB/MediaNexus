import { useEffect, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import type { AnimeFollowEpisode, AnimeFollowSubscription } from '@/types/anime-follow'
import { episodeLabel, formatAirTime, formatDelay, formatFollowTime, stageCopy, taskPath, taskStatusCopy } from './follow-state'

export function FollowPoster({ cover, fallbacks = [], title, small = false }: { cover: string | null; fallbacks?: Array<string | null>; title: string; small?: boolean }) {
  const [failed, setFailed] = useState<string[]>([])
  const sources = [...new Set([cover, ...fallbacks].filter((value): value is string => Boolean(value)))]
  const current = sources.find(source => !failed.includes(source))
  return <div className={cn('relative flex aspect-[2/3] shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100 text-slate-500', small ? 'w-12' : 'w-20 sm:w-28')}>
    {current ? <img src={current} alt={`${title}海报`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(value => [...value, current])} className="absolute inset-0 h-full w-full object-cover" />
      : <span className="px-2 text-center text-xs font-semibold leading-5">{title}</span>}
  </div>
}

export function FollowModal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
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
  return <dialog ref={ref} aria-labelledby="follow-dialog-title" aria-describedby="follow-dialog-description" onCancel={event => { event.preventDefault(); onClose() }} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-3xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/40 sm:p-6">
    <div className="mb-5 flex items-start justify-between gap-4">
      <div className="min-w-0"><h2 id="follow-dialog-title" className="break-words text-lg font-semibold">{title}</h2><p id="follow-dialog-description" className="mt-2 text-sm leading-6 text-slate-500">{description}</p></div>
      <Button ref={closeRef} type="button" variant="outline" aria-label="关闭弹窗" onClick={onClose} className="h-11 w-11 shrink-0 p-0"><X aria-hidden="true" className="h-4 w-4" /></Button>
    </div>
    {children}
  </dialog>
}

export function FollowTimes({ airedAt, airDate, receivedAt, delay }: { airedAt: string | null; airDate: string | null; receivedAt: string | null; delay: number | null }) {
  return <div className="space-y-2 rounded-lg border border-slate-100 bg-slate-50 p-3 text-xs">
    <dl className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2">
      <div><dt className="text-slate-500">实际播出</dt><dd className="mt-1 break-words font-medium leading-5 text-slate-700">{formatAirTime(airedAt, airDate)}</dd></div>
      <div><dt className="text-slate-500">首次收种</dt><dd className="mt-1 break-words font-medium leading-5 text-slate-700">{formatFollowTime(receivedAt)}</dd></div>
    </dl>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-slate-200 pt-2"><span className="text-slate-500">收种延迟</span><span className={cn('rounded-md px-2 py-1 font-medium', delay === null ? 'bg-slate-200/70 text-slate-600' : 'bg-amber-50 text-amber-800')}>{formatDelay(delay)}</span></div>
  </div>
}

export function FollowTaskLink({ event }: { event: AnimeFollowEpisode }) {
  const path = taskPath(event)
  return path ? <Button asChild variant="outline" className="h-11 shrink-0 rounded-lg"><Link to={path}>任务中心 →</Link></Button> : <span className="text-xs text-slate-500">任务关联缺失</span>
}

export function FollowHistory({ subscription, onClose }: { subscription: AnimeFollowSubscription; onClose: () => void }) {
  const history = [...subscription.history].sort((a, b) => b.episode - a.episode)
  return <FollowModal title={`更新记录 · ${subscription.title}`} description="播出、首次收种和入库分别记录；首次收种时间不会因任务重试刷新。" onClose={onClose}>
    <p className="mb-4 text-sm text-slate-500">第 {subscription.season} 季 · {subscription.group || '字幕组未知'} · {subscription.binding_status === 'BOUND' ? '已绑定' : '未绑定'} · 当前{subscription.current_enabled ? '启用' : '停用'}</p>
    {!history.length ? <p className="py-10 text-center text-sm text-slate-500">暂无更新记录，历史入库情况未知。</p> : <ol className="space-y-4">{history.map((event, index) => <li key={`${event.task_id ?? event.episode}:${index}`} className="space-y-3 rounded-xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">第 {event.episode} 集 · {episodeLabel(event.episode)}</h3><span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-medium">{taskStatusCopy[event.status] ?? event.status}</span></div>
      {event.release_title && <p className="break-words text-xs leading-5 text-slate-500">{event.release_title}</p>}
      <FollowTimes airedAt={event.aired_at} airDate={event.air_date} receivedAt={event.first_received_at} delay={event.delay_minutes} />
      {event.error_message && <p role="status" className="break-words text-sm text-rose-700">{event.error_message}</p>}
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-xs leading-5 text-slate-500">{stageCopy[event.stage ?? ''] ?? event.stage ?? '阶段未知'}{event.finished_at && ` · 结束 ${formatFollowTime(event.finished_at)}`}</p><FollowTaskLink event={event} /></div>
    </li>)}</ol>}
  </FollowModal>
}
