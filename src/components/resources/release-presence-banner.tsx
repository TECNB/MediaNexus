import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, RefreshCw } from 'lucide-react'

import type { MediaLibraryPresenceData } from '@/types/resources'

export type PresenceWithLinks = MediaLibraryPresenceData & {
  active_task_id?: string | null
  emby_url?: string | null
}

type Props = {
  mediaType: 'movie' | 'series'
  title: string
  seasonNumber?: number | null
  status: 'idle' | 'loading' | 'success' | 'error'
  presence: PresenceWithLinks | null
  onRetry?: () => void
}

function safeExternalUrl(url: string | null | undefined) {
  if (!url) return null
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.toString() : null
  } catch {
    return null
  }
}

export function ReleasePresenceBanner({
  mediaType,
  title,
  seasonNumber,
  status,
  presence,
  onRetry,
}: Props) {
  if (status === 'idle') return null

  if (status === 'loading') {
    return (
      <div
        role="status"
        className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600"
      >
        <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin text-slate-400" />
        <span>正在核对媒体库库存状态…</span>
      </div>
    )
  }

  const activeTaskId = presence?.active_task_id?.trim() || null
  if (activeTaskId) {
    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-xs text-blue-900"
      >
        <span>
          <strong>任务进行中</strong> · 当前目标已有活动入库任务，完成前暂不支持重复提交。
        </span>
        <Link
          to={`/tasks/${presence?.active_task_type ?? mediaType}/${encodeURIComponent(activeTaskId)}`}
          className="font-semibold text-blue-700 underline underline-offset-2 hover:text-blue-900"
        >
          查看进度 →
        </Link>
      </div>
    )
  }

  if (presence?.replacement_conflict) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
      >
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>{presence.replacement_conflict}</span>
        </span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 font-semibold text-amber-900 underline underline-offset-2"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            重试核对
          </button>
        )}
      </div>
    )
  }

  if (status === 'error' || !presence || !presence.check_available) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
      >
        <span className="inline-flex items-center gap-1.5">
          <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
          <span>
            <strong>库存未知</strong> · 暂未能核实媒体库状态，暂不授权替换现有版本。
          </span>
        </span>
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-1 font-semibold text-amber-900 underline underline-offset-2"
          >
            <RefreshCw aria-hidden="true" className="h-3 w-3" />
            重试核对
          </button>
        )}
      </div>
    )
  }

  if (presence.exists) {
    const matchedTitle = presence.matched_title?.trim() || title
    const targetName =
      mediaType === 'series' && (presence.season_number ?? seasonNumber)
        ? `《${matchedTitle}》第 ${presence.season_number ?? seasonNumber} 季`
        : `《${matchedTitle}》`
    const versionSummary = presence.versions?.length
      ? presence.versions.length === 1
        ? presence.versions[0].label
        : `已有 ${presence.versions.length} 个版本`
      : null
    const embyUrl = safeExternalUrl(presence.emby_url)

    return (
      <div
        role="status"
        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs text-emerald-900"
      >
        <span className="inline-flex items-center gap-1.5">
          <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
          <span>
            <strong>已收录</strong> · {targetName}
            {versionSummary ? `（${versionSummary}）` : ''}
            {!presence.manual_replacement_enabled ? ' · 普通用户无法重复入库。' : ''}
          </span>
        </span>
        <div className="flex items-center gap-3">
          {embyUrl && (
            <a
              href={embyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-emerald-800 underline underline-offset-2 hover:text-emerald-950"
            >
              在 Emby 查看
              <ExternalLink aria-hidden="true" className="h-3 w-3" />
            </a>
          )}
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1 font-medium text-emerald-800 hover:underline"
            >
              刷新状态
            </button>
          )}
        </div>
      </div>
    )
  }

  return null
}
