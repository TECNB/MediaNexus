import type { AnimeFollowEpisode, AnimeFollowSubscription } from '@/types/anime-follow'

export type FollowFilter = 'GAPS' | 'ATTENTION' | 'NEEDS_FILL' | 'UNVERIFIED' | 'ALL' | 'TRACKING' | 'ACTIVE' | 'STALE' | 'MISSING' | 'PAUSED' | 'COMPLETE' | 'WAITING_FIRST'
export type WeekdayFilter = number | 'ALL' | 'UNKNOWN'
export const FOLLOW_TASKS_PATH = '/tasks?product_type=ANIME&source_type=AUTOBANGUMI'
export const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

export const followStatusCopy: Record<string, string> = {
  NEEDS_FILL: '待补齐', UNVERIFIED: '完结待核实', PAUSED: '已暂停 / 归档', COMPLETE: '已完结', WAITING_FIRST: '等待首次收种', TRACKING: '追踪中', STALE: '疑似停更',
}
export const taskStatusCopy: Record<string, string> = {
  PENDING: '等待中', SUBMITTED: '已提交', DOWNLOADING: '下载中', ORGANIZING: '整理中',
  SUCCEEDED: '任务成功', PARTIAL_SUCCESS: '部分完成', FAILED: '失败', INTERRUPTED: '已中断', UNKNOWN: '任务状态未知',
}
export const stageCopy: Record<string, string> = {
  strm_delivery: '入库中', delivery_failed: '入库失败', created: '任务创建', submitted: '已提交', downloading: '下载中', organizing: '整理中',
  succeeded: '任务成功', done: '已完成', failed: '失败', interrupted: '已中断',
}
export function isInProgress(status: string) {
  return ['PENDING', 'SUBMITTED', 'DOWNLOADING', 'ORGANIZING'].includes(status)
}
export function needsAttention(status: string) {
  return ['FAILED', 'INTERRUPTED', 'PARTIAL_SUCCESS', 'UNKNOWN'].includes(status)
}
export function isTracking(item: AnimeFollowSubscription) {
  if (item.category) return item.current_enabled && item.category === 'TRACKING'
  return item.current_enabled && item.status !== 'PAUSED' && item.status !== 'COMPLETE'
}
export function isSuspectedStale(item: AnimeFollowSubscription, generatedAt: string) {
  if (!isTracking(item) || item.status === 'WAITING_FIRST' || !item.last_received_at) return false
  const elapsed = Date.parse(generatedAt) - Date.parse(item.last_progress_at ?? item.last_received_at)
  return item.suspected_stale && Number.isFinite(elapsed) && elapsed >= STALE_AFTER_MS
}
export function hasMissingData(item: AnimeFollowSubscription) {
  if (item.missing_reasons) return item.missing_reasons.length > 0
  return item.inventory?.status !== 'VERIFIED' || item.air_weekday === null || item.total_episodes === null || item.binding_status === 'UNBOUND'
}
export function matchesFollowFilter(item: AnimeFollowSubscription, filter: FollowFilter, generatedAt: string) {
  if (filter === 'ALL') return true
  if (filter === 'TRACKING') return isTracking(item)
  if (filter === 'ACTIVE') return item.history.some(isActiveAttempt)
  if (filter === 'ATTENTION') return item.history.some(event => issueReason(item, event))
  if (filter === 'GAPS') return hasGaps(item)
  if (filter === 'UNVERIFIED' || filter === 'NEEDS_FILL') return item.category === filter
  if (filter === 'STALE') return isSuspectedStale(item, generatedAt)
  if (filter === 'MISSING') return hasMissingData(item)
  return filter === 'COMPLETE' && item.category ? item.category === 'COMPLETE' : item.status === filter
}
export function matchesWeekday(item: AnimeFollowSubscription, day: WeekdayFilter) {
  if (day === 'ALL') return true
  const known = item.air_weekday !== null && item.air_weekday >= 1 && item.air_weekday <= 7
  return day === 'UNKNOWN' ? !known : known && item.air_weekday === day
}
export function taskPath(event: AnimeFollowEpisode) {
  return event.task_id ? `/tasks/anime/${encodeURIComponent(event.task_id)}` : null
}
export function formatFollowTime(value: string | null) {
  if (!value || !Number.isFinite(Date.parse(value))) return '暂无记录'
  return new Date(value).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
}
export function formatAirTime(airedAt: string | null, airDate: string | null) {
  return airedAt ? formatFollowTime(airedAt) : airDate ? `${airDate} · 仅日期` : '缺播出时刻'
}
export function formatDelay(minutes: number | null) {
  if (minutes === null || !Number.isFinite(minutes)) return '缺播出时刻'
  return minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${Math.round(minutes % 60)} 分` : `${Math.round(minutes)} 分钟`
}
export function episodeLabel(episode: number | null) {
  return episode === null ? '集号未知' : `E${String(episode).padStart(2, '0')}`
}
export function followEvents(subscriptions: AnimeFollowSubscription[]) {
  return subscriptions.flatMap(subscription => subscription.history.map((event, index) => ({
    subscription, event, key: `${subscription.rule_id}:${event.task_id ?? event.episode}:${index}`,
  }))).sort((a, b) => (Date.parse(b.event.task_created_at ?? b.event.first_received_at ?? '') || 0) - (Date.parse(a.event.task_created_at ?? a.event.first_received_at ?? '') || 0))
}

export function inventoryLabel(item: AnimeFollowSubscription) {
  const episodes = item.inventory?.status === 'VERIFIED' ? item.inventory.episodes : null
  if (!episodes) return '库存待核实'
  const showTotal = item.total_episodes && (item.total_basis === 'CONFIRMED' || item.total_basis === 'CATALOG')
  const count = showTotal ? `${episodes.length} / ${item.total_episodes}` : String(episodes.length)
  const basis = showTotal && item.total_basis === 'CATALOG' ? '（目录暂列）' : ''
  return `已收录 ${count} 集${basis}${episodes.length ? ' · 最高 ' + episodeLabel(episodes[episodes.length - 1]) : ''}`
}

export function shanghaiWeek(generatedAt: string) {
  const date = new Date(Date.parse(generatedAt) + 8 * 3600000)
  const today = date.getUTCDay() || 7
  const dates: Record<number, string> = {}
  if (Number.isFinite(date.getTime())) {
    for (let day = 1; day <= 7; day++) {
      dates[day] = new Date(date.getTime() + (day - today) * 86400000).toISOString().slice(5, 10)
    }
  }
  return { today, dates }
}

export function followCalendar(items: AnimeFollowSubscription[], generatedAt: string, filter: FollowFilter, search: string, selected: WeekdayFilter) {
  const keyword = search.trim().toLocaleLowerCase()
  const matches = items.filter(item => matchesFollowFilter(item, filter, generatedAt) &&
    (!keyword || [item.title, item.group, ...(item.sources?.map(source => source.group) ?? [])]
      .some(value => value?.toLocaleLowerCase().includes(keyword))))
  const { today, dates } = shanghaiWeek(generatedAt)
  const days: WeekdayFilter[] = [today, ...[1, 2, 3, 4, 5, 6, 7].filter(day => day !== today), 'UNKNOWN']
  const groups = days.map(day => ({ day, items: matches.filter(item => matchesWeekday(item, day)) }))
  const counts: Record<WeekdayFilter, number> = { ALL: matches.length, UNKNOWN: 0 }
  groups.forEach(group => { counts[group.day] = group.items.length })
  return {
    today, dates, counts, total: matches.length,
    groups: groups.filter(group => (selected === 'ALL' || group.day === selected) && group.items.length),
  }
}

export function isActiveAttempt(event: AnimeFollowEpisode) {
  return event.current_attempt !== false && isInProgress(event.status)
}

export function waitingForCollection(item: AnimeFollowSubscription, event: AnimeFollowEpisode) {
  return event.current_attempt !== false && event.source === 'BACKFILL' && event.status === 'SUCCEEDED'
    && !item.inventory?.episodes?.includes(event.episode)
    && Date.parse(item.inventory?.checked_at ?? '') - Date.parse(event.finished_at ?? '') < 120000
}

export function issueReason(item: AnimeFollowSubscription, event: AnimeFollowEpisode) {
  if (event.current_attempt === false || waitingForCollection(item, event)) return null
  const episodes = item.inventory?.status === 'VERIFIED' ? item.inventory.episodes : null
  if (episodes?.includes(event.episode)) return null
  if (event.status === 'SUCCEEDED' && episodes) return '原任务成功，Emby 未收录'
  if (needsAttention(event.status)) return taskProblem(event)
  return null
}

function hasGaps(item: AnimeFollowSubscription) {
  return item.current_enabled && !!item.missing_episodes?.length
}

export function followMetrics(items: AnimeFollowSubscription[], today: number) {
  const tracking = items.filter(isTracking)
  return {
    TRACKING: tracking.length,
    TODAY: tracking.filter(item => item.air_weekday === today).length,
    ACTIVE: items.reduce((total, item) => total + item.history.filter(isActiveAttempt).length, 0),
    GAPS: items.filter(hasGaps).length,
    ATTENTION: items.filter(item => item.history.some(event => issueReason(item, event))).length,
  }
}

export function taskLabel(event: AnimeFollowEpisode) {
  const status = taskStatusCopy[event.status] ?? '任务待核实'
  const stage = event.stage && stageCopy[event.stage]
  return stage && stage !== status && event.stage?.toUpperCase() !== event.status ? `${status} · ${stage}` : status
}

export function sourceLabel(event: AnimeFollowEpisode) {
  const source = event.source === 'BACKFILL' ? '补集' : event.source === 'AUTO' ? '自动追更' : null
  return source && event.source_group ? `${source} · ${event.source_group}` : source
}

export function episodeProgress(item: AnimeFollowSubscription) {
  const inventory = item.inventory?.status === 'VERIFIED' ? item.inventory.episodes : null
  const episodes = new Set([...(item.expected_episodes ?? []), ...(inventory ?? []), ...item.history.map(e => e.episode)])
  return [...episodes].sort((a, b) => a - b).map(episode => {
    const event = item.history.find(e => e.episode === episode && e.current_attempt !== false)
    const collected = inventory?.includes(episode)
    const active = event && isActiveAttempt(event)
    const issue = event && issueReason(item, event)
    const evidence = collected && item.library_sources?.find(row => row.episode === episode)
    const automatic = event?.status === 'SUCCEEDED' ? sourceLabel(event) : null
    const source = collected
      ? automatic ?? (evidence ? evidence.source === 'SEASON' ? '整季' : '手动' : '媒体库已有')
      : event && sourceLabel(event)
    const status = collected ? '已收录' : active ? '处理中'
      : item.upcoming_episodes?.includes(episode) ? '待播'
        : inventory && event?.status !== 'SUCCEEDED' && item.missing_episodes?.includes(episode) ? '缺集' : '待核实'
    const path = evidence && !automatic ? `/tasks/anime/${encodeURIComponent(evidence.task_id)}` : event && taskPath(event)
    return { episode, status, source, issue, event, path }
  })
}

export function executionStep(event: AnimeFollowEpisode) {
  if (event.status === 'SUCCEEDED') return 4
  if (/delivery|verify|refresh|identity_isolated/.test(event.stage ?? '')) return 3
  if (event.status === 'ORGANIZING' || event.stage === 'organizing' || /video|destination|整理/i.test(event.error_message ?? '')) return 2
  return event.status === 'PENDING' ? 0 : 1
}

export function taskProblem(event: AnimeFollowEpisode, detail = false) {
  const error = event.error_message ?? ''
  if (error.includes('Expected exactly one video')) return detail
    ? '未找到正片或找到多个视频，文件已保留。请核对资源或换源补集。' : '未能识别唯一正片，文件已保留'
  if (error.includes('OFFLINE_UNRESOLVED')) return detail
    ? '补集前将核实原下载，无法确认已停止时会跳过。' : '服务重启，云端结果待核实'
  if (/destination (already )?exists/i.test(error)) return detail
    ? '目录里已有同名视频，原文件与新下载均已保留。请核对任务和 Emby 收录情况。' : '已有同名文件，未覆盖'
  if (event.status === 'INTERRUPTED') return '原任务已中断'
  if (event.status === 'UNKNOWN') return '原任务待核实'
  return executionStep(event) === 3 ? '入库失败，请核查交付' : executionStep(event) === 2 ? '整理失败，请核对资源' : '下载失败，请核查原任务'
}
