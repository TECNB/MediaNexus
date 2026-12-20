import { ReleasePicker } from '@/components/resources/release-picker'
import type { EpisodeMatches, ReleasePart } from '@/types/resources'
import { formatSizeBytes } from '@/lib/release-size'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CloudUpload,
  Database,
  Loader2,
  RefreshCw,
} from 'lucide-react'

import { supplyBgmOperation } from '@/lib/api/bgm-wishlist'
import { PageContainer } from '@/components/layout/page-container'
import { QuarkReleasePanel } from '@/components/resources/quark-release-panel'
import { ReleaseEpisodeCoverage } from '@/components/resources/release-episode-coverage'
import { ReleasePresenceBanner, type PresenceWithLinks } from '@/components/resources/release-presence-banner'
import { ReleaseReviewBadges, ReleaseReviewDetails } from '@/components/resources/release-review'
import { ReleaseComparisonProgress } from '@/components/resources/release-comparison-progress'
import { isReleaseSelectionDisabled, requiresUnverifiedRisk, unverifiedReleaseWarning } from '@/lib/release-selection'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import {
  checkMediaLibraryPresence,
  createMovieReleaseOpenListIngest,
  createSeriesReleaseOpenListIngest,
  submitSeriesParts,
  isRequestCanceledError,
  firstReleaseBatch,
  refreshMovieReleases,
  refreshSeriesReleases,
  searchMovieReleases,
  searchSeriesReleases,
} from '@/lib/api/resources'
import {
  getOpenListReleaseRetryContext,
  retryOpenListWithSelectedRelease,
} from '@/lib/api/task-center'
import { formatElapsedMessage, useElapsedNow } from '@/lib/use-elapsed-time'
import { checkMediaLibraryIngestAllowed } from '@/lib/media-library-presence'
import { cn } from '@/lib/utils'
import type {
  OpenListQualityTag,
  ProwlarrRelease,
  ReleaseComparison,
  ResourcePublishPageState,
  SearchableResourceItem,
  SeriesSearchItem,
} from '@/types/resources'
import type { OpenListReleaseRetryContext } from '@/types/task-center'

type ResolutionFilter = 'all' | OpenListQualityTag | 'unknown'
type DynamicFilter = 'all' | 'dolby_vision' | 'hdr' | 'sdr' | 'unmarked'
type LoadStatus = 'loading' | 'success' | 'error'

const RESOLUTION_FILTERS: Array<{
  value: ResolutionFilter
  label: string
}> = [
  { value: 'all', label: '不限' },
  { value: '2160p', label: '2160p' },
  { value: '1080p', label: '1080p' },
  { value: '720p', label: '720p' },
  { value: 'unknown', label: '未知' },
]

const DYNAMIC_FILTERS: Array<{ value: DynamicFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'dolby_vision', label: 'Dolby Vision' },
  { value: 'hdr', label: 'HDR' },
  { value: 'sdr', label: 'SDR' },
  { value: 'unmarked', label: '未标注' },
]


function isSeriesSearchItem(
  item: SearchableResourceItem,
): item is SeriesSearchItem {
  return 'tvdb_id' in item
}

function getTaskRoute(mediaType: 'movie' | 'series', taskId: string) {
  return `/tasks/${mediaType}/${encodeURIComponent(taskId)}`
}

function getSeasonLabel(seasonNumber: number) {
  return `S${String(seasonNumber).padStart(2, '0')}`
}




function matchesResolution(
  release: ProwlarrRelease,
  filter: ResolutionFilter,
) {
  if (filter === 'all') {
    return true
  }
  if (filter === 'unknown') {
    return release.resolution_tags.length === 0
  }
  return release.resolution_tags.includes(filter)
}

function matchesDynamic(release: ProwlarrRelease, filter: DynamicFilter) {
  if (filter === 'all') {
    return true
  }
  if (filter === 'unmarked') {
    return release.dynamic_range_tags.length === 0
  }
  if (filter === 'hdr') {
    return release.dynamic_range_tags.some((tag) =>
      ['hdr10_plus', 'hdr10', 'hdr', 'hlg'].includes(tag),
    )
  }
  return release.dynamic_range_tags.includes(filter)
}

function releaseKey(release: ProwlarrRelease, index: number) {
  return `${index}:${release.indexer_id}:${release.download_ref}`
}


function retryContextPageState(
  context: OpenListReleaseRetryContext,
): ResourcePublishPageState {
  const commonItem = {
    id: context.task_id,
    title: context.title,
    original_title: context.original_title,
    year: context.year,
    overview: '',
    poster: null,
    tmdb_id: context.tmdb_id,
    imdb_id: null,
    status: null,
  }
  const qualityTag = context.quality_tag ?? '1080p'

  if (context.task_type === 'MOVIE') {
    return {
      mediaType: 'movie',
      item: commonItem,
      submittedTerm: context.title,
      qualityTag,
      seasonNumber: null,
      seasonOptions: [],
    }
  }

  const seasonNumber = context.season_number ?? 1
  return {
    mediaType: 'series',
    item: {
      ...commonItem,
      year: null,
      tvdb_id: null,
      network: null,
      series_type: null,
      status: '',
    },
    submittedTerm: context.title,
    qualityTag,
    seasonNumber,
    seasonOptions: [seasonNumber],
    taskProductType: context.product_type === 'ANIME' ? 'ANIME' : 'SERIES',
  }
}

function MissingState() {
  return (
    <PageContainer
      title="发布资源选择"
      description="请从资源搜索结果的“查看更多”进入。"
    >
      <div className="rounded-lg bg-white px-8 py-12">
        <AlertTriangle className="h-8 w-8 text-amber-500" />
        <p className="mt-4 text-lg font-semibold text-slate-950">
          缺少资源信息
        </p>
        <Link
          to="/resources"
          className="mt-6 inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2 text-sm font-semibold text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          返回资源搜索
        </Link>
      </div>
    </PageContainer>
  )
}

export function ResourcePublishPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const routePageState = location.state as ResourcePublishPageState | null
  const retryParams = useMemo(() => new URLSearchParams(location.search), [location.search])
  const retryTaskType = retryParams.get('retry_task_type')
  const retryTaskId = retryParams.get('retry_task_id')
  const [retryContextState, setRetryContextState] = useState<{
    status: 'idle' | 'loading' | 'success' | 'error'
    context: OpenListReleaseRetryContext | null
    message: string | null
  }>({
    status: retryTaskType && retryTaskId ? 'loading' : 'idle',
    context: null,
    message: null,
  })
  const pageState = useMemo(
    () =>
      routePageState ??
      (retryContextState.context
        ? retryContextPageState(retryContextState.context)
        : null),
    [retryContextState.context, routePageState],
  )
  const item = pageState?.item ?? null
  const mediaType = pageState?.mediaType ?? null
  const isAnimeSeason = pageState?.taskProductType === 'ANIME'
  const releaseSource =
    retryContextState.context
      ? 'prowlarr'
      : (pageState?.releaseSource ?? 'prowlarr')
  const quarkMediaType =
    pageState?.quarkMediaType ??
    (mediaType === 'movie' ? 'MOVIE' : isAnimeSeason ? 'ANIME' : 'SERIES')
  const [seasonNumber, setSeasonNumber] = useState(
    pageState?.seasonNumber ?? 1,
  )
  const [resolutionFilter, setResolutionFilter] =
    useState<ResolutionFilter>('all')
  const [dynamicFilter, setDynamicFilter] = useState<DynamicFilter>('all')
  const activeReleaseSearchControllerRef = useRef<AbortController | null>(null)
  const releaseSearchRequestIdRef = useRef(0)
  const [loadState, setLoadState] = useState<{
    status: LoadStatus
    query: string
    items: ProwlarrRelease[]
    comparison?: ReleaseComparison | null
    message: string | null
    startedAt: number | null
  }>({
    status: 'loading',
    query: '',
    items: [],
    message: null,
    startedAt: Date.now(),
  })
  const [submitState, setSubmitState] = useState<{
    keys: string[]
    failedRef?: string
    message: string | null
  }>({
    keys: [],
    message: null,
  })
  const presenceRequestIdRef = useRef(0)
  const [presenceRevision, setPresenceRevision] = useState(0)
  const [presenceState, setPresenceState] = useState<{
    status: 'idle' | 'loading' | 'success' | 'error'
    data: PresenceWithLinks | null
  }>({
    status: 'idle',
    data: null,
  })

  useEffect(() => {
    if (typeof pageState?.seasonNumber === 'number') {
      setSeasonNumber(pageState.seasonNumber)
    }
  }, [pageState?.seasonNumber])

  useEffect(() => {
    if (!retryTaskType || !retryTaskId) {
      return
    }
    const controller = new AbortController()
    setRetryContextState({ status: 'loading', context: null, message: null })
    void getOpenListReleaseRetryContext(
      retryTaskType,
      retryTaskId,
      controller.signal,
    )
      .then((context) => {
        setRetryContextState({ status: 'success', context, message: null })
      })
      .catch((error) => {
        if (controller.signal.aborted || isRequestCanceledError(error)) {
          return
        }
        setRetryContextState({
          status: 'error',
          context: null,
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '发布资源恢复上下文加载失败。',
        })
      })
    return () => controller.abort()
  }, [retryTaskId, retryTaskType])

  useEffect(() => {
    if (
      releaseSource !== 'prowlarr' ||
      !pageState ||
      !item ||
      (mediaType !== 'movie' && mediaType !== 'series') ||
      (mediaType === 'series' && !isSeriesSearchItem(item)) ||
      (mediaType === 'movie' && typeof item.year !== 'number')
    ) {
      return
    }

    const requestId = releaseSearchRequestIdRef.current + 1
    releaseSearchRequestIdRef.current = requestId
    activeReleaseSearchControllerRef.current?.abort()
    const controller = new AbortController()
    activeReleaseSearchControllerRef.current = controller
    setLoadState({
      status: 'loading', query: '', items: [], comparison: null,
      message: null, startedAt: Date.now(),
    })
    setSubmitState({ keys: [], message: null })

    const seriesItem = isSeriesSearchItem(item) ? item : null
    const request =
      mediaType === 'movie'
        ? searchMovieReleases(
            {
              tmdb_id: item.tmdb_id,
              imdb_id: item.imdb_id,
              title: item.title,
              original_title: item.original_title,
              year: item.year as number,
              quality: pageState.qualityTag,
            },
          )
        : seriesItem
          ? searchSeriesReleases(
              {
                tvdb_id: seriesItem.tvdb_id,
                tmdb_id: seriesItem.tmdb_id,
                imdb_id: seriesItem.imdb_id,
                title: seriesItem.title,
                original_title: seriesItem.original_title,
                season_number: seasonNumber,
                quality: pageState.qualityTag,
              },
            )
          : Promise.reject(
              new Error(
                isAnimeSeason ? '缺少动漫整季资源信息。' : '缺少剧集资源信息。',
              ),
            )

    void firstReleaseBatch(request, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || releaseSearchRequestIdRef.current !== requestId) {
          return
        }
        setLoadState({
          status: 'success',
          query: data.query,
          items: data.items,
          comparison: data.comparison,
          message: null,
          startedAt: null,
        })
      })
      .catch((error) => {
        if (
          releaseSearchRequestIdRef.current !== requestId ||
          controller.signal.aborted ||
          isRequestCanceledError(error)
        ) {
          return
        }
        setLoadState({
          status: 'error',
          query: '',
          items: [],
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '发布资源加载失败，请稍后重试。',
          startedAt: null,
        })
      })

    return () => controller.abort()
  }, [isAnimeSeason, item, mediaType, pageState, releaseSource, seasonNumber])

  useEffect(
    () => () => {
      activeReleaseSearchControllerRef.current?.abort()
    },
    [],
  )

  useEffect(() => {
    if (
      releaseSource !== 'prowlarr' ||
      retryContextState.context ||
      pageState?.bgmOperation ||
      !pageState ||
      !item ||
      (mediaType !== 'movie' && mediaType !== 'series')
    ) {
      presenceRequestIdRef.current += 1
      setPresenceState({ status: 'idle', data: null })
      return
    }

    const requestId = presenceRequestIdRef.current + 1
    presenceRequestIdRef.current = requestId
    setPresenceState((current) => ({ status: 'loading', data: current.data }))

    void checkMediaLibraryPresence({
      manual_category: mediaType === 'movie' ? 'MOVIE' : isAnimeSeason ? 'ANIME' : 'TV',
      media_type: mediaType,
      tmdb_id: item.tmdb_id,
      season_number: mediaType === 'series' ? seasonNumber : null,
    })
      .then((data) => {
        if (presenceRequestIdRef.current !== requestId) return
        setPresenceState({ status: 'success', data: data as PresenceWithLinks })
      })
      .catch(() => {
        if (presenceRequestIdRef.current !== requestId) return
        setPresenceState({ status: 'error', data: null })
      })
  }, [isAnimeSeason, item, mediaType, pageState, presenceRevision, releaseSource, retryContextState.context, seasonNumber])

  const filteredItems = useMemo(
    () =>
      loadState.items.filter(
        (release) =>
          matchesResolution(release, resolutionFilter) &&
          matchesDynamic(release, dynamicFilter),
      ),
    [dynamicFilter, loadState.items, resolutionFilter],
  )
  const loadElapsedNow = useElapsedNow(
    loadState.status === 'loading' && typeof loadState.startedAt === 'number',
  )
  const loadMessage = formatElapsedMessage(
    '正在加载磁力发布资源…',
    loadState.startedAt,
    loadElapsedNow,
  )

  if (retryContextState.status === 'loading') {
    return (
      <PageContainer title="重新选择发布资源" description="正在恢复原任务上下文。">
        <div className="rounded-lg bg-white px-8 py-16 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-slate-400" />
          <p className="mt-4 text-sm font-medium text-slate-500">
            正在读取标题、季度、质量偏好与原发布信息…
          </p>
        </div>
      </PageContainer>
    )
  }

  if (retryContextState.status === 'error') {
    return (
      <PageContainer title="重新选择发布资源" description="原任务上下文无法读取。">
        <div className="rounded-lg bg-white px-8 py-12">
          <AlertTriangle className="h-8 w-8 text-rose-500" />
          <p className="mt-4 text-lg font-semibold text-slate-950">无法恢复任务</p>
          <p className="mt-2 text-sm text-slate-500">{retryContextState.message}</p>
          <Link to="/tasks" className="mt-6 inline-flex items-center gap-2 text-sm font-semibold text-slate-950">
            <ArrowLeft className="h-4 w-4" />返回任务中心
          </Link>
        </div>
      </PageContainer>
    )
  }

  if (
    !pageState ||
    !item ||
    (mediaType !== 'movie' && mediaType !== 'series') ||
    (mediaType === 'series' && !isSeriesSearchItem(item)) ||
    (mediaType === 'movie' && typeof item.year !== 'number')
  ) {
    return <MissingState />
  }

  const isSeriesItem = isSeriesSearchItem(item)
  const seasonOptions =
    pageState.seasonOptions.length > 0 ? pageState.seasonOptions : [1]
  const targetLabel =
    mediaType === 'series'
      ? getSeasonLabel(seasonNumber)
      : String(item.year ?? '年份未知')

  const resolutionCounts = RESOLUTION_FILTERS.reduce<
    Record<ResolutionFilter, number>
  >(
    (counts, option) => {
      counts[option.value] = loadState.items.filter(
        (release) =>
          matchesDynamic(release, dynamicFilter) &&
          matchesResolution(release, option.value),
      ).length
      return counts
    },
    { all: 0, '2160p': 0, '1080p': 0, '720p': 0, unknown: 0 },
  )

  const dynamicCounts = DYNAMIC_FILTERS.reduce<Record<DynamicFilter, number>>(
    (counts, option) => {
      counts[option.value] = loadState.items.filter(
        (release) =>
          matchesResolution(release, resolutionFilter) &&
          matchesDynamic(release, option.value),
      ).length
      return counts
    },
    { all: 0, dolby_vision: 0, hdr: 0, sdr: 0, unmarked: 0 },
  )

  const visibleResolutionFilters = RESOLUTION_FILTERS.filter(
    (option) => option.value === 'all' || resolutionCounts[option.value] > 0 || resolutionFilter === option.value,
  )
  const visibleDynamicFilters = DYNAMIC_FILTERS.filter(
    (option) => option.value === 'all' || dynamicCounts[option.value] > 0 || dynamicFilter === option.value,
  )
  const showResolutionFilters = visibleResolutionFilters.length > 2 || resolutionFilter !== 'all'
  const showDynamicFilters = visibleDynamicFilters.length > 2 || dynamicFilter !== 'all'

  const presence = presenceState.data
  const presenceChecked = !retryContextState.context && !pageState.bgmOperation
  const presenceBlocked = presenceChecked && Boolean(
    presenceState.status === 'loading' ||
    presence?.active_task_id ||
    presence?.replacement_conflict ||
    (presence?.check_available && presence?.exists && !presence?.manual_replacement_enabled),
  )
  const presenceVersions =
    presenceChecked && presence?.check_available && presence?.manual_replacement_enabled
      ? presence.versions
      : undefined
  const presenceReplacementVersion =
    presenceChecked && presence?.check_available && presence?.manual_replacement_enabled
      ? presence.replacement_version
      : undefined

  function handleRefreshReleases() {
    if (!pageState || !item) {
      return
    }

    const requestId = releaseSearchRequestIdRef.current + 1
    releaseSearchRequestIdRef.current = requestId
    activeReleaseSearchControllerRef.current?.abort()
    const controller = new AbortController()
    activeReleaseSearchControllerRef.current = controller
    const seriesItem = isSeriesSearchItem(item) ? item : null

    setLoadState((current) => ({
      ...current, status: 'loading', comparison: null,
      message: null, startedAt: Date.now(),
    }))
    setSubmitState({ keys: [], message: null })
    if (!retryContextState.context && !pageState.bgmOperation) {
      setPresenceRevision((current) => current + 1)
    }

    const request =
      mediaType === 'movie'
        ? refreshMovieReleases(
            {
              tmdb_id: item.tmdb_id,
              imdb_id: item.imdb_id,
              title: item.title,
              original_title: item.original_title,
              year: item.year as number,
              quality: pageState.qualityTag,
            },
          )
        : seriesItem
          ? refreshSeriesReleases(
              {
                tvdb_id: seriesItem.tvdb_id,
                tmdb_id: seriesItem.tmdb_id,
                imdb_id: seriesItem.imdb_id,
                title: seriesItem.title,
                original_title: seriesItem.original_title,
                season_number: seasonNumber,
                quality: pageState.qualityTag,
              },
            )
          : Promise.reject(
              new Error(
                isAnimeSeason ? '缺少动漫整季资源信息。' : '缺少剧集资源信息。',
              ),
            )

    void firstReleaseBatch(request, controller.signal)
      .then((data) => {
        if (controller.signal.aborted || releaseSearchRequestIdRef.current !== requestId) {
          return
        }
        setLoadState({
          status: 'success',
          query: data.query,
          items: data.items,
          comparison: data.comparison,
          message: null,
          startedAt: null,
        })
      })
      .catch((error) => {
        if (
          releaseSearchRequestIdRef.current !== requestId ||
          controller.signal.aborted ||
          isRequestCanceledError(error)
        ) {
          return
        }
        setLoadState({
          status: 'error',
          query: '',
          items: [],
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '发布资源刷新失败，请稍后重试。',
          startedAt: null,
        })
      })
  }

  async function handleSubmit(
    release: ProwlarrRelease,
    key: string,
    matches?: EpisodeMatches,
    parts?: ReleasePart[],
    replacementVersion?: string,
  ) {
    if (mediaType !== 'movie' && mediaType !== 'series') {
      return
    }
    const activeMediaType = mediaType
    if (loadState.status !== 'success') return
    const requestId = releaseSearchRequestIdRef.current
    const signal = activeReleaseSearchControllerRef.current?.signal
    if (isReleaseSelectionDisabled(release, !pageState?.bgmOperation)) return
    const acceptUnverifiedRisk = requiresUnverifiedRisk(release)
    if (acceptUnverifiedRisk && !window.confirm(unverifiedReleaseWarning)) return

    setSubmitState((current) => ({
      keys: [...current.keys, key],
      message: null,
    }))

    if (!retryContextState.context) {
      const presenceParams = {
        media_type: activeMediaType,
        manual_category: pageState?.bgmOperation ? undefined : activeMediaType === 'movie' ? 'MOVIE' as const : isAnimeSeason ? 'ANIME' as const : 'TV' as const,
        tmdb_id: item!.tmdb_id,
        season_number:
          activeMediaType === 'series' ? seasonNumber : null,
      }

      if (replacementVersion) {
        try {
          const latestPresence = (await checkMediaLibraryPresence(presenceParams)) as PresenceWithLinks
          if (signal?.aborted || releaseSearchRequestIdRef.current !== requestId) return
          setPresenceState({ status: 'success', data: latestPresence })
          const conflictMessage = latestPresence.active_task_id
            ? '当前目标已有进行中的入库任务，暂不支持重复提交。'
            : latestPresence.replacement_conflict
              ? latestPresence.replacement_conflict
              : !latestPresence.check_available
                ? '媒体库库存暂不可核实，无法执行新增或替换版本，请先重试核对。'
                : latestPresence.exists && !latestPresence.manual_replacement_enabled
                  ? '当前账号无权执行多版本或替换操作。'
                  : null
          if (conflictMessage) {
            setSubmitState((current) => ({
              keys: current.keys.filter((itemKey) => itemKey !== key),
              failedRef: release.download_ref,
              message: conflictMessage,
            }))
            return
          }
        } catch {
          if (signal?.aborted || releaseSearchRequestIdRef.current !== requestId) return
          setPresenceState({ status: 'error', data: null })
          setSubmitState((current) => ({
            keys: current.keys.filter((itemKey) => itemKey !== key),
            failedRef: release.download_ref,
            message: '提交前复核媒体库库存失败，暂不执行版本替换，请重试核对。',
          }))
          return
        }
      } else {
        const isIngestAllowed = await checkMediaLibraryIngestAllowed(
          presenceParams,
          item!.title,
        )
        if (!isIngestAllowed) {
          setSubmitState((current) => ({
            keys: current.keys.filter((itemKey) => itemKey !== key),
            message: null,
          }))
          return
        }
      }
    }

    if (signal?.aborted || releaseSearchRequestIdRef.current !== requestId) return

    const commonPayload = {
      ...(replacementVersion ? { replacement_version: replacementVersion } : {}),
      ...(acceptUnverifiedRisk ? { accept_unverified_risk: true } : {}),
      title: item!.title,
      original_title: item!.original_title,
      tmdb_id: item!.tmdb_id,
      release_title: release.title,
      indexer: release.indexer,
      size: release.size,
      indexer_id: release.indexer_id,
      download_ref: release.download_ref,
      resolution_tags: release.resolution_tags,
      dynamic_range_tags: release.dynamic_range_tags,
    }

    const bgm = pageState?.bgmOperation
    const request = bgm
      ? supplyBgmOperation(bgm.operationId, bgm.subjectId, {
          mediaType: activeMediaType === 'movie' ? 'MOVIE' : 'SERIES', tmdbId: item!.tmdb_id!,
          seasonNumber: activeMediaType === 'series' ? seasonNumber : null,
        }, release, acceptUnverifiedRisk).then((operation) => `/automation/${operation.source.provider === 'DOUBAN' ? 'douban' : 'bgm'}-wishlist?operation=${encodeURIComponent(operation.id)}`)
      : retryContextState.context
      ? retryOpenListWithSelectedRelease(
          retryContextState.context.task_type,
          retryContextState.context.task_id,
          release,
          acceptUnverifiedRisk,
          activeMediaType === 'series' ? matches : undefined,
          parts?.[0]?.selection,
        ).then((task) => task.detail_path)
      : activeMediaType === 'movie'
        ? createMovieReleaseOpenListIngest({
            ...commonPayload,
            year: item!.year as number,
          }).then((task) => getTaskRoute(activeMediaType, task.id))
        : parts ? submitSeriesParts({
            title: item!.title,
            original_title: item!.original_title,
            tmdb_id: item!.tmdb_id,
            season_number: seasonNumber,
            task_product_type: pageState?.taskProductType ?? 'SERIES',
            replacement_version: replacementVersion,
          }, parts).then(task => parts.length > 1 ? '/tasks' : getTaskRoute(activeMediaType, task.id))
        : createSeriesReleaseOpenListIngest({
            ...commonPayload,
            season_number: seasonNumber,
            episode_matches: matches,
            task_product_type: pageState?.taskProductType ?? 'SERIES',
          }).then((task) => getTaskRoute(activeMediaType, task.id))

    void request
      .then((detailPath) => navigate(detailPath))
      .catch((error) => {
        setSubmitState((current) => ({
          keys: current.keys.filter((itemKey) => itemKey !== key),
          failedRef: release.download_ref,
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '发布资源入库失败，请稍后重试。',
        }))
      })
  }

  return (
    <PageContainer
      title={
        retryContextState.context
          ? '重新选择发布资源'
          : isAnimeSeason
            ? '动漫整季发布资源'
            : '发布资源选择'
      }
      description={
        isAnimeSeason
          ? '选择匹配当前季度的发布资源，随后创建动漫整季入库任务。'
          : releaseSource === 'quark'
            ? '从 PanSou 返回结果中检查一个 Quark 分享，确认后创建并立即执行 QAS 任务。'
            : '从磁力搜索结果中选择一个具体发布，随后创建 OpenList 入库任务。'
      }
    >
      <section className="rounded-lg bg-white p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0">
            <Link
              to={
                retryContextState.context
                  ? `/tasks/${retryContextState.context.task_type.toLowerCase()}/${encodeURIComponent(retryContextState.context.task_id)}`
                  : '/resources'
              }
              className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-slate-950"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {retryContextState.context ? '返回原任务' : '返回资源搜索'}
            </Link>
            <h2 className="mt-3 truncate text-2xl font-semibold text-slate-950">
              {item.title}
            </h2>
            <p className="mt-1 text-sm text-slate-500">
              {quarkMediaType === 'VARIETY'
                ? `综艺 · ${targetLabel} · 使用综艺目录搜索计划`
                : mediaType === 'movie'
                ? `电影 · ${targetLabel} · 使用电影实体搜索计划`
                : isAnimeSeason
                  ? `动漫整季 · ${targetLabel} · 使用动漫目录搜索计划`
                  : `剧集 · ${targetLabel} · 使用剧集实体搜索计划`}
            </p>
          </div>

          <div className="flex items-center gap-3">
            <Button asChild variant="outline">
              <Link to="/tasks">查看全部任务</Link>
            </Button>
            {mediaType === 'series' && isSeriesItem ? (
              <label>
                <SelectControl
                  value={seasonNumber}
                  onChange={(event) => {
                    activeReleaseSearchControllerRef.current?.abort()
                    releaseSearchRequestIdRef.current += 1
                    setLoadState({ status: 'loading', query: '', items: [], comparison: null, message: null, startedAt: Date.now() })
                    setSeasonNumber(Number(event.target.value))
                  }}
                  className="rounded-lg bg-slate-100 font-semibold text-slate-700 shadow-none hover:bg-slate-200"
                >
                  {seasonOptions.map((season) => (
                    <option key={season} value={season}>
                      {getSeasonLabel(season)}
                    </option>
                  ))}
                </SelectControl>
              </label>
            ) : null}
            {releaseSource === 'prowlarr' ? (
              <Button
                type="button"
                variant="outline"
                onClick={handleRefreshReleases}
                disabled={loadState.status === 'loading'}
                className="h-10 rounded-lg border-slate-200 shadow-none"
              >
                <RefreshCw
                  className={cn(
                    'h-4 w-4',
                    loadState.status === 'loading' && 'animate-spin',
                  )}
                />
                刷新
              </Button>
            ) : null}
          </div>
        </div>
      </section>

      {releaseSource === 'quark' && !retryContextState.context ? (
        <QuarkReleasePanel
          mediaType={mediaType}
          targetMediaType={quarkMediaType}
          item={item}
          seasonNumber={seasonNumber}
          seasonOptions={seasonOptions}
        />
      ) : (
        <>

      {retryContextState.context ? (
        <section className="rounded-lg bg-amber-50 p-5 text-amber-900">
          <p className="text-sm font-semibold">当前发布来源</p>
          <p className="mt-2 break-words text-sm">
            {retryContextState.context.release_title ||
              '当前尝试没有可用的发布来源摘要'}
          </p>
          <p className="mt-1 text-xs text-amber-700">
            {retryContextState.context.release_indexer || '索引器未知'} ·{' '}
            {formatSizeBytes(retryContextState.context.release_size)} · 偏好{' '}
            {retryContextState.context.quality_tag || '未记录'}
          </p>
          <p className="mt-3 text-xs leading-5 text-amber-800">
            选择新发布后会创建关联的新任务尝试，原任务状态、日志和来源不会变化。
          </p>
        </section>
      ) : null}

      {presenceChecked && (
        <ReleasePresenceBanner
          mediaType={mediaType}
          title={item.title}
          seasonNumber={mediaType === 'series' ? seasonNumber : null}
          status={presenceState.status}
          presence={presence}
          onRetry={() => setPresenceRevision((current) => current + 1)}
        />
      )}

      {(showResolutionFilters || showDynamicFilters) && (
        <section className="rounded-lg bg-white p-5">
          <div className={cn('grid gap-5', showResolutionFilters && showDynamicFilters && 'xl:grid-cols-2')}>
            {showResolutionFilters && (
              <div>
                <p className="text-xs font-semibold text-slate-500">分辨率</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {visibleResolutionFilters.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setResolutionFilter(option.value)}
                      className={cn(
                        'rounded-lg px-3 py-2 text-xs font-semibold transition',
                        resolutionFilter === option.value
                          ? 'bg-slate-950 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                      )}
                    >
                      {option.label} {resolutionCounts[option.value]}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {showDynamicFilters && (
              <div>
                <p className="text-xs font-semibold text-slate-500">动态范围</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {visibleDynamicFilters.map((option) => (
                    <button
                      key={option.value}
                      type="button"
                      onClick={() => setDynamicFilter(option.value)}
                      className={cn(
                        'rounded-lg px-3 py-2 text-xs font-semibold transition',
                        dynamicFilter === option.value
                          ? 'bg-slate-950 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200',
                      )}
                    >
                      {option.label} {dynamicCounts[option.value]}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
            <span>共 {loadState.items.length} 个资源</span>
            {(resolutionFilter !== 'all' || dynamicFilter !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setResolutionFilter('all')
                  setDynamicFilter('all')
                }}
                className="font-semibold text-slate-700 hover:text-slate-950"
              >
                重置筛选
              </button>
            )}
          </div>
        </section>
      )}

      {(retryContextState.context?.task_type === 'ANIME' || pageState.bgmOperation) && <ReleaseComparisonProgress key={`${seasonNumber}:${loadState.comparison?.id ?? ''}`} comparison={loadState.comparison} items={loadState.items} disabled={loadState.status === 'loading' || submitState.keys.length > 0} onUpdate={(data) => setLoadState(current => current.comparison?.id === data.comparison?.id ? { ...current, ...data } : current)} />}

      {loadState.status === 'loading' ? (
        <div className="rounded-lg bg-white px-8 py-16 text-center">
          <Loader2 className="mx-auto h-7 w-7 animate-spin text-slate-400" />
          <p className="mt-4 text-sm font-medium text-slate-500">
            {loadMessage}
          </p>
        </div>
      ) : loadState.status === 'error' ? (
        <div className="rounded-lg bg-white px-8 py-12">
          <AlertTriangle className="h-7 w-7 text-rose-500" />
          <p className="mt-4 font-semibold text-slate-950">加载失败</p>
          <p className="mt-2 text-sm text-slate-500">{loadState.message}</p>
        </div>
      ) : retryContextState.context?.task_type !== 'ANIME' && !pageState.bgmOperation ? (
        <ReleasePicker
          tmdb={item.tmdb_id}
          anime={isAnimeSeason}
          key={loadState.comparison?.id ?? seasonNumber}
          items={filteredItems}
          aliases={loadState.query.split(' / ')}
          comparison={loadState.comparison}
          onUpdate={data => setLoadState(current => current.comparison?.id === data.comparison?.id ? { ...current, ...data } : current)}
          title={item.title}
          original={item.original_title}
          season={mediaType === 'series' ? seasonNumber : null}
          preferredQuality={pageState.qualityTag}
          versions={presenceVersions}
          replacementVersion={presenceReplacementVersion}
          disabled={presenceBlocked}
          busy={submitState.keys.length > 0}
          error={submitState.failedRef && submitState.message ? { ref: submitState.failedRef, message: submitState.message } : null}
          retry={!!retryContextState.context}
          retryEpisodes={retryContextState.context?.selected_episodes}
          onSubmit={(release, matches, parts, replacementVersion) => void handleSubmit(release, release.download_ref, matches, parts, replacementVersion)}
        />
      ) : filteredItems.length === 0 ? (
        <div className="rounded-lg bg-white px-8 py-14 text-center">
          <Database className="mx-auto h-8 w-8 text-slate-300" />
          <p className="mt-4 font-semibold text-slate-950">
            {loadState.items.length === 0
              ? loadState.comparison && loadState.comparison.status !== 'COMPLETE' ? '候选仍在核验或等待重试' : '没有候选发布资源'
              : '当前筛选下没有发布资源'}
          </p>
          <p className="mt-2 text-sm text-slate-500">
            {loadState.comparison && loadState.comparison.status !== 'COMPLETE'
              ? '请查看上方进度；已查结果会保留。'
              : '可以重置筛选或刷新当前查询。'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredItems.map((release) => {
            const key = releaseKey(release, loadState.items.indexOf(release))
            const isSubmitting = submitState.keys.includes(key)

            return (
              <article key={key} className="rounded-lg bg-white p-5">
                <div className="flex flex-col gap-5 xl:flex-row xl:items-center">
                  <div className="min-w-0 flex-1">
                    <h3 className="break-words text-sm font-semibold leading-6 text-slate-950">
                      {release.title}
                    </h3>
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <ReleaseReviewBadges release={release} seasonNumber={mediaType === 'series' ? seasonNumber : null} hasComparison={!!loadState.comparison} />
                      {!loadState.comparison && !release.evidence && <ReleaseEpisodeCoverage release={release} tmdbId={item.tmdb_id} seasonNumber={mediaType === 'series' ? seasonNumber : null} />}
                      {release.resolution_tags.some((quality) => parseInt(quality) > parseInt(pageState.qualityTag)) &&
                        <span className="text-xs text-slate-600">已升至{release.resolution_tags.includes('2160p') ? '4K' : '1080p'}</span>}
                    </div>
                    <ReleaseReviewDetails release={release} seasonNumber={mediaType === 'series' ? seasonNumber : null} hasComparison={!!loadState.comparison}>
                      <p>下载：{release.leechers ?? '未知'} · 抓取：{release.grabs ?? '未知'} · 发布：{release.publish_date || '未知'}</p>
                    </ReleaseReviewDetails>
                  </div>

                  <Button
                    type="button"
                    disabled={isSubmitting || isReleaseSelectionDisabled(release, !pageState?.bgmOperation) || loadState.status === 'loading'}
                    onClick={() => handleSubmit(release, key)}
                    className="h-10 shrink-0 rounded-lg bg-slate-950 px-4 text-xs font-semibold text-white shadow-none hover:bg-slate-800"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        正在创建任务
                      </>
                    ) : (
                      <>
                        <CloudUpload className="h-4 w-4" />
                        {isAnimeSeason
                          ? '使用该发布进行动漫整季入库'
                          : '使用该发布进行 OpenList 入库'}
                      </>
                    )}
                  </Button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {submitState.message && (retryContextState.context?.task_type === 'ANIME' || pageState.bgmOperation) ? (
        <p className="rounded-lg bg-rose-50 px-4 py-3 text-sm font-medium text-rose-600">
          {submitState.message}
        </p>
      ) : null}
        </>
      )}
    </PageContainer>
  )
}
