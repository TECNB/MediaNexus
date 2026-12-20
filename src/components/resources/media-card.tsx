import { useState } from 'react'
import { ArrowRight, Clapperboard, ExternalLink } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import type { MediaCardPresenceState } from '@/lib/resource-presence-queue'
import { cn } from '@/lib/utils'
import type {
  OpenListQualityTag,
  QuarkReleaseMediaType,
  ResourceReleaseSource,
  SearchableResourceItem,
  SeriesSearchItem,
} from '@/types/resources'

export type MediaCardAddStatus = 'idle' | 'loading' | 'success' | 'error'
export type MediaCardSeasonStatus =
  | 'loading'
  | 'success'
  | 'empty'
  | 'error'

type MediaCardProps = {
  item: SearchableResourceItem
  releaseSource?: ResourceReleaseSource
  quarkMediaType?: QuarkReleaseMediaType
  taskProductType?: 'SERIES' | 'ANIME'
  yearMatched?: boolean
  presence?: MediaCardPresenceState | null
  isAdmin?: boolean
  onRecheckPresence?: () => void
  onViewTask?: (taskId: string) => void
  addStatus?: MediaCardAddStatus
  matchLabel?: string
  onShowMatch?: () => void
  onStopMatch?: () => void
  addMessage?: string | null
  qualityTags?: OpenListQualityTag[]
  selectedQualityTag?: OpenListQualityTag
  seasonOptions?: number[]
  selectedSeasonNumber?: number | null
  seasonStatus?: MediaCardSeasonStatus
  seasonMessage?: string | null
  onQualityTagChange?: (
    item: SearchableResourceItem,
    qualityTag: OpenListQualityTag,
  ) => void
  onSeasonNumberChange?: (
    item: SeriesSearchItem,
    seasonNumber: number,
  ) => void
  onOpenListIngest?: (
    item: SearchableResourceItem,
    qualityTag: OpenListQualityTag,
    seasonNumber: number | null,
  ) => void
  onViewMore?: (
    item: SearchableResourceItem,
    qualityTag: OpenListQualityTag,
    seasonNumber: number | null,
  ) => void
}

function isSeriesSearchItem(
  item: SearchableResourceItem,
): item is SeriesSearchItem {
  return 'tvdb_id' in item
}

function getSeasonLabel(seasonNumber: number) {
  return `第 ${seasonNumber} 季`
}

export function MediaCard({
  item,
  releaseSource = 'prowlarr',
  quarkMediaType,
  taskProductType,
  yearMatched = false,
  presence = null,
  isAdmin = false,
  onRecheckPresence,
  onViewTask,
  addStatus = 'idle',
  addMessage = null,
  matchLabel,
  onShowMatch,
  onStopMatch,
  qualityTags = [],
  selectedQualityTag,
  seasonOptions = [],
  selectedSeasonNumber = null,
  seasonStatus,
  seasonMessage = null,
  onQualityTagChange,
  onSeasonNumberChange,
  onOpenListIngest,
  onViewMore,
}: MediaCardProps) {
  const [hasImageError, setHasImageError] = useState(false)
  const isSeriesItem = isSeriesSearchItem(item)
  const isQuarkSource = releaseSource === 'quark'
  const isAddLoading = addStatus === 'loading'
  const isAddSuccess = addStatus === 'success'
  const hasQualityTags = qualityTags.length > 0
  const activeQualityTag = selectedQualityTag ?? qualityTags[0]
  const activeSeasonStatus = seasonStatus ?? (isSeriesItem ? 'loading' : null)
  const activeSeasonNumber =
    isSeriesItem &&
    activeSeasonStatus === 'success' &&
    typeof selectedSeasonNumber === 'number' &&
    seasonOptions.includes(selectedSeasonNumber)
      ? selectedSeasonNumber
      : null

  const presenceStatus = presence?.status ?? null
  const canManageVersions =
    presenceStatus === 'in_library' &&
    isAdmin &&
    Boolean(presence?.status === 'in_library' && presence.data.manual_replacement_enabled)
  const embyUrl =
    presence?.status === 'in_library' &&
    typeof presence.data.emby_url === 'string' &&
    presence.data.emby_url.trim()
      ? presence.data.emby_url.trim()
      : null
  const activeTaskId =
    presence?.status === 'active_task' ? presence.taskId : null

  const isIngestDisabled =
    !onOpenListIngest ||
    isAddLoading ||
    isAddSuccess ||
    !activeQualityTag ||
    (isSeriesItem && typeof activeSeasonNumber !== 'number')
  const isViewMoreDisabled =
    !onViewMore ||
    !activeQualityTag ||
    (isSeriesItem && typeof activeSeasonNumber !== 'number')

  const posterSrc = item.poster?.trim()
  const originalTitle = item.original_title?.trim()
  const overview = item.overview?.trim()
  const showOriginalTitle = Boolean(
    originalTitle && originalTitle !== item.title,
  )
  const network = isSeriesItem ? item.network?.trim() : null
  const seriesType = isSeriesItem ? item.series_type?.trim() : null

  const ingestActionLabel = isQuarkSource
    ? '搜索夸克分享'
    : isSeriesItem
      ? typeof activeSeasonNumber === 'number'
        ? `第 ${activeSeasonNumber} 季入库`
        : taskProductType === 'ANIME'
          ? '动漫整季入库'
          : '剧集入库'
      : '电影入库'

  const mediaMeta = [
    isSeriesItem && typeof activeSeasonNumber === 'number'
      ? `第 ${activeSeasonNumber} 季`
      : null,
    showOriginalTitle ? originalTitle : null,
    network || seriesType,
  ].filter(Boolean)

  const addFeedbackTone =
    addStatus === 'error' ? 'text-rose-600' : 'text-emerald-600'
  const seasonStatusLabel =
    activeSeasonStatus === 'loading'
      ? '加载中…'
      : activeSeasonStatus === 'empty'
        ? '暂无季数'
        : activeSeasonStatus === 'error'
          ? '加载失败'
          : null

  const showSeasonSelect = isSeriesItem
  const showResolutionSelect =
    !isQuarkSource &&
    (presenceStatus === null ||
      presenceStatus === 'checking' ||
      presenceStatus === 'not_in_library' ||
      presenceStatus === 'unknown' ||
      canManageVersions)
  const hasActiveLocalMatch = Boolean(onShowMatch || matchLabel)

  function renderStatusPill() {
    if (presenceStatus === 'in_library') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          已收录
        </span>
      )
    }

    if (presenceStatus === 'active_task') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
          <span className="h-1.5 w-1.5 rounded-full bg-blue-600" />
          任务进行中
        </span>
      )
    }

    if (presenceStatus === 'unknown') {
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
          库存未知
        </span>
      )
    }

    return null
  }

  function renderActionsRow() {
    if (hasActiveLocalMatch) {
      return (
        <div
          className={cn(
            'grid gap-2',
            isQuarkSource ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_auto]',
          )}
        >
          <Button
            type="button"
            disabled={!onShowMatch && isIngestDisabled}
            onClick={() => {
              if (onShowMatch) return onShowMatch()
              if (activeQualityTag) {
                onOpenListIngest?.(item, activeQualityTag, activeSeasonNumber)
              }
            }}
            className="h-9 whitespace-nowrap rounded-[10px] bg-slate-950 px-3.5 text-xs font-semibold text-white shadow-none hover:bg-slate-800"
          >
            {matchLabel}
          </Button>

          {!isQuarkSource ? (
            <Button
              type="button"
              variant="outline"
              disabled={isViewMoreDisabled}
              onClick={() => {
                if (activeQualityTag) {
                  onViewMore?.(item, activeQualityTag, activeSeasonNumber)
                }
              }}
              className="h-9 rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
            >
              查看更多
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      )
    }

    if (presenceStatus === 'in_library') {
      if (isQuarkSource) {
        return (
          <div
            className={cn(
              'grid gap-2',
              embyUrl ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-1',
            )}
          >
            {embyUrl ? (
              <a
                href={embyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
              >
                在 Emby 查看
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            ) : null}
            <Button
              type="button"
              variant="outline"
              disabled={isIngestDisabled}
              onClick={() => {
                if (activeQualityTag) {
                  onOpenListIngest?.(item, activeQualityTag, activeSeasonNumber)
                }
              }}
              className="h-9 whitespace-nowrap rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
            >
              搜索夸克分享
            </Button>
          </div>
        )
      }

      if (canManageVersions) {
        return (
          <div
            className={cn(
              'grid gap-2',
              embyUrl || !isViewMoreDisabled
                ? 'grid-cols-[minmax(0,1fr)_auto]'
                : 'grid-cols-1',
            )}
          >
            {embyUrl ? (
              <>
                <a
                  href={embyUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
                >
                  在 Emby 查看
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isIngestDisabled}
                  onClick={() => {
                    if (activeQualityTag) {
                      onOpenListIngest?.(item, activeQualityTag, activeSeasonNumber)
                    }
                  }}
                  className="h-9 whitespace-nowrap rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
                >
                  管理版本
                </Button>
              </>
            ) : (
              <>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isIngestDisabled}
                  onClick={() => {
                    if (activeQualityTag) {
                      onOpenListIngest?.(item, activeQualityTag, activeSeasonNumber)
                    }
                  }}
                  className="h-9 whitespace-nowrap rounded-[10px] border-slate-200 px-3.5 text-xs font-semibold text-slate-800 shadow-none hover:bg-slate-100"
                >
                  管理版本
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isViewMoreDisabled}
                  onClick={() => {
                    if (activeQualityTag) {
                      onViewMore?.(item, activeQualityTag, activeSeasonNumber)
                    }
                  }}
                  className="h-9 rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
                >
                  查看更多
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </>
            )}
          </div>
        )
      }

      return (
        <div
          className={cn(
            'grid gap-2',
            embyUrl ? 'grid-cols-[minmax(0,1fr)_auto]' : 'grid-cols-1',
          )}
        >
          {embyUrl ? (
            <a
              href={embyUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-9 items-center justify-center gap-1.5 whitespace-nowrap rounded-[10px] border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-700 transition hover:bg-emerald-100"
            >
              在 Emby 查看
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={isViewMoreDisabled}
            onClick={() => {
              if (activeQualityTag) {
                onViewMore?.(item, activeQualityTag, activeSeasonNumber)
              }
            }}
            className="h-9 whitespace-nowrap rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
          >
            查看资源
          </Button>
        </div>
      )
    }

    if (presenceStatus === 'active_task' && activeTaskId) {
      return (
        <div
          className={cn(
            'grid gap-2',
            isQuarkSource ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_auto]',
          )}
        >
          <Button
            type="button"
            onClick={() => onViewTask?.(activeTaskId)}
            className="h-9 whitespace-nowrap rounded-[10px] border border-blue-200 bg-blue-50 px-3.5 text-xs font-semibold text-blue-700 shadow-none hover:bg-blue-100"
          >
            查看进度
          </Button>
          {!isQuarkSource ? (
            <Button
              type="button"
              variant="outline"
              disabled={isViewMoreDisabled}
              onClick={() => {
                if (activeQualityTag) {
                  onViewMore?.(item, activeQualityTag, activeSeasonNumber)
                }
              }}
              className="h-9 rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
            >
              查看更多
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          ) : null}
        </div>
      )
    }

    return (
      <div
        className={cn(
          'grid gap-2',
          isQuarkSource ? 'grid-cols-1' : 'grid-cols-[minmax(0,1fr)_auto]',
        )}
      >
        <Button
          type="button"
          disabled={isIngestDisabled}
          onClick={() => {
            if (activeQualityTag) {
              onOpenListIngest?.(item, activeQualityTag, activeSeasonNumber)
            }
          }}
          className="h-9 whitespace-nowrap rounded-[10px] bg-slate-950 px-3.5 text-xs font-semibold text-white shadow-none hover:bg-slate-800"
        >
          {isAddLoading ? '入库中…' : ingestActionLabel}
        </Button>

        {!isQuarkSource ? (
          <Button
            type="button"
            variant="outline"
            disabled={isViewMoreDisabled}
            onClick={() => {
              if (activeQualityTag) {
                onViewMore?.(item, activeQualityTag, activeSeasonNumber)
              }
            }}
            className="h-9 rounded-[10px] border-slate-200 px-3 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-100"
          >
            查看更多
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <article
      className={cn(
        'group overflow-hidden rounded-[22px] border bg-white p-3.5 transition sm:grid sm:grid-cols-[142px_minmax(0,1fr)] sm:gap-4',
        yearMatched
          ? 'border-blue-300 shadow-[0_10px_26px_rgba(37,99,235,0.07)]'
          : 'border-slate-200/70 shadow-[0_10px_28px_rgba(15,23,42,0.035)]',
      )}
    >
      <div className="relative aspect-[2/3] overflow-hidden rounded-[15px] bg-slate-100">
        {quarkMediaType ? (
          <span className="absolute left-2.5 top-2.5 z-10 rounded-md bg-slate-950/90 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.12em] text-white">
            {quarkMediaType}
          </span>
        ) : null}

        {posterSrc && !hasImageError ? (
          <img
            src={posterSrc}
            alt={item.title}
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
            onError={() => setHasImageError(true)}
          />
        ) : (
          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-slate-100 px-3 text-center text-slate-400">
            <Clapperboard className="h-8 w-8" />
            <span className="line-clamp-2 text-xs font-semibold text-slate-500">
              {item.title}
            </span>
          </div>
        )}
      </div>

      <div className="flex min-w-0 flex-col pt-3.5 sm:pt-0.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="inline text-[16px] font-semibold leading-snug text-slate-950">
              {item.title}
            </h3>
            {item.year ? (
              <span
                className={cn(
                  'ml-1.5 inline-block rounded-md px-1.5 py-0.5 align-baseline text-[11.5px] font-bold',
                  yearMatched
                    ? 'bg-blue-50 text-blue-700'
                    : 'bg-slate-100 text-slate-700',
                )}
              >
                {item.year}
              </span>
            ) : null}
          </div>
          {renderStatusPill()}
        </div>

        {mediaMeta.length > 0 ? (
          <p className="mt-1 truncate text-xs text-slate-400">
            {mediaMeta.join(' · ')}
          </p>
        ) : null}

        <p
          className="mt-2 overflow-hidden text-[12.5px] leading-5 text-slate-500 [display:-webkit-box] [-webkit-box-orient:vertical]"
          style={{ WebkitLineClamp: 2 }}
        >
          {overview || '暂无简介'}
        </p>

        {presence?.status === 'unknown' ? (
          <div className="mt-2 flex items-center gap-2 text-[11.5px] text-amber-700">
            <span>{presence.reason}</span>
            {onRecheckPresence ? (
              <button
                type="button"
                onClick={onRecheckPresence}
                className="font-semibold text-amber-700 underline-offset-2 hover:underline"
              >
                重试
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="mt-auto flex flex-col gap-2.5 pt-3">
          {showSeasonSelect || showResolutionSelect ? (
            <div
              className={cn(
                'grid gap-2',
                showSeasonSelect && showResolutionSelect
                  ? 'grid-cols-2'
                  : 'grid-cols-1',
              )}
            >
              {showSeasonSelect ? (
                <label className="space-y-1">
                  <span className="block text-[11px] font-semibold tracking-wide text-slate-400">
                    目标季
                  </span>
                  <SelectControl
                    value={activeSeasonNumber ?? ''}
                    onChange={(event) => {
                      const nextSeasonNumber = Number(event.target.value)
                      if (Number.isInteger(nextSeasonNumber)) {
                        onSeasonNumberChange?.(item, nextSeasonNumber)
                      }
                    }}
                    disabled={isAddLoading || activeSeasonStatus !== 'success'}
                    aria-label={`${item.title} 目标季`}
                    className="h-[34px] rounded-[10px] border-transparent bg-slate-100 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-200 focus:bg-white focus:ring-slate-900/10"
                  >
                    {activeSeasonStatus === 'success' ? (
                      seasonOptions.map((seasonNumber) => (
                        <option key={seasonNumber} value={seasonNumber}>
                          {getSeasonLabel(seasonNumber)}
                        </option>
                      ))
                    ) : (
                      <option value="">{seasonStatusLabel}</option>
                    )}
                  </SelectControl>
                </label>
              ) : null}

              {showResolutionSelect ? (
                <label className="space-y-1">
                  <span className="block text-[11px] font-semibold tracking-wide text-slate-400">
                    分辨率
                  </span>
                  <SelectControl
                    value={activeQualityTag ?? ''}
                    onChange={(event) => {
                      const nextQualityTag = event.target
                        .value as OpenListQualityTag
                      if (qualityTags.includes(nextQualityTag)) {
                        onQualityTagChange?.(item, nextQualityTag)
                      }
                    }}
                    disabled={isAddLoading || !hasQualityTags}
                    aria-label={`${item.title} 分辨率`}
                    className="h-[34px] rounded-[10px] border-transparent bg-slate-100 text-xs font-semibold text-slate-700 shadow-none hover:bg-slate-200 focus:bg-white focus:ring-slate-900/10"
                  >
                    {hasQualityTags ? (
                      qualityTags.map((qualityTag) => (
                        <option key={qualityTag} value={qualityTag}>
                          {qualityTag}
                        </option>
                      ))
                    ) : (
                      <option value="">分辨率</option>
                    )}
                  </SelectControl>
                </label>
              ) : null}
            </div>
          ) : null}

          {isSeriesItem && seasonMessage ? (
            <p
              className={cn(
                'text-xs font-medium',
                activeSeasonStatus === 'error'
                  ? 'text-rose-600'
                  : 'text-slate-400',
              )}
            >
              {seasonMessage}
            </p>
          ) : null}

          {renderActionsRow()}

          {addMessage ? (
            <div className="flex items-center justify-between gap-2 text-xs font-medium">
              <p className={addFeedbackTone}>{addMessage}</p>
              {onStopMatch ? (
                <button
                  type="button"
                  className="shrink-0 text-slate-500 hover:text-rose-600"
                  aria-label={`停止匹配 ${item.title}`}
                  onClick={onStopMatch}
                >
                  停止
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </article>
  )
}
