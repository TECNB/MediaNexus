import axios from 'axios'

import apiClient from '@/lib/axios'
import { getJavaErrorMessage, javaApiClient } from '@/lib/java-api'
import type {
  MovieMagnetIngestTask,
  SeriesMagnetIngestTask,
} from '@/types/magnet-ingest'
import type {
  AddMovieResourceRequest,
  AddMovieResourceResponse,
  CreateMovieOpenListIngestPayload,
  CreateMovieReleaseOpenListIngestPayload,
  CreateSeriesOpenListIngestPayload,
  CreateSeriesReleaseOpenListIngestPayload,
  MovieReleaseRecommendationPayload,
  MovieReleaseSearchPayload,
  MediaLibraryPresenceData,
  MediaLibraryPresenceParams,
  MovieQualityProfile,
  MovieQualityProfilesResponse,
  MovieSearchItem,
  ProwlarrReleaseRecommendationData,
  ProwlarrReleaseSearchData,
  ReleaseComparison,
  QuarkReleaseSearchData,
  QuarkReleaseLinkCheckData,
  QuarkReleaseLinkCheckPayload,
  QuarkReleaseSearchPayload,
  ReleaseEpisodeCoverageData,
  ReleaseEpisodeCoveragePayload,
  SearchProwlarrReleasesParams,
  SeriesReleaseRecommendationPayload,
  SeriesReleaseSearchPayload,
  SeriesSeasonsData,
  SeriesSearchItem,
} from '@/types/resources'

type JavaApiResponse<TData> = {
  code: number
  message: string
  data: TData | null
}

const PROWLARR_RELEASE_REQUEST_TIMEOUT_MS = 120_000
const QUARK_RELEASE_REQUEST_TIMEOUT_MS = 30_000

export async function getReleaseEpisodeCoverage(
  payload: ReleaseEpisodeCoveragePayload,
  signal?: AbortSignal,
): Promise<ReleaseEpisodeCoverageData> {
  const response = await javaApiClient.post<JavaApiResponse<ReleaseEpisodeCoverageData>>(
    '/api/v1/resources/releases/episode-coverage', payload, { signal, timeout: 5000 },
  )
  const coverage = response.data.data
  if (response.data.code !== 200 || !coverage ||
      !['CHECKING', 'VERIFIED', 'UNVERIFIED'].includes(coverage.status) ||
      (coverage.status === 'VERIFIED' &&
        (!Number.isInteger(coverage.matched) || !Number.isInteger(coverage.expected) ||
          coverage.matched! < 0 || coverage.expected! <= 0 || coverage.matched! > coverage.expected!))) {
    throw new Error('集数覆盖暂时无法核验。')
  }
  return coverage
}

function getAxiosErrorMessage(error: unknown) {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message

    if (typeof message === 'string' && message.trim()) {
      return message.trim()
    }
  }

  if (error instanceof Error && error.message.trim()) {
    return error.message.trim()
  }

  return null
}

async function searchJavaResources<TItem>(
  path: string,
  term: string,
  fallbackMessage: string,
  signal?: AbortSignal,
) {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<{ items: TItem[] }>
    >(path, {
      params: { term: term.trim() },
      signal,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(response.data.message || fallbackMessage)
    }

    return response.data.data.items
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }

    throw new Error(getJavaErrorMessage(error) || fallbackMessage)
  }
}

export async function searchMovies(
  term: string,
  signal?: AbortSignal,
): Promise<MovieSearchItem[]> {
  return searchJavaResources<MovieSearchItem>(
    '/api/v1/resources/movies/search',
    term,
    '电影搜索失败，请稍后重试。',
    signal,
  )
}

export async function getMovieQualityProfiles(
  signal?: AbortSignal,
): Promise<MovieQualityProfile[]> {
  try {
    const response = await apiClient.get<MovieQualityProfilesResponse>(
      '/api/v1/resources/movies/quality-profiles',
      { signal },
    )

    if (!response.data.success) {
      throw new Error(response.data.message || 'quality profiles fetch failed')
    }

    const items = response.data.data?.items

    if (!Array.isArray(items)) {
      throw new Error(response.data.message || 'quality profiles fetch failed')
    }

    return items
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }

    throw new Error(
      getAxiosErrorMessage(error) || '质量档位加载失败，请稍后重试。',
    )
  }
}

export async function addMovieResource(
  payload: AddMovieResourceRequest,
): Promise<AddMovieResourceResponse['data']> {
  try {
    const response = await apiClient.post<AddMovieResourceResponse>(
      '/api/v1/resources/movies/add',
      payload,
    )

    if (
      !response.data.success ||
      response.data.data?.status !== 'search_started'
    ) {
      throw new Error(response.data.message || 'failed to start movie search')
    }

    return response.data.data
  } catch (error) {
    throw new Error(
      getAxiosErrorMessage(error) || '搜索发起失败，请稍后重试。',
    )
  }
}

export async function createMovieOpenListIngest(
  payload: CreateMovieOpenListIngestPayload,
): Promise<MovieMagnetIngestTask> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<MovieMagnetIngestTask>
    >('/api/v1/resources/movies/openlist-ingest', payload)

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'movie openlist ingest failed')
    }

    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '电影入库任务创建失败，请稍后重试。',
    )
  }
}

export async function searchSeries(
  term: string,
  signal?: AbortSignal,
): Promise<SeriesSearchItem[]> {
  return searchJavaResources<SeriesSearchItem>(
    '/api/v1/resources/series/search',
    term,
    '剧集搜索失败，请稍后重试。',
    signal,
  )
}

export async function getSeriesSeasons(
  tmdbId: number,
  signal?: AbortSignal,
): Promise<SeriesSeasonsData> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<SeriesSeasonsData>
    >(
      '/api/v1/resources/series/seasons',
      {
        params: {
          tmdb_id: tmdbId,
        },
        signal,
      },
    )

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'series seasons fetch failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }

    throw new Error(
      getJavaErrorMessage(error) || '剧集季数加载失败，请稍后重试。',
    )
  }
}

export async function checkMediaLibraryPresence(
  params: MediaLibraryPresenceParams,
  signal?: AbortSignal,
): Promise<MediaLibraryPresenceData> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<MediaLibraryPresenceData>
    >('/api/v1/media-library/presence', { params, signal })

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'media library presence check failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }

    throw new Error(
      getJavaErrorMessage(error) || '媒体库存在性检查暂时不可用。',
    )
  }
}

export async function createSeriesOpenListIngest(
  payload: CreateSeriesOpenListIngestPayload,
): Promise<SeriesMagnetIngestTask> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<SeriesMagnetIngestTask>
    >('/api/v1/resources/series/openlist-ingest', payload)

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'series openlist ingest failed')
    }

    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '剧集入库任务创建失败，请稍后重试。',
    )
  }
}

export async function searchProwlarrReleases(
  params: SearchProwlarrReleasesParams,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseSearchData> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<ProwlarrReleaseSearchData>
    >('/api/v1/resources/releases/search', {
      params,
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(response.data.message || 'prowlarr release search failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || '发布资源加载失败，请稍后重试。',
    )
  }
}

export async function searchQuarkReleases(
  payload: QuarkReleaseSearchPayload,
  signal?: AbortSignal,
): Promise<QuarkReleaseSearchData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<QuarkReleaseSearchData>
    >('/api/v1/resources/quark/releases/search', payload, {
      signal,
      timeout: QUARK_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(response.data.message || 'quark release search failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || 'Quark 资源搜索失败，请稍后重试。',
    )
  }
}

export async function checkQuarkReleaseLinks(
  payload: QuarkReleaseLinkCheckPayload,
  signal?: AbortSignal,
): Promise<QuarkReleaseLinkCheckData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<QuarkReleaseLinkCheckData>
    >('/api/v1/resources/quark/releases/links/check', payload, {
      signal,
      timeout: QUARK_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(response.data.message || 'quark release link check failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || 'Quark 链接有效性检查失败，请稍后重试。',
    )
  }
}

function pollDelay(started: number) {
  return Date.now() - started < 5000 ? 500 : 1000
}

// Let the start request return its server ID even when superseded, so we can cancel it.
export async function firstReleaseBatch(request: Promise<ProwlarrReleaseSearchData>, signal: AbortSignal) {
  let snapshot = await request
  const id = snapshot.comparison?.id
  if (!id) return snapshot
  const cancel = () => {
    void javaApiClient.delete('/api/v1/resources/releases/comparisons/' + encodeURIComponent(id)).catch(() => {})
  }
  if (signal.aborted) {
    cancel()
    throw new DOMException('搜索已取消', 'AbortError')
  }
  signal.addEventListener('abort', cancel, { once: true })
  const started = Date.now()
  while (!snapshot.items.length && snapshot.comparison?.status === 'RUNNING') {
    await new Promise(resolve => setTimeout(resolve, pollDelay(started)))
    signal.throwIfAborted()
    try {
      snapshot = await getReleaseComparison(id, signal)
    } catch {
      signal.throwIfAborted()
      // Hand the live ID to the progress component for transport recovery.
      break
    }
  }
  return snapshot
}

export function observeReleaseComparison(comparison: Pick<ReleaseComparison, 'id' | 'status'>, observer: {
  signal: AbortSignal
  onSnapshot: (snapshot: ProwlarrReleaseSearchData) => void
  onError: () => void
}) {
  const { signal } = observer
  if (comparison.status !== 'RUNNING' || signal.aborted) return
  const started = Date.now()
  let timer: ReturnType<typeof setTimeout>
  const poll = async () => {
    try {
      const snapshot = await getReleaseComparison(comparison.id, signal)
      if (signal.aborted) return
      observer.onSnapshot(snapshot)
      if (snapshot.comparison?.status === 'RUNNING' && !signal.aborted) timer = setTimeout(poll, pollDelay(started))
    } catch {
      if (!signal.aborted) observer.onError()
    }
  }
  timer = setTimeout(poll, pollDelay(started))
  signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
}

export async function getReleaseComparison(id: string, signal?: AbortSignal): Promise<ProwlarrReleaseSearchData> {
  const response = await javaApiClient.get<JavaApiResponse<ProwlarrReleaseSearchData>>(
    `/api/v1/resources/releases/comparisons/${encodeURIComponent(id)}`, { signal },
  )
  if (response.data.code !== 200 || !response.data.data) throw new Error(response.data.message || '比较进度读取失败。')
  return response.data.data
}

export async function continueReleaseComparison(id: string, signal?: AbortSignal): Promise<ProwlarrReleaseSearchData> {
  const response = await javaApiClient.post<JavaApiResponse<ProwlarrReleaseSearchData>>(
    `/api/v1/resources/releases/comparisons/${encodeURIComponent(id)}/continue`, undefined,
    { signal, timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS },
  )
  if (response.data.code !== 200 || !response.data.data) throw new Error(response.data.message || '继续比较失败。')
  return response.data.data
}

export async function recommendMovieRelease(
  payload: MovieReleaseRecommendationPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseRecommendationData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseRecommendationData>
    >('/api/v1/resources/movies/releases/recommendation', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    const data = response.data.data
    const items = Array.isArray(data?.items)
      ? data.items
      : data?.item
        ? [data.item]
        : []
    const item = data?.comparison ? data.item : data?.item ?? items[0] ?? null

    if (response.data.code !== 200 || !data || (!data.comparison && !item)) {
      throw new Error(
        response.data.message || 'movie release recommendation failed',
      )
    }

    return {
      ...data,
      item,
      items,
    }
  } catch (error) {
    if (isRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || '电影发布资源推荐失败，请稍后重试。',
    )
  }
}

export async function refreshMovieReleaseRecommendation(
  payload: MovieReleaseRecommendationPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseRecommendationData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseRecommendationData>
    >('/api/v1/resources/movies/releases/recommendation/refresh', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    const data = response.data.data
    const items = Array.isArray(data?.items)
      ? data.items
      : data?.item
        ? [data.item]
        : []
    const item = data?.comparison ? data.item : data?.item ?? items[0] ?? null

    if (response.data.code !== 200 || !data || (!data.comparison && !item)) {
      throw new Error(
        response.data.message || 'movie release recommendation refresh failed',
      )
    }

    return {
      ...data,
      item,
      items,
    }
  } catch (error) {
    if (isRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || '电影发布资源刷新失败，请稍后重试。',
    )
  }
}

export async function searchMovieReleases(
  payload: MovieReleaseSearchPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseSearchData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseSearchData>
    >('/api/v1/resources/movies/releases/search', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(response.data.message || 'movie release search failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || '电影发布资源加载失败，请稍后重试。',
    )
  }
}

export async function refreshMovieReleases(
  payload: MovieReleaseSearchPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseSearchData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseSearchData>
    >('/api/v1/resources/movies/releases/search/refresh', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(
        response.data.message || 'movie release search refresh failed',
      )
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || '电影发布资源刷新失败，请稍后重试。',
    )
  }
}

export async function recommendSeriesRelease(
  payload: SeriesReleaseRecommendationPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseRecommendationData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseRecommendationData>
    >('/api/v1/resources/series/releases/recommendation', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    const data = response.data.data
    const items = Array.isArray(data?.items)
      ? data.items
      : data?.item
        ? [data.item]
        : []
    const item = data?.comparison ? data.item : data?.item ?? items[0] ?? null

    if (response.data.code !== 200 || !data || (!data.comparison && !item)) {
      throw new Error(
        response.data.message || 'series release recommendation failed',
      )
    }

    return {
      ...data,
      item,
      items,
    }
  } catch (error) {
    if (isRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || '剧集发布资源推荐失败，请稍后重试。',
    )
  }
}

export async function refreshSeriesReleaseRecommendation(
  payload: SeriesReleaseRecommendationPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseRecommendationData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseRecommendationData>
    >('/api/v1/resources/series/releases/recommendation/refresh', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    const data = response.data.data
    const items = Array.isArray(data?.items)
      ? data.items
      : data?.item
        ? [data.item]
        : []
    const item = data?.comparison ? data.item : data?.item ?? items[0] ?? null

    if (response.data.code !== 200 || !data || (!data.comparison && !item)) {
      throw new Error(
        response.data.message || 'series release recommendation refresh failed',
      )
    }

    return {
      ...data,
      item,
      items,
    }
  } catch (error) {
    if (isRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || '剧集发布资源刷新失败，请稍后重试。',
    )
  }
}

export async function searchSeriesReleases(
  payload: SeriesReleaseSearchPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseSearchData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseSearchData>
    >('/api/v1/resources/series/releases/search', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(response.data.message || 'series release search failed')
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || '剧集发布资源加载失败，请稍后重试。',
    )
  }
}

export async function refreshSeriesReleases(
  payload: SeriesReleaseSearchPayload,
  signal?: AbortSignal,
): Promise<ProwlarrReleaseSearchData> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<ProwlarrReleaseSearchData>
    >('/api/v1/resources/series/releases/search/refresh', payload, {
      signal,
      timeout: PROWLARR_RELEASE_REQUEST_TIMEOUT_MS,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items)
    ) {
      throw new Error(
        response.data.message || 'series release search refresh failed',
      )
    }

    return response.data.data
  } catch (error) {
    if (isRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || '剧集发布资源刷新失败，请稍后重试。',
    )
  }
}

export async function createMovieReleaseOpenListIngest(
  payload: CreateMovieReleaseOpenListIngestPayload,
): Promise<MovieMagnetIngestTask> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<MovieMagnetIngestTask>
    >('/api/v1/resources/movies/releases/openlist-ingest', payload)

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'movie release ingest failed')
    }
    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '电影发布资源入库失败，请稍后重试。',
    )
  }
}

export async function submitSeriesParts(
  target: Pick<CreateSeriesReleaseOpenListIngestPayload, 'title' | 'original_title' | 'tmdb_id' | 'season_number' | 'task_product_type' | 'replacement_version'>,
  parts: import('@/types/resources').ReleasePart[],
) {
  const packages = parts.map(({ release, selection }) => ({
    ...target, replacement_version: parts.length === 1 ? target.replacement_version : undefined,
    selection, release_title: release.title, indexer: release.indexer, size: release.size,
    indexer_id: release.indexer_id, download_ref: release.download_ref,
    resolution_tags: release.resolution_tags, dynamic_range_tags: release.dynamic_range_tags,
  }))
  if (packages.length === 1) return createSeriesReleaseOpenListIngest(packages[0])
  try {
    const { data } = await javaApiClient.post<JavaApiResponse<{ id: string }>>(
      '/api/v1/resources/series/releases/combination', { packages },
    )
    if (data.code !== 200 || !data.data?.id) throw new Error(data.message || '组合入库失败')
    return data.data
  } catch (error) {
    throw new Error(getJavaErrorMessage(error) || '组合入库失败，请核对所选资源。')
  }
}

export async function createSeriesReleaseOpenListIngest(
  payload: CreateSeriesReleaseOpenListIngestPayload,
): Promise<SeriesMagnetIngestTask> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<SeriesMagnetIngestTask>
    >('/api/v1/resources/series/releases/openlist-ingest', payload)

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'series release ingest failed')
    }
    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '剧集发布资源入库失败，请稍后重试。',
    )
  }
}

export function isRequestCanceledError(error: unknown) {
  return (
    axios.isCancel(error) ||
    (axios.isAxiosError(error) && error.code === 'ERR_CANCELED')
  )
}
