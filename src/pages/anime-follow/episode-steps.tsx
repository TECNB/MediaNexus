import { duration } from '@/components/task-center/execution-format'
import { TaskProgress } from '@/components/task-center/task-progress'
import { Badge } from '@/components/task-center/task-evidence'
import { taskStages } from '@/lib/task-log'
import type { AnimeFollowEpisode, AnimeFollowSubscription } from '@/types/anime-follow'
import { episodeLabel, executionStep, isActiveAttempt } from './follow-state'

export function EpisodeSteps({ event, compact = false, collected = false }: {
  event: AnimeFollowEpisode; compact?: boolean; collected?: boolean
}) {
  const step = executionStep(event)
  const times = [event.task_created_at, event.submitted_at, event.organizing_at, event.delivery_at, event.finished_at]
  const captions = times.map((value, index) => {
    if (index === 4) return event.status === 'SUCCEEDED' ? '已完成' : '—'
    const elapsed = Date.parse(times[index + 1] || '') - Date.parse(value || '')
    return elapsed >= 0 ? duration(elapsed) : index > step ? '未开始' : '未知'
  })
  const combined = Date.parse(event.finished_at || '') - Date.parse(event.organizing_at || '')
  const failed = !isActiveAttempt(event) && event.status !== 'SUCCEEDED'
  const label = collected ? '已收录' : failed ? '需处理' : step === 4 ? '等待收录' : taskStages[step].label
  return <div className="flex min-w-0 flex-wrap items-center gap-2 py-1" aria-label={label}>
    {!compact && event.resumed_at && <small className="basis-full text-amber-800">已从原任务断点续接，阶段耗时包含中断等待</small>}
    {!compact && step === 4 && !event.delivery_at && combined >= 0 &&
      <small className="basis-full">历史未分段，整理与入库合计 {duration(combined)}</small>}
    <TaskProgress captions={compact ? undefined : captions} step={step} compact={compact} tone={failed ? 'bad' : step === 4 ? 'ok' : 'active'} />
    <Badge tone={collected ? 'ok' : failed ? 'bad' : step === 4 ? 'warn' : 'active'}
      text={step < 4 && !collected ? `${label} · ${step + 1}/5` : label} />
  </div>
}

export function CardProgress({ events, item }: { events: AnimeFollowEpisode[]; item: AnimeFollowSubscription }) {
  if (!events.length) return null
  const ordered = [...events].sort((a, b) => executionStep(a) - executionStep(b) || a.episode - b.episode)
  const batch = ordered[0].batch_id
  const members = batch ? item.history.filter(e => e.batch_id === batch) : []
  const collected = members.filter(e => item.inventory?.episodes?.includes(e.episode)).length
  return <div className="flex flex-wrap items-center gap-x-2 rounded-lg bg-slate-50 px-2 text-xs font-semibold text-slate-700">
    <span>{ordered[0].source === 'BACKFILL' ? '补集' : '追更'} {episodeLabel(ordered[0].episode)}
      {ordered.length > 1 && ` 等 ${ordered.length} 集`}</span>
    <EpisodeSteps event={ordered[0]} compact />
    {members.length > 1 && <span className="pb-1 text-slate-500">本批已收录 {collected} / {members.length} 集</span>}
  </div>
}
