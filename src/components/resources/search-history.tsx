import { X } from 'lucide-react'

import {
  getResourceSearchHistoryEntryKey,
  type ResourceSearchHistoryEntry,
} from '@/lib/resource-search-history'
import { cn } from '@/lib/utils'

type SearchHistoryProps = {
  entries: ResourceSearchHistoryEntry[]
  searchDisabled?: boolean
  onSelect: (entry: ResourceSearchHistoryEntry) => void
  onRemove: (entry: ResourceSearchHistoryEntry) => void
  onClear: () => void
}

function getContextLabel(entry: ResourceSearchHistoryEntry) {
  const sourcePrefix = entry.source === 'quark' ? '夸克 · ' : ''
  switch (entry.category) {
    case 'movie':
      return `${sourcePrefix}电影`
    case 'tv':
      return `${sourcePrefix}剧集`
    case 'variety':
      return `${sourcePrefix}综艺`
    case 'anime':
      return entry.animeMode === 'follow-subscription'
        ? `${sourcePrefix}动漫 · 追更`
        : `${sourcePrefix}动漫`
  }
}

export function SearchHistory({
  entries,
  searchDisabled = false,
  onSelect,
  onRemove,
  onClear,
}: SearchHistoryProps) {
  if (entries.length === 0) {
    return null
  }

  return (
    <section
      aria-label="最近搜索"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 pt-2.5 text-xs text-slate-500"
    >
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5" role="list">
        <span className="shrink-0 text-slate-400">最近搜索：</span>
        {entries.map((entry) => {
          const isTvLike =
            entry.category === 'tv' || entry.category === 'variety'
          const isQuark = entry.source === 'quark'

          return (
            <div
              key={getResourceSearchHistoryEntryKey(entry)}
              role="listitem"
              className="group inline-flex min-w-0 items-center overflow-hidden rounded-full border border-slate-200 bg-white transition hover:border-slate-300 hover:bg-slate-50/70"
            >
              <button
                type="button"
                disabled={searchDisabled}
                onClick={() => onSelect(entry)}
                className="flex min-w-0 items-center gap-1.5 py-1 pl-1.5 pr-1 text-left disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span
                  className={cn(
                    'shrink-0 rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold',
                    isQuark
                      ? 'bg-violet-50 text-violet-700'
                      : isTvLike
                        ? 'bg-blue-50 text-blue-700'
                        : 'bg-slate-100 text-slate-500',
                  )}
                >
                  {getContextLabel(entry)}
                </span>
                <span className="max-w-[11rem] truncate text-xs font-medium text-slate-700">
                  {entry.keyword}
                </span>
                {entry.seasonNumber ? (
                  <span className="shrink-0 text-[11px] font-semibold text-blue-600">
                    第 {entry.seasonNumber} 季
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                onClick={() => onRemove(entry)}
                aria-label={`删除搜索历史：${entry.keyword}`}
                className="mr-1 rounded-full p-0.5 text-slate-300 transition hover:bg-slate-200/70 hover:text-slate-600"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )
        })}
      </div>

      <button
        type="button"
        onClick={onClear}
        className="shrink-0 text-xs font-semibold text-slate-400 transition hover:text-slate-700"
      >
        清空
      </button>
    </section>
  )
}
