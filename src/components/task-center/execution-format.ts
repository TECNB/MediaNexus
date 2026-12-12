import type { TaskExecution } from '@/types/task-center'

export const card = 'min-w-0 rounded-2xl border border-slate-200 bg-white shadow-sm'
export const tones = {
  ok: 'border-emerald-100 bg-emerald-50 text-emerald-800',
  warn: 'border-amber-200 bg-amber-50 text-amber-900',
  bad: 'border-rose-200 bg-rose-50 text-rose-700',
  active: 'border-blue-100 bg-blue-50 text-blue-800',
  neutral: 'border-slate-200 bg-slate-50 text-slate-600',
}
export type Tone = keyof typeof tones

export function workTitle(title: string, season?: number | null) {
  if (season == null) return title
  return title.replace(/\s+(?:Season\s*|S)(\d+)$/i, (suffix, number) => Number(number) === season ? '' : suffix)
}

export function duration(ms: number | null) {
  if (ms == null || !Number.isFinite(ms) || ms < 0) return '未知'
  const minutes = Math.floor(ms / 60000)
  return `${minutes ? `${minutes} 分 ` : ''}${(ms % 60000) / 1000} 秒`
}

export function elapsed(milestones: TaskExecution['milestones'] | undefined, start: string, end: string) {
  const from = milestones?.[start]
  const to = milestones?.[end]
  return from != null && to != null && to >= from ? to - from : null
}

export const episodeLabel = (episode: number) => String(episode).padStart(2, '0')

export function magnetHint(value?: string | null) {
  if (!value) return '未记录'
  return value.split('、').map(part => {
    const hint = part.trim().match(/^(magnet:\?xt=urn:btih:|ed2k:)?([a-z0-9]{2,10})(?:…|\.{3}|\*+)([a-z0-9]{2,10})$/i)
    return hint ? `${hint[1] ?? ''}${hint[2]}…${hint[3]}` : '已脱敏'
  }).join('、')
}
