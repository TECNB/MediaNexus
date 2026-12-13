import { getJavaErrorMessage, isJavaRequestCanceledError, javaApiClient } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/anime'
import type { AnimeBackfillBatch, AnimeFollowOverview, AnimeFollowRssChange, AnimeFollowRssPreviewRequest, AnimeFollowSearchResult, AnimeFollowSubscriptionResult } from '@/types/anime-follow'

export function getAnimeFollowOverview(signal?: AbortSignal): Promise<AnimeFollowOverview> {
  return request(
    () => javaApiClient.get<JavaApiResponse<AnimeFollowOverview>>(`${base}/overview`, { signal }),
    '追更看板加载失败，请稍后重试。',
  )
}

const base = '/api/v1/resources/anime/follow'

async function request<T>(action: () => Promise<{ data: JavaApiResponse<T> }>, fallback: string): Promise<T> {
  try {
    const { data } = await action()
    if (data.code !== 200 || data.data === null) {
      throw new Error(data.message || fallback)
    }
    return data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(getJavaErrorMessage(error) ?? fallback)
  }
}

export function getAnimeFollowProviders(signal?: AbortSignal): Promise<string[]> {
  return request(
    () => javaApiClient.get<JavaApiResponse<string[]>>(`${base}/providers`, { signal }),
    '搜索站点加载失败，请稍后重试。',
  )
}

export function searchAnimeFollow(term: string, site: string, signal?: AbortSignal): Promise<AnimeFollowSearchResult> {
  return request(
    () => javaApiClient.get<JavaApiResponse<AnimeFollowSearchResult>>(`${base}/search`, {
      params: { term: term.trim(), site },
      signal,
    }),
    '追番搜索失败，请稍后重试。',
  )
}

export function subscribeAnimeFollow(candidateRef: string, signal?: AbortSignal): Promise<AnimeFollowSubscriptionResult> {
  return request(
    () => javaApiClient.post<JavaApiResponse<AnimeFollowSubscriptionResult>>(`${base}/subscribe`, {
      candidate_ref: candidateRef,
    }, { signal }),
    '创建订阅失败，请稍后重试。',
  )
}

export function previewAnimeFollowRss(ruleId: number, body: AnimeFollowRssPreviewRequest, signal?: AbortSignal): Promise<AnimeFollowRssChange> {
  return request(
    () => javaApiClient.post<JavaApiResponse<AnimeFollowRssChange>>(`${base}/rules/${ruleId}/rss/preview`, body, { signal }),
    'RSS 预览失败，请稍后重试。',
  )
}

// A confirmation may already have reached the server when its response is lost.
// Retry only this operation ID; closing the UI must not abort or replay it.
export function confirmAnimeFollowRss(operationId: string): Promise<AnimeFollowRssChange> {
  return request(
    () => javaApiClient.post<JavaApiResponse<AnimeFollowRssChange>>(`${base}/rss-changes/${encodeURIComponent(operationId)}/confirm`),
    '保存结果暂未确认，请重新确认同一操作。',
  )
}

export type FollowStateResult = {
  status: 'CONFIRMED' | 'CONFLICT' | 'CANCELLED' | 'UNKNOWN' | 'NOT_FOUND'
  rule_id: number | null
  message: string
}

export function changeFollowState(ruleId: number, enabled: boolean, operationId: string): Promise<FollowStateResult> {
  return request(
    () => javaApiClient.post<JavaApiResponse<FollowStateResult>>(`${base}/rules/${ruleId}/state`, {
      enabled, operation_id: operationId,
    }),
    '启停结果待核实，请查询原操作。',
  )
}

export function inspectFollowState(operationId: string): Promise<FollowStateResult> {
  return request(
    () => javaApiClient.get<JavaApiResponse<FollowStateResult>>(`${base}/rule-operations/${encodeURIComponent(operationId)}`),
    '启停结果待核实，请稍后查询。',
  )
}

export function submitAnimeBackfill(ruleId: number, operationId: string): Promise<AnimeBackfillBatch> {
  return request(
    () => javaApiClient.post<JavaApiResponse<AnimeBackfillBatch>>(`${base}/rules/${ruleId}/backfill`,
      { operation_id: operationId }, { timeout: 120_000 }),
    '提交结果待核实，请查询原批次。',
  )
}

export function readAnimeBackfill(ruleId: number, operationId: string): Promise<AnimeBackfillBatch> {
  return request(
    () => javaApiClient.get<JavaApiResponse<AnimeBackfillBatch>>(`${base}/rules/${ruleId}/backfill/${encodeURIComponent(operationId)}`),
    '批次结果暂不可用，请稍后再查。',
  )
}
