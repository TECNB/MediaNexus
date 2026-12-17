import { ReleasePicker } from '@/components/resources/release-picker'
import type { EpisodeMatches, ReleasePart } from '@/types/resources'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowRight, Clock3, RefreshCw } from 'lucide-react'

import { PageContainer } from '@/components/layout/page-container'
import { AnimeFollowSearch } from '@/components/resources/anime-follow-search'
import {
  AnimeModeSwitch,
  type AnimeResourceMode,
} from '@/components/resources/anime-mode-switch'
import {
  CategorySwitch,
  type ResourceCategoryValue,
} from '@/components/resources/category-switch'
import {
  MediaCard,
  type MediaCardAddStatus,
  type MediaCardSeasonStatus,
} from '@/components/resources/media-card'
import { SearchBar } from '@/components/resources/search-bar'
import { SearchHistory } from '@/components/resources/search-history'
import { ReleaseSourceSwitch } from '@/components/resources/release-source-switch'
import {
  listMovieMagnetIngestTasks,
  listSeriesMagnetIngestTasks,
} from '@/lib/api/magnet-ingest'
import {
  createMovieReleaseOpenListIngest,
  createSeriesReleaseOpenListIngest,
  submitSeriesParts,
  checkMediaLibraryPresence,
  getSeriesSeasons,
  isRequestCanceledError,
  firstReleaseBatch,
  searchMovieReleases,
  searchSeriesReleases,
  refreshMovieReleases,
  refreshSeriesReleases,
  searchMovies,
  searchSeries,
} from '@/lib/api/resources'
import {
  addResourceSearchHistory,
  clearResourceSearchHistory,
  readResourceSearchHistory,
  removeResourceSearchHistoryEntry,
  type ResourceSearchHistoryEntry,
} from '@/lib/resource-search-history'
import { useAuth } from '@/lib/use-auth'
import { formatElapsedMessage, useElapsedNow } from '@/lib/use-elapsed-time'
import type {
  MagnetIngestTaskStatus,
  MovieMagnetIngestTask,
  SeriesMagnetIngestTask,
} from '@/types/magnet-ingest'
import type {
  OpenListQualityTag,
  MediaLibraryPresenceData,
  ProwlarrRelease,
  ReleaseComparison,
  ResourcePublishPageState,
  ResourceReleaseSource,
  SearchableResourceItem,
  SeriesSearchItem,
} from '@/types/resources'

type NonAnimeSearchableCategory = Exclude<ResourceCategoryValue, 'anime'>
type ResourceSearchResultItem = SearchableResourceItem

type ResourceSearchStatus = 'idle' | 'loading' | 'success' | 'empty' | 'error'
type RecentIngestStatus = 'idle' | 'loading' | 'success' | 'empty' | 'error'
type RecentIngestMediaType = 'movie' | 'series'

type ResourceSearchState = {
  status: ResourceSearchStatus
  items: ResourceSearchResultItem[]
  errorMessage: string | null
}

type MediaIngestState = {
  status: MediaCardAddStatus
  message: string | null
  startedAt?: number | null
}

type SeriesSeasonLoadState = {
  status: MediaCardSeasonStatus
  message: string | null
}


type RecentIngestSummary = {
  taskId: string
  title: string
  mediaType: RecentIngestMediaType
  productType: 'MOVIE' | 'SERIES' | 'ANIME'
  status: MagnetIngestTaskStatus
  qualityTag: string | null
  updatedAt: string | null
}

type RecentIngestState = {
  status: RecentIngestStatus
  item: RecentIngestSummary | null
  message: string | null
}

type AutoReleaseConfirmation = {
  item: SearchableResourceItem
  itemKey: string
  mediaType: RecentIngestMediaType
  taskProductType: 'SERIES' | 'ANIME' | null
  qualityTag: OpenListQualityTag
  seasonNumber: number | null
  comparison?: ReleaseComparison | null
  progressMessage?: string
  aliases: string[]
  releases: ProwlarrRelease[]
  checkingPresence: boolean
  libraryPresence: MediaLibraryPresenceData | null
  submitError?: { ref: string; message: string }
  isSubmitting: boolean
}

const OPENLIST_QUALITY_TAGS: OpenListQualityTag[] = ['2160p', '1080p', '720p']
const DEFAULT_QUALITY_TAG: OpenListQualityTag = '2160p'

const taskStatusCopy: Record<MagnetIngestTaskStatus, string> = {
  PENDING: '等待中',
  SUBMITTED: '已提交',
  DOWNLOADING: '下载中',
  ORGANIZING: '整理中',
  SUCCEEDED: '已完成',
  PARTIAL_SUCCESS: '部分完成',
  FAILED: '失败',
  INTERRUPTED: '已中断',
  CANCELLED: '已取消',
}

type ResourceSearchCopy = {
  placeholder: string
  idleTitle: string
  idleDescription: string
  loadingTitle: string
  loadingDescription: string
  emptyTitle: string
  emptyDescription: string
  errorMessage: string
}

const searchableCategoryCopy: Record<
  NonAnimeSearchableCategory,
  ResourceSearchCopy
> = {
  movie: {
    placeholder: '搜索电影名称…',
    idleTitle: '输入电影名称开始搜索',
    idleDescription: '选择电影后可直接通过 OpenList 创建入库任务。',
    loadingTitle: '正在搜索电影…',
    loadingDescription: '正在从资源索引服务获取最新搜索结果。',
    emptyTitle: '没有搜索结果',
    emptyDescription: '换个电影名称试试，或检查关键词是否输入正确。',
    errorMessage: '电影搜索失败，请稍后重试。',
  },
  tv: {
    placeholder: '搜索电视剧名称…',
    idleTitle: '输入电视剧名称开始搜索',
    idleDescription: '选择剧集季数和分辨率后可直接创建入库任务。',
    loadingTitle: '正在搜索电视剧…',
    loadingDescription: '正在从资源索引服务获取最新搜索结果。',
    emptyTitle: '没有搜索结果',
    emptyDescription: '换个电视剧名称试试，或检查关键词是否输入正确。',
    errorMessage: '电视剧搜索失败，请稍后重试。',
  },
  variety: {
    placeholder: '搜索综艺名称…',
    idleTitle: '输入综艺名称开始搜索',
    idleDescription: '选择目标季数后可搜索 Quark 分享并创建 QAS 入库任务。',
    loadingTitle: '正在搜索综艺…',
    loadingDescription: '正在从媒体目录服务获取综艺结果。',
    emptyTitle: '没有搜索结果',
    emptyDescription: '换个综艺名称试试，或检查关键词是否输入正确。',
    errorMessage: '综艺搜索失败，请稍后重试。',
  },
}

const animeResourceModeCopy: Record<
  AnimeResourceMode,
  {
    description: string
    search: ResourceSearchCopy
  }
> = {
  'season-ingest': {
    description: '选择季度和清晰度，自动匹配或手动选择发布资源。',
    search: {
      placeholder: '搜索动漫名称…',
      idleTitle: '输入动漫名称开始搜索',
      idleDescription: '选择季度和清晰度后可创建整季入库任务。',
      loadingTitle: '正在搜索动漫…',
      loadingDescription: '正在获取可入库的动漫目录结果。',
      emptyTitle: '没有搜索结果',
      emptyDescription: '换个动漫名称试试，或检查关键词是否输入正确。',
      errorMessage: '动漫搜索失败，请稍后重试。',
    },
  },
  'follow-subscription': {
    description: '搜索番剧，筛选发布版本并创建追番订阅。',
    search: {
      placeholder: '搜索动漫名称…',
      idleTitle: '输入动漫名称开始搜索',
      idleDescription: '选择发布版本，确认后创建追番订阅。',
      loadingTitle: '正在搜索动漫…',
      loadingDescription: '正在获取 Mikan 搜索结果。',
      emptyTitle: '没有搜索结果',
      emptyDescription: '换个动漫名称试试，或检查关键词是否输入正确。',
      errorMessage: '动漫搜索失败，请稍后重试。',
    },
  },
}

const quarkAnimeSearchCopy: ResourceSearchCopy = {
  ...animeResourceModeCopy['season-ingest'].search,
  idleDescription: '选择目标季度后可搜索 Quark 分享并预览入库。',
}

const categorySearchHandlers: Record<
  NonAnimeSearchableCategory,
  (term: string, signal?: AbortSignal) => Promise<ResourceSearchResultItem[]>
> = {
  movie: async (term, signal) => searchMovies(term, signal),
  tv: async (term, signal) => searchSeries(term, signal),
  variety: async (term, signal) => searchSeries(term, signal),
}


const DEFAULT_ANIME_RESOURCE_MODE: AnimeResourceMode = 'season-ingest'


function isSeriesSearchItem(
  item: SearchableResourceItem,
): item is SeriesSearchItem {
  return 'tvdb_id' in item
}

function getMovieIngestKey(item: SearchableResourceItem) {
  return typeof item.tmdb_id === 'number' && item.tmdb_id > 0
    ? `movie:tmdb:${item.tmdb_id}`
    : `movie:id:${item.id}`
}

function getSeriesIngestKey(item: SeriesSearchItem) {
  if (typeof item.tmdb_id === 'number' && item.tmdb_id > 0) {
    return `series:tmdb:${item.tmdb_id}`
  }
  return `series:id:${item.id}`
}

function getMediaIngestKey(item: SearchableResourceItem) {
  return isSeriesSearchItem(item)
    ? getSeriesIngestKey(item)
    : getMovieIngestKey(item)
}


function getTaskRoute(mediaType: RecentIngestMediaType, taskId: string) {
  return `/tasks/${mediaType}/${encodeURIComponent(taskId)}`
}

function getPublishRoute() {
  return '/resources/publish'
}

function createInitialSearchState(): ResourceSearchState {
  return {
    status: 'idle',
    items: [],
    errorMessage: null,
  }
}

function getUserFacingErrorMessage(error: unknown, fallbackMessage: string) {
  return error instanceof Error && error.message.trim()
    ? error.message.trim()
    : fallbackMessage
}

function formatTaskTime(value: string | null) {
  if (!value) {
    return '暂无时间'
  }

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    return '暂无时间'
  }

  return date.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getTaskTimeValue(value: string | null) {
  if (!value) {
    return 0
  }

  const time = new Date(value).getTime()
  return Number.isNaN(time) ? 0 : time
}

function containsChineseText(value: string) {
  return /[\u4e00-\u9fff]/.test(value)
}

function preferredChineseText(...values: Array<string | null | undefined>) {
  let fallback: string | null = null

  for (const value of values) {
    const candidate = value?.trim()
    if (!candidate) {
      continue
    }
    fallback ??= candidate
    if (containsChineseText(candidate)) {
      return candidate
    }
  }

  return fallback
}

function movieDisplayTitle(task: MovieMagnetIngestTask) {
  const title =
    preferredChineseText(task.title, task.original_title) ?? '电影任务'
  return `${title} (${task.year})`
}

function seriesDisplayTitle(task: SeriesMagnetIngestTask) {
  const title =
    preferredChineseText(task.title, task.series_name, task.original_title) ??
    '剧集任务'
  return `${title} ${task.season_folder}`
}

function toRecentMovieTask(task: MovieMagnetIngestTask): RecentIngestSummary {
  return {
    taskId: task.id,
    title: movieDisplayTitle(task),
    mediaType: 'movie',
    productType: 'MOVIE',
    status: task.status,
    qualityTag: task.quality_tag ?? task.resolution_tags?.[0] ?? null,
    updatedAt: task.updated_at ?? task.created_at,
  }
}

function toRecentSeriesTask(task: SeriesMagnetIngestTask): RecentIngestSummary {
  return {
    taskId: task.id,
    title: seriesDisplayTitle(task),
    mediaType: 'series',
    productType: task.task_product_type === 'ANIME' ? 'ANIME' : 'SERIES',
    status: task.status,
    qualityTag: task.quality_tag ?? task.resolution_tags?.[0] ?? null,
    updatedAt: task.updated_at ?? task.created_at,
  }
}

function pickLatestRecentTask(items: RecentIngestSummary[]) {
  return items
    .slice()
    .sort(
      (left, right) =>
        getTaskTimeValue(right.updatedAt) - getTaskTimeValue(left.updatedAt),
    )[0]
}

function EmptyState({
  title,
  description,
}: {
  title: string
  description: string
}) {
  return (
    <div className="mx-auto max-w-xl rounded-[28px] bg-white px-8 py-14 text-center shadow-[0_18px_40px_rgba(15,23,42,0.035)]">
      <p className="text-lg font-semibold text-slate-900">{title}</p>
      <p className="mt-2 text-sm text-slate-500">{description}</p>
    </div>
  )
}

export function ResourceSearchPage() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const userId = user?.id ?? null
  const canUseAnimeSubscriptions = user?.role === 'ADMIN'
  const [releaseSource, setReleaseSource] =
    useState<ResourceReleaseSource>('prowlarr')
  const [category, setCategory] = useState<ResourceCategoryValue>('movie')
  const [animeResourceMode, setAnimeResourceMode] =
    useState<AnimeResourceMode>(DEFAULT_ANIME_RESOURCE_MODE)
  const [searchText, setSearchText] = useState('')
  const [animeFollowRequest, setAnimeFollowRequest] = useState<{ term: string; id: number } | null>(null)
  const [searchHistory, setSearchHistory] = useState<
    ResourceSearchHistoryEntry[]
  >([])
  const [submittedTerm, setSubmittedTerm] = useState('')
  const [searchState, setSearchState] = useState<ResourceSearchState>(
    createInitialSearchState,
  )
  const [mediaIngestStates, setMediaIngestStates] = useState<
    Record<string, MediaIngestState>
  >({})
  const [qualitySelections, setQualitySelections] = useState<
    Record<string, OpenListQualityTag>
  >({})
  const [seriesSeasonSelections, setSeriesSeasonSelections] = useState<
    Record<string, number>
  >({})
  const [seriesSeasonOptions, setSeriesSeasonOptions] = useState<
    Record<string, number[]>
  >({})
  const [seriesSeasonLoadStates, setSeriesSeasonLoadStates] = useState<
    Record<string, SeriesSeasonLoadState>
  >({})
  const [recentIngestState, setRecentIngestState] = useState<RecentIngestState>({
    status: 'idle',
    item: null,
    message: null,
  })
  const [matchesByKey, setMatchesByKey] = useState<Record<string, AutoReleaseConfirmation>>({})
  const [openMatchKey, setOpenMatchKey] = useState<string | null>(null)
  const autoReleaseConfirmation = openMatchKey ? matchesByKey[openMatchKey] : null

  function updateMatch(key: string, change: (match: AutoReleaseConfirmation) => AutoReleaseConfirmation) {
    setMatchesByKey(previous => {
      const match = previous[key]
      if (!match) return previous
      const next = change(match)
      return next === match ? previous : { ...previous, [key]: next }
    })
  }

  function removeMatch(key: string) {
    recommendationControllersRef.current.get(key)?.abort()
    recommendationControllersRef.current.delete(key)
    activeMediaIngestKeysRef.current.delete(key)
    setOpenMatchKey(current => current === key ? null : current)
    setMatchesByKey(previous => {
      if (!previous[key]) return previous
      const next = { ...previous }
      delete next[key]
      return next
    })
  }

  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const isAutoReleaseConfirmationOpen = !!autoReleaseConfirmation
  const latestRequestIdRef = useRef(0)
  const recentIngestRequestIdRef = useRef(0)
  const historyRestoredContextRef = useRef<string | null>(null)
  const activeRequestControllerRef = useRef<AbortController | null>(null)
  const recommendationControllersRef = useRef(new Map<string, AbortController>())
  const seriesSeasonsControllerRef = useRef<AbortController | null>(null)
  const activeMediaIngestKeysRef = useRef<Set<string>>(new Set())

  const resetSearchSession = useCallback(() => {
    latestRequestIdRef.current += 1
    recommendationControllersRef.current.forEach(controller => controller.abort())
    recommendationControllersRef.current.clear()
    activeRequestControllerRef.current?.abort()
    activeRequestControllerRef.current = null
    seriesSeasonsControllerRef.current?.abort()
    seriesSeasonsControllerRef.current = null
    activeMediaIngestKeysRef.current.clear()
    setSearchState(createInitialSearchState())
    setSubmittedTerm('')
    setAnimeFollowRequest(null)
    setMediaIngestStates({})
    setQualitySelections({})
    setSeriesSeasonSelections({})
    setSeriesSeasonOptions({})
    setSeriesSeasonLoadStates({})
    setMatchesByKey({})
    setOpenMatchKey(null)
  }, [])

  const loadRecentIngestSummary = useCallback(() => {
    recentIngestRequestIdRef.current += 1
    const requestId = recentIngestRequestIdRef.current

    setRecentIngestState((currentState) => ({
      status: currentState.item ? 'success' : 'loading',
      item: currentState.item,
      message: null,
    }))

    void Promise.all([
      listMovieMagnetIngestTasks(),
      listSeriesMagnetIngestTasks(),
    ])
      .then(([movieTasks, seriesTasks]) => {
        if (recentIngestRequestIdRef.current !== requestId) {
          return
        }

        const latestTask = pickLatestRecentTask([
          ...movieTasks.map(toRecentMovieTask),
          ...seriesTasks.map(toRecentSeriesTask),
        ])

        setRecentIngestState({
          status: latestTask ? 'success' : 'empty',
          item: latestTask ?? null,
          message: null,
        })
      })
      .catch((error) => {
        if (recentIngestRequestIdRef.current !== requestId) {
          return
        }

        const message =
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : '最近入库记录暂时不可用。'

        setRecentIngestState({
          status: 'error',
          item: null,
          message,
        })
      })
  }, [])

  useEffect(() => {
    loadRecentIngestSummary()
  }, [loadRecentIngestSummary])

  useEffect(() => {
    setSearchHistory(
      userId === null ? [] : readResourceSearchHistory(userId),
    )
  }, [userId])

  useEffect(() => {
    if (!toastMessage) {
      return
    }

    const timeoutId = window.setTimeout(() => {
      setToastMessage(null)
    }, 2200)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [toastMessage])

  useEffect(() => {
    if (!isAutoReleaseConfirmationOpen) {
      return
    }

    const previousBodyOverflow = document.body.style.overflow
    const previousDocumentOverflow = document.documentElement.style.overflow
    document.body.style.overflow = 'hidden'
    document.documentElement.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = previousBodyOverflow
      document.documentElement.style.overflow = previousDocumentOverflow
    }
  }, [isAutoReleaseConfirmationOpen])

  useEffect(() => {
    const recommendationControllers = recommendationControllersRef.current
    return () => {
      recommendationControllers.forEach(controller => controller.abort())
      activeRequestControllerRef.current?.abort()
      seriesSeasonsControllerRef.current?.abort()
    }
  }, [])

  useEffect(() => {
    const activeContext = `${releaseSource}:${category}`
    if (historyRestoredContextRef.current === activeContext) {
      historyRestoredContextRef.current = null
      return
    }

    resetSearchSession()
    setAnimeResourceMode(DEFAULT_ANIME_RESOURCE_MODE)
  }, [category, releaseSource, resetSearchSession])

  useEffect(() => {
    if (
      !canUseAnimeSubscriptions &&
      animeResourceMode === 'follow-subscription'
    ) {
      resetSearchSession()
      setAnimeResourceMode(DEFAULT_ANIME_RESOURCE_MODE)
    }
  }, [animeResourceMode, canUseAnimeSubscriptions, resetSearchSession])

  const visibleSearchHistory = canUseAnimeSubscriptions
    ? searchHistory
    : searchHistory.filter(
        (entry) => entry.animeMode !== 'follow-subscription',
      )

  const activeCategoryCopy =
    category === 'anime'
      ? releaseSource === 'quark'
        ? quarkAnimeSearchCopy
        : animeResourceModeCopy[animeResourceMode].search
      : searchableCategoryCopy[category]
  const isSearching = searchState.status === 'loading'
  const isAnimeFollowMode = releaseSource === 'prowlarr' && category === 'anime' &&
    animeResourceMode === 'follow-subscription' && canUseAnimeSubscriptions
  const activeSearchPlaceholder = activeCategoryCopy.placeholder
  const hasActiveTimedIngest = Object.values(mediaIngestStates).some(
    (state) => state.status === 'loading' && typeof state.startedAt === 'number',
  )
  const elapsedNow = useElapsedNow(hasActiveTimedIngest)

  function handleSearchSubmit() {
    runResourceSearch(searchText, releaseSource, category, animeResourceMode)
  }

  function requestAnimeFollowSearch(term: string) {
    const keyword = term.trim()
    if (!keyword || !canUseAnimeSubscriptions) return
    setAnimeFollowRequest(current => ({ term: keyword, id: (current?.id ?? 0) + 1 }))
    if (userId !== null) {
      setSearchHistory(addResourceSearchHistory(userId, {
        keyword,
        source: 'prowlarr',
        category: 'anime',
        animeMode: 'follow-subscription',
      }))
    }
  }

  function runResourceSearch(
    searchValue: string,
    activeReleaseSource: ResourceReleaseSource,
    activeCategory: ResourceCategoryValue,
    activeAnimeResourceMode: AnimeResourceMode,
  ) {
    if (activeReleaseSource === 'quark') activeAnimeResourceMode = DEFAULT_ANIME_RESOURCE_MODE
    if (activeCategory === 'anime' && activeAnimeResourceMode === 'follow-subscription') {
      if (activeReleaseSource === 'prowlarr') requestAnimeFollowSearch(searchValue)
      return
    }
    if (searchState.status === 'loading') {
      return
    }

    const activeSearchHandler =
      activeCategory === 'anime'
        ? searchSeries
        : categorySearchHandlers[activeCategory]
    const activeCopy =
      activeCategory === 'anime'
        ? activeReleaseSource === 'quark'
          ? quarkAnimeSearchCopy
          : animeResourceModeCopy[activeAnimeResourceMode].search
        : searchableCategoryCopy[activeCategory]
    const keyword = searchValue.trim()
    latestRequestIdRef.current += 1
    const requestId = latestRequestIdRef.current
    recommendationControllersRef.current.forEach(controller => controller.abort())
    recommendationControllersRef.current.clear()

    activeRequestControllerRef.current?.abort()
    activeRequestControllerRef.current = null
    seriesSeasonsControllerRef.current?.abort()
    seriesSeasonsControllerRef.current = null

    if (!keyword) {
      resetSearchSession()
      return
    }

    if (userId !== null) {
      setSearchHistory(
        addResourceSearchHistory(userId, {
          keyword,
          source: activeReleaseSource,
          category: activeCategory,
          animeMode:
            activeCategory === 'anime' ? activeAnimeResourceMode : null,
        }),
      )
    }

    const controller = new AbortController()
    activeRequestControllerRef.current = controller
    seriesSeasonsControllerRef.current = null

    activeMediaIngestKeysRef.current.clear()
    setMediaIngestStates({})
    setQualitySelections({})
    setSeriesSeasonSelections({})
    setSeriesSeasonOptions({})
    setSeriesSeasonLoadStates({})
    setMatchesByKey({})
    setOpenMatchKey(null)
    setSearchState({
      status: 'loading',
      items: [],
      errorMessage: null,
    })
    setSubmittedTerm(keyword)

    void activeSearchHandler(keyword, controller.signal)
      .then((items) => {
        if (latestRequestIdRef.current !== requestId) {
          return
        }

        setSearchState({
          status: items.length > 0 ? 'success' : 'empty',
          items,
          errorMessage: null,
        })

        if (
          (activeCategory === 'tv' ||
            activeCategory === 'variety' ||
            (activeCategory === 'anime' &&
              activeAnimeResourceMode === 'season-ingest')) &&
          items.length > 0
        ) {
          startSeriesSeasonSetup(
            items.filter(
              (item): item is SeriesSearchItem =>
                isSeriesSearchItem(item),
            ),
            requestId,
            activeCategory === 'anime' ? 'ANIME' : 'SERIES',
          )
        }
      })
      .catch((error) => {
        if (controller.signal.aborted || isRequestCanceledError(error)) {
          return
        }

        if (latestRequestIdRef.current !== requestId) {
          return
        }

        console.error(`${activeCategory} search failed`, error)

        setSearchState({
          status: 'error',
          items: [],
          errorMessage: getUserFacingErrorMessage(
            error,
            activeCopy.errorMessage,
          ),
        })
      })
      .finally(() => {
        if (activeRequestControllerRef.current === controller) {
          activeRequestControllerRef.current = null
        }
      })
  }

  function handleSearchHistorySelect(entry: ResourceSearchHistoryEntry) {
    if (isSearching) {
      return
    }
    resetSearchSession()

    const requestedAnimeResourceMode =
      entry.category === 'anime'
        ? (entry.animeMode ?? DEFAULT_ANIME_RESOURCE_MODE)
        : DEFAULT_ANIME_RESOURCE_MODE
    const nextAnimeResourceMode =
      entry.source === 'quark' ||
      (requestedAnimeResourceMode === 'follow-subscription' && !canUseAnimeSubscriptions)
        ? DEFAULT_ANIME_RESOURCE_MODE
        : requestedAnimeResourceMode

    if (entry.category !== category || entry.source !== releaseSource) {
      historyRestoredContextRef.current = `${entry.source}:${entry.category}`
    }

    setSearchText(entry.keyword)
    setReleaseSource(entry.source)
    setCategory(entry.category)
    setAnimeResourceMode(nextAnimeResourceMode)
    runResourceSearch(
      entry.keyword,
      entry.source,
      entry.category,
      nextAnimeResourceMode,
    )
  }

  function handleReleaseSourceChange(nextSource: ResourceReleaseSource) {
    if (nextSource === releaseSource) {
      return
    }

    const nextCategory =
      nextSource === 'prowlarr' && category === 'variety'
        ? 'movie'
        : category

    resetSearchSession()
    setReleaseSource(nextSource)
    setCategory(nextCategory)
    setAnimeResourceMode(DEFAULT_ANIME_RESOURCE_MODE)
  }

  function handleSearchHistoryRemove(entry: ResourceSearchHistoryEntry) {
    if (userId === null) {
      return
    }

    setSearchHistory(removeResourceSearchHistoryEntry(userId, entry))
  }

  function handleSearchHistoryClear() {
    if (userId === null) {
      return
    }

    setSearchHistory(clearResourceSearchHistory(userId))
  }

  function handleAnimeResourceModeChange(nextMode: AnimeResourceMode) {
    if (nextMode === 'follow-subscription' && !canUseAnimeSubscriptions) {
      return
    }
    if (nextMode === animeResourceMode) {
      return
    }

    resetSearchSession()
    setAnimeResourceMode(nextMode)
  }

  function getSelectedQualityTag(item: SearchableResourceItem) {
    return qualitySelections[getMediaIngestKey(item)] ?? DEFAULT_QUALITY_TAG
  }

  function getSelectedSeasonNumber(item: SeriesSearchItem) {
    return seriesSeasonSelections[getSeriesIngestKey(item)] ?? null
  }

  function handleQualityTagChange(
    item: SearchableResourceItem,
    qualityTag: OpenListQualityTag,
  ) {
    setQualitySelections((currentSelections) => ({
      ...currentSelections,
      [getMediaIngestKey(item)]: qualityTag,
    }))
  }

  function handleSeasonNumberChange(
    item: SeriesSearchItem,
    seasonNumber: number,
  ) {
    const itemKey = getMediaIngestKey(item)
    removeMatch(itemKey)
    setMediaIngestStates(current => { const next = { ...current }; delete next[itemKey]; return next })
    setSeriesSeasonSelections((currentSelections) => ({
      ...currentSelections,
      [getSeriesIngestKey(item)]: seasonNumber,
    }))
  }

  function handleOpenListIngest(
    item: SearchableResourceItem,
    qualityTag: OpenListQualityTag,
    seasonNumber: number | null,
    refresh = false,
  ) {
    const itemKey = getMediaIngestKey(item)
    const currentIngestState = mediaIngestStates[itemKey]
    const searchSessionId = latestRequestIdRef.current

    if (
      !refresh && (activeMediaIngestKeysRef.current.has(itemKey) ||
      currentIngestState?.status === 'loading' ||
      currentIngestState?.status === 'success')
    ) {
      return
    }

    const showCardError = (message: string) => {
      setMediaIngestStates((currentStates) => ({
        ...currentStates,
        [itemKey]: {
          status: 'error',
          message,
        },
      }))
      setToastMessage(message)
    }

    let mediaType: RecentIngestMediaType

    const isAnimeSeasonIngest =
      isSeriesSearchItem(item) && category === 'anime'

    if (isSeriesSearchItem(item)) {
      if (typeof seasonNumber !== 'number') {
        showCardError(
          isAnimeSeasonIngest ? '请选择动漫目标季度。' : '请选择剧集目标季数。',
        )
        return
      }

      mediaType = 'series'
    } else {
      const movieYear = item.year
      if (typeof movieYear !== 'number') {
        showCardError('该电影缺少年份，暂时无法入库。')
        return
      }

      mediaType = 'movie'
    }

    const seriesItem = isSeriesSearchItem(item) ? item : null
    const taskProductType =
      mediaType === 'series' && category === 'anime' ? 'ANIME' : 'SERIES'
    if (refresh) removeMatch(itemKey)
    activeMediaIngestKeysRef.current.add(itemKey)
    const controller = new AbortController()
    recommendationControllersRef.current.set(itemKey, controller)
    setMediaIngestStates((currentStates) => ({
      ...currentStates,
      [itemKey]: {
        status: 'loading',
        message: '正在搜索资源…',
        startedAt: Date.now(),
      },
    }))

    const releaseRequest =
      mediaType === 'movie'
        ? (refresh ? refreshMovieReleases : searchMovieReleases)({
            tmdb_id: item.tmdb_id,
            imdb_id: item.imdb_id,
            title: item.title,
            original_title: item.original_title,
            year: item.year as number,
            quality: qualityTag,
          })
        : seriesItem
          ? (refresh ? refreshSeriesReleases : searchSeriesReleases)({
              tvdb_id: seriesItem.tvdb_id,
              tmdb_id: seriesItem.tmdb_id,
              imdb_id: seriesItem.imdb_id,
              title: seriesItem.title,
              original_title: seriesItem.original_title,
              season_number: seasonNumber ?? 1,
              quality: qualityTag,
            })
          : Promise.reject(
              new Error(
                isAnimeSeasonIngest
                  ? '请选择动漫目标季度。'
                  : '请选择剧集目标季数。',
              ),
            )

    const presenceRequest = checkMediaLibraryPresence({
      manual_category: mediaType === 'movie' ? 'MOVIE' : taskProductType === 'ANIME' ? 'ANIME' : 'TV',
      media_type: mediaType,
      tmdb_id: item.tmdb_id,
      season_number: mediaType === 'series' ? seasonNumber : null,
    }).catch(() => null)

    void firstReleaseBatch(releaseRequest, controller.signal)
      .then(({ items: releases, comparison, query }) => {
        if (controller.signal.aborted || latestRequestIdRef.current !== searchSessionId) {
          return
        }

        setMediaIngestStates((currentStates) => ({
          ...currentStates,
          [itemKey]: {
            status: 'loading',
            message: '请确认自动匹配的发布资源。',
          },
        }))
        const match: AutoReleaseConfirmation = {
          item,
          itemKey,
          mediaType,
          taskProductType: mediaType === 'series' ? taskProductType : null,
          qualityTag,
          seasonNumber: mediaType === 'series' ? seasonNumber : null,
          releases,
          aliases: query.split(' / '),
          comparison,
          libraryPresence: null,
          checkingPresence: true,
          isSubmitting: false,
        }
        setMatchesByKey(current => ({ ...current, [itemKey]: match }))
        // 同页多个首批结果可能同时返回，保留用户正在操作的弹窗。
        setOpenMatchKey(current => current ?? itemKey)
        void presenceRequest.then(libraryPresence => {
          if (controller.signal.aborted) return
          updateMatch(itemKey, current => current.comparison?.id === comparison?.id
            ? { ...current, libraryPresence, checkingPresence: false } : current)
        })
      })
      .catch((error) => {
        if (controller.signal.aborted || latestRequestIdRef.current !== searchSessionId) {
          return
        }

        removeMatch(itemKey)
        const message =
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : '资源搜索失败，请稍后重试。'

        setMediaIngestStates((currentStates) => ({
          ...currentStates,
          [itemKey]: {
            status: 'error',
            message,
          },
        }))
        setToastMessage(message)
      })
  }

  function stopMatch(itemKey: string) {
    const match = matchesByKey[itemKey]
    if (match?.isSubmitting) return
    const running = !match || match.comparison?.status === 'RUNNING'
    if (running && !window.confirm('停止本次匹配？已找到的候选将被清除。')) return
    removeMatch(itemKey)
    setMediaIngestStates(current => ({
      ...current,
      [itemKey]: { status: 'idle', message: running ? '匹配已停止，未创建入库任务。' : null },
    }))
  }

  function handleRefreshAutoReleaseRecommendation() {
    if (!autoReleaseConfirmation || autoReleaseConfirmation.isSubmitting) {
      return
    }

    const { item, qualityTag, seasonNumber } = autoReleaseConfirmation
    handleOpenListIngest(item, qualityTag, seasonNumber, true)
  }

  function handleConfirmAutoRelease(release: ProwlarrRelease, matches: EpisodeMatches, parts?: ReleasePart[], replacementVersion?: string) {
    if (!autoReleaseConfirmation || autoReleaseConfirmation.isSubmitting) return
    const selection = autoReleaseConfirmation
    if (selection.checkingPresence || selection.libraryPresence?.replacement_conflict || (selection.libraryPresence?.exists && !selection.libraryPresence.manual_replacement_enabled)) return
    const commonPayload = {
      replacement_version: replacementVersion,
      title: selection.item.title,
      original_title: selection.item.original_title,
      tmdb_id: selection.item.tmdb_id,
      release_title: release.title,
      indexer: release.indexer,
      size: release.size,
      indexer_id: release.indexer_id,
      download_ref: release.download_ref,
      resolution_tags: release.resolution_tags,
      dynamic_range_tags: release.dynamic_range_tags,
    }

    const request =
      selection.mediaType === 'movie'
        ? createMovieReleaseOpenListIngest({
            ...commonPayload,
            year: selection.item.year as number,
          })
        : parts ? submitSeriesParts({
            replacement_version: replacementVersion,
            title: selection.item.title, original_title: selection.item.original_title, tmdb_id: selection.item.tmdb_id,
            season_number: selection.seasonNumber!, task_product_type: selection.taskProductType ?? 'SERIES',
          }, parts)
        : createSeriesReleaseOpenListIngest({
            ...commonPayload,
            season_number: selection.seasonNumber ?? 1,
            episode_matches: matches,
            task_product_type: selection.taskProductType ?? 'SERIES',
          })

    updateMatch(selection.itemKey, current => ({ ...current, submitError: undefined, isSubmitting: true }))
    setMediaIngestStates((currentStates) => ({
      ...currentStates,
      [selection.itemKey]: {
        status: 'loading',
        message: '正在创建 OpenList 入库任务…',
      },
    }))

    const owner = recommendationControllersRef.current.get(selection.itemKey)
    void request
      .then((task) => {
        if (owner?.signal.aborted) return
        removeMatch(selection.itemKey)
        const message = '入库任务已创建'

        setMediaIngestStates((currentStates) => ({
          ...currentStates,
          [selection.itemKey]: {
            status: 'success',
            message,
          },
        }))
        setToastMessage(message)
        loadRecentIngestSummary()
        navigate(parts && parts.length > 1 ? '/tasks' : getTaskRoute(selection.mediaType, task.id))
      })
      .catch((error) => {
        if (owner?.signal.aborted) return
        const message =
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : '入库任务创建失败，请稍后重试。'

        setMediaIngestStates((currentStates) => ({
          ...currentStates,
          [selection.itemKey]: {
            status: 'error',
            message,
          },
        }))
        updateMatch(selection.itemKey, current => ({
          ...current, isSubmitting: false, submitError: { ref: release.download_ref, message },
        }))
      })
  }

  function handleViewMore(
    item: SearchableResourceItem,
    qualityTag: OpenListQualityTag,
    seasonNumber: number | null,
  ) {
    const mediaType: RecentIngestMediaType = isSeriesSearchItem(item)
      ? 'series'
      : 'movie'

    navigate(getPublishRoute(), {
      state: {
        mediaType,
        item,
        submittedTerm,
        qualityTag,
        seasonNumber: mediaType === 'series' ? seasonNumber ?? 1 : null,
        seasonOptions:
          mediaType === 'series' && isSeriesSearchItem(item)
            ? seriesSeasonOptions[getSeriesIngestKey(item)] ?? [1]
            : [],
        taskProductType:
          mediaType === 'series' && category === 'anime' ? 'ANIME' : 'SERIES',
        releaseSource,
        quarkMediaType:
          releaseSource === 'quark'
            ? category === 'variety'
              ? 'VARIETY'
              : category === 'anime'
                ? 'ANIME'
                : mediaType === 'movie'
                  ? 'MOVIE'
                  : 'SERIES'
            : undefined,
      } satisfies ResourcePublishPageState,
    })
  }

  function startSeriesSeasonSetup(
    items: SeriesSearchItem[],
    searchRequestId: number,
    taskProductType: 'SERIES' | 'ANIME',
  ) {
    const controller = new AbortController()
    seriesSeasonsControllerRef.current = controller

    setSeriesSeasonLoadStates(
      items.reduce<Record<string, SeriesSeasonLoadState>>((states, item) => {
        const hasCatalogIdentity =
          typeof item.tmdb_id === 'number' && item.tmdb_id > 0
        states[getSeriesIngestKey(item)] = hasCatalogIdentity
          ? {
              status: 'loading',
              message: '正在加载可选季数…',
            }
          : {
              status: 'error',
              message:
                taskProductType === 'ANIME'
                  ? '缺少可用的动漫目录 ID，无法加载季度。'
                  : '缺少可用的剧集目录 ID，无法加载季数。',
            }
        return states
      }, {}),
    )

    items.forEach((item) => {
      const tmdbId = item.tmdb_id
      if (typeof tmdbId !== 'number' || tmdbId <= 0) {
        return
      }

      const itemKey = getSeriesIngestKey(item)
      void getSeriesSeasons(tmdbId, controller.signal)
        .then((result) => {
          if (
            controller.signal.aborted ||
            latestRequestIdRef.current !== searchRequestId
          ) {
            return
          }
          const options = Array.from(
            new Set(
              result.season_numbers.filter(
                (seasonNumber) => seasonNumber > 0,
              ),
            ),
          ).sort((left, right) => left - right)
          if (options.length === 0) {
            setSeriesSeasonLoadStates((currentStates) => ({
              ...currentStates,
              [itemKey]: {
                status: 'empty',
                message: '目录服务暂未提供可选的正片季数。',
              },
            }))
            return
          }
          setSeriesSeasonOptions((currentOptions) => ({
            ...currentOptions,
            [itemKey]: options,
          }))
          setSeriesSeasonSelections((currentSelections) => ({
            ...currentSelections,
            [itemKey]: currentSelections[itemKey] ?? options[0],
          }))
          setSeriesSeasonLoadStates((currentStates) => ({
            ...currentStates,
            [itemKey]: {
              status: 'success',
              message: null,
            },
          }))
        })
        .catch((error) => {
          if (controller.signal.aborted || isRequestCanceledError(error)) {
            return
          }
          const message =
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : taskProductType === 'ANIME'
                ? '动漫季度加载失败，请稍后重试。'
                : '剧集季数加载失败，请稍后重试。'
          setSeriesSeasonLoadStates((currentStates) => ({
            ...currentStates,
            [itemKey]: {
              status: 'error',
              message,
            },
          }))
          console.error('series seasons load failed', error)
        })
    })
  }


  function renderRecentIngestSummary() {
    if (recentIngestState.status === 'empty') {
      return null
    }

    if (recentIngestState.status === 'loading') {
      return (
        <div className="mx-auto flex max-w-7xl items-center gap-3 rounded-2xl bg-white px-5 py-4 text-sm font-medium text-slate-500 shadow-[0_12px_30px_rgba(15,23,42,0.03)]">
          <Clock3 className="h-4 w-4 text-slate-400" />
          正在读取最近入库任务…
        </div>
      )
    }

    if (recentIngestState.status === 'error') {
      return (
        <div className="mx-auto max-w-7xl rounded-2xl bg-white px-5 py-4 text-sm font-medium text-slate-500 shadow-[0_12px_30px_rgba(15,23,42,0.03)]">
          {recentIngestState.message ?? '最近入库记录暂时不可用。'}
        </div>
      )
    }

    const item = recentIngestState.item
    if (!item) {
      return null
    }

    return (
      <div className="mx-auto flex max-w-7xl flex-col gap-3 rounded-2xl bg-white px-5 py-4 shadow-[0_12px_30px_rgba(15,23,42,0.03)] sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-slate-400">
            <span>最近入库</span>
            <span className="h-1 w-1 rounded-full bg-slate-300" />
            <span>
              {item.productType === 'MOVIE'
                ? '电影'
                : item.productType === 'ANIME'
                  ? '动漫整季'
                  : '剧集'}
            </span>
            {item.qualityTag ? (
              <>
                <span className="h-1 w-1 rounded-full bg-slate-300" />
                <span>{item.qualityTag}</span>
              </>
            ) : null}
          </div>
          <p className="mt-1 truncate text-sm font-semibold text-slate-950">
            {item.title}
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-4 text-sm">
          <span className="text-slate-500">
            {taskStatusCopy[item.status] ?? item.status} ·{' '}
            {formatTaskTime(item.updatedAt)}
          </span>
          <Link
            to={getTaskRoute(item.mediaType, item.taskId)}
            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-950 transition hover:bg-slate-200"
          >
            查看任务详情
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
          <Link
            to="/tasks"
            className="text-xs font-semibold text-slate-500 transition hover:text-slate-950"
          >
            查看全部任务
          </Link>
        </div>
      </div>
    )
  }

  function renderAutoReleaseConfirmation(selection: AutoReleaseConfirmation) {
    const visible = openMatchKey === selection.itemKey
    const expected = selection.releases.find(item => item.evidence?.inventory?.expected)?.evidence?.inventory?.expected
    return (
      <div key={selection.itemKey} className={visible
        ? 'fixed inset-0 z-40 flex items-center justify-center overflow-hidden bg-slate-950/40 px-3 py-3 backdrop-blur-sm sm:px-4 sm:py-8'
        : 'hidden'}>
        <div role="dialog" aria-modal="true" aria-label="资源选择"
          className="max-h-[calc(100dvh-1.5rem)] w-full max-w-[856px] overflow-y-auto overscroll-contain rounded-2xl bg-card p-3 shadow-2xl sm:max-h-[calc(100dvh-4rem)] sm:p-[18px]">
          <div className="release-picker">
            <header className="line flex-wrap">
              <div><h1>{selection.item.title} <small>{selection.item.year}</small></h1>
                <div className="sub">{selection.seasonNumber == null ? '电影 · ' : <>第 {selection.seasonNumber} 季 · {expected && <>共 {expected} 集 · </>}</>}目标 {selection.qualityTag}</div>
              </div>
              <div className="row shrink-0">
                <button className="sub" disabled={selection.isSubmitting} onClick={handleRefreshAutoReleaseRecommendation}><RefreshCw className="inline-block" /> 刷新</button>
                <button className="sub" disabled={selection.isSubmitting} onClick={() => stopMatch(selection.itemKey)}>
                  {selection.comparison?.status === 'RUNNING' ? '停止匹配' : '关闭'}
                </button>
                <button className="sub" disabled={selection.isSubmitting} onClick={() => setOpenMatchKey(null)}>收起</button>
              </div>
            </header>
          </div>
          {selection.checkingPresence && <p className="mb-2 text-xs text-muted-foreground">正在核对媒体库…</p>}
          {selection.libraryPresence?.replacement_conflict ? (
            <p role="alert" className="mt-5 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-700">{selection.libraryPresence.replacement_conflict}</p>
          ) : selection.libraryPresence?.exists ? (
            <div className="mb-3 text-xs text-slate-600">
              Emby 媒体库中已存在
              {selection.mediaType === 'series' && selection.seasonNumber
                ? `《${selection.libraryPresence.matched_title || selection.item.title}》第 ${selection.seasonNumber} 季`
                : `《${selection.libraryPresence.matched_title || selection.item.title}》`}
              {!selection.libraryPresence.manual_replacement_enabled && '，当前不允许重复入库。'}
            </div>
          ) : null}

          <ReleasePicker tmdb={selection.item.tmdb_id} anime={selection.taskProductType === 'ANIME'} key={selection.comparison?.id ?? selection.itemKey} items={selection.releases} aliases={selection.aliases}
            title={selection.item.title} original={selection.item.original_title} season={selection.seasonNumber}
            comparison={selection.comparison} folded={!visible}
            onSummary={progressMessage => updateMatch(selection.itemKey, current =>
              current.comparison?.id === selection.comparison?.id ? { ...current, progressMessage } : current)}
            onUpdate={data => updateMatch(selection.itemKey, current => {
              if (current.comparison?.id !== data.comparison?.id) return current
              return { ...current, releases: data.items, comparison: data.comparison }
            })}
            busy={selection.isSubmitting} error={selection.submitError} versions={selection.libraryPresence?.versions} replacementVersion={selection.libraryPresence?.replacement_version}
            disabled={Boolean(selection.checkingPresence || selection.libraryPresence?.replacement_conflict || (selection.libraryPresence?.exists && !selection.libraryPresence.manual_replacement_enabled))}
            onSubmit={handleConfirmAutoRelease} />
        </div>
      </div>
    )
  }

  function renderSearchContent() {
    switch (searchState.status) {
      case 'loading':
        return (
          <EmptyState
            title={activeCategoryCopy.loadingTitle}
            description={activeCategoryCopy.loadingDescription}
          />
        )

      case 'error':
        return (
          <EmptyState
            title="搜索失败"
            description={
              searchState.errorMessage ?? activeCategoryCopy.errorMessage
            }
          />
        )

      case 'empty':
        return (
          <EmptyState
            title={activeCategoryCopy.emptyTitle}
            description={activeCategoryCopy.emptyDescription}
          />
        )

      case 'success':
        return (
          <div
            className="mx-auto grid max-w-7xl grid-cols-1 gap-5 lg:grid-cols-2"
          >
            {searchState.items.map((item) => {
              const itemKey = getMediaIngestKey(item)
              const ingestState = mediaIngestStates[itemKey]
              const match = matchesByKey[itemKey]
              const searching = !match && ingestState?.status === 'loading' && !!ingestState.startedAt
              const running = match?.comparison?.status === 'RUNNING'
              const ingestMessage = formatElapsedMessage(
                ingestState?.message,
                ingestState?.startedAt,
                elapsedNow,
              )

              return (
                <MediaCard
                  key={item.id}
                  item={item}
                  releaseSource={releaseSource}
                  quarkMediaType={
                    releaseSource === 'quark'
                      ? category === 'variety'
                        ? 'VARIETY'
                        : category === 'anime'
                          ? 'ANIME'
                          : isSeriesSearchItem(item)
                            ? 'SERIES'
                            : 'MOVIE'
                      : undefined
                  }
                  taskProductType={category === 'anime' ? 'ANIME' : 'SERIES'}
                  addStatus={match ? 'loading' : ingestState?.status}
                  addMessage={match && !match.isSubmitting ? match.progressMessage || ingestMessage : ingestMessage}
                  matchLabel={searching ? '匹配中…' : match && !match.isSubmitting
                    ? running ? '查看进度' : '查看结果' : undefined}
                  onShowMatch={match && !match.isSubmitting ? () => setOpenMatchKey(itemKey) : undefined}
                  onStopMatch={(searching || running) && !match?.isSubmitting ? () => stopMatch(itemKey) : undefined}
                  qualityTags={OPENLIST_QUALITY_TAGS}
                  selectedQualityTag={getSelectedQualityTag(item)}
                  seasonOptions={
                    isSeriesSearchItem(item)
                      ? seriesSeasonOptions[getSeriesIngestKey(item)] ?? []
                      : undefined
                  }
                  selectedSeasonNumber={
                    isSeriesSearchItem(item)
                      ? getSelectedSeasonNumber(item)
                      : undefined
                  }
                  seasonStatus={
                    isSeriesSearchItem(item)
                      ? seriesSeasonLoadStates[getSeriesIngestKey(item)]
                          ?.status
                      : undefined
                  }
                  seasonMessage={
                    isSeriesSearchItem(item)
                      ? seriesSeasonLoadStates[getSeriesIngestKey(item)]
                          ?.message
                      : undefined
                  }
                  onQualityTagChange={handleQualityTagChange}
                  onSeasonNumberChange={
                    isSeriesSearchItem(item)
                      ? handleSeasonNumberChange
                      : undefined
                  }
                  onOpenListIngest={
                    releaseSource === 'quark'
                      ? handleViewMore
                      : handleOpenListIngest
                  }
                  onViewMore={
                    releaseSource === 'prowlarr' ? handleViewMore : undefined
                  }
                />
              )
            })}
          </div>
        )

      case 'idle':
      default:
        return (
          <EmptyState
            title={activeCategoryCopy.idleTitle}
            description={activeCategoryCopy.idleDescription}
          />
        )
    }
  }

  return (
    <PageContainer
      title="资源搜索"
      description="选择磁力或夸克分享，搜索电影、电视剧、综艺或动漫并创建对应入库任务。"
    >
      <div className="space-y-8">
        <div className="flex justify-end">
          <Link
            to="/tasks"
            className="text-sm font-semibold text-slate-600 transition hover:text-slate-950"
          >
            查看全部任务
          </Link>
        </div>

        <div className="flex flex-col items-center gap-5">
          <ReleaseSourceSwitch
            value={releaseSource}
            onChange={handleReleaseSourceChange}
          />
          {!isAnimeFollowMode && (
            <SearchBar
              value={searchText}
              onChange={setSearchText}
              onSubmit={handleSearchSubmit}
              placeholder={activeSearchPlaceholder}
              isSubmitting={isSearching}
              submitDisabled={isSearching}
            />
          )}
          <CategorySwitch
            source={releaseSource}
            value={category}
            onChange={setCategory}
          />
          {releaseSource === 'prowlarr' && category === 'anime' ? (
            <div className="flex flex-col items-center gap-2 text-center">
              {canUseAnimeSubscriptions ? (
                <AnimeModeSwitch
                  value={animeResourceMode}
                  onChange={handleAnimeResourceModeChange}
                />
              ) : null}
              <p className="text-sm text-slate-500">
                {animeResourceModeCopy[animeResourceMode].description}
              </p>
            </div>
          ) : null}
          <SearchHistory
            entries={visibleSearchHistory}
            searchDisabled={isSearching}
            onSelect={handleSearchHistorySelect}
            onRemove={handleSearchHistoryRemove}
            onClear={handleSearchHistoryClear}
          />
        </div>

        {isAnimeFollowMode ? (
          <AnimeFollowSearch
            key={userId}
            value={searchText}
            onChange={setSearchText}
            searchRequest={animeFollowRequest}
            onSearch={requestAnimeFollowSearch}
          />
        ) : (
          <>
            {renderRecentIngestSummary()}
            {renderSearchContent()}
          </>
        )}
      </div>

      {toastMessage ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-6 right-6 z-20"
        >
          <div className="rounded-2xl bg-slate-950 px-4 py-3 text-sm text-white shadow-[0_18px_40px_rgba(15,23,42,0.18)]">
            {toastMessage}
          </div>
        </div>
      ) : null}

      {Object.values(matchesByKey).map(renderAutoReleaseConfirmation)}
    </PageContainer>
  )
}
