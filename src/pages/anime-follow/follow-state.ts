import type { AnimeFollowEpisode, AnimeFollowSubscription } from '@/types/anime-follow'

export type FollowFilter = 'ALL' | 'TRACKING' | 'ACTIVE' | 'STALE' | 'MISSING' | 'PAUSED' | 'COMPLETE' | 'WAITING_FIRST'
export type WeekdayFilter = number | 'ALL' | 'UNKNOWN'
export const FOLLOW_TASKS_PATH = '/tasks?product_type=ANIME&source_type=AUTOBANGUMI'
export const STALE_AFTER_MS = 7 * 24 * 60 * 60 * 1000

export const followStatusCopy: Record<string, string> = {
  PAUSED: '已暂停 / 归档', COMPLETE: '已完结', WAITING_FIRST: '等待首次收种', TRACKING: '追踪中', STALE: '疑似停更',
}
export const taskStatusCopy: Record<string, string> = {
  PENDING: '等待中', SUBMITTED: '已提交', DOWNLOADING: '下载中', ORGANIZING: '整理中',
  SUCCEEDED: '已入库', PARTIAL_SUCCESS: '部分完成', FAILED: '失败', INTERRUPTED: '已中断', UNKNOWN: '任务状态未知',
}
export const stageCopy: Record<string, string> = {
  created: '任务创建', submitted: '已提交', downloading: '下载中', organizing: '整理中',
  succeeded: '已入库', done: '已完成', failed: '失败', interrupted: '已中断',
}
export function isInProgress(status: string) {
  return ['PENDING', 'SUBMITTED', 'DOWNLOADING', 'ORGANIZING'].includes(status)
}
export function needsAttention(status: string) {
  return ['FAILED', 'INTERRUPTED', 'PARTIAL_SUCCESS', 'UNKNOWN'].includes(status)
}
export function isTracking(item: AnimeFollowSubscription) {
  return item.current_enabled && item.status !== 'PAUSED' && item.status !== 'COMPLETE'
}
export function isSuspectedStale(item: AnimeFollowSubscription, generatedAt: string) {
  if (!isTracking(item) || item.status === 'WAITING_FIRST' || !item.last_received_at) return false
  const elapsed = Date.parse(generatedAt) - Date.parse(item.last_received_at)
  return item.suspected_stale && Number.isFinite(elapsed) && elapsed >= STALE_AFTER_MS
}
export function hasMissingData(item: AnimeFollowSubscription) {
  return item.last_aired_at === null || item.delay_minutes === null || item.delivered_count === null || item.binding_status === 'UNBOUND'
}
export function matchesFollowFilter(item: AnimeFollowSubscription, filter: FollowFilter, generatedAt: string) {
  if (filter === 'ALL') return true
  if (filter === 'TRACKING') return isTracking(item)
  if (filter === 'ACTIVE') return item.history.some(event => isInProgress(event.status) || needsAttention(event.status))
  if (filter === 'STALE') return isSuspectedStale(item, generatedAt)
  if (filter === 'MISSING') return hasMissingData(item)
  return item.status === filter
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
  return new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false })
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
  }))).sort((a, b) => (Date.parse(b.event.first_received_at ?? '') || 0) - (Date.parse(a.event.first_received_at ?? '') || 0))
}
