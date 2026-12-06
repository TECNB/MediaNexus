import { getJavaErrorMessage, isJavaRequestCanceledError, javaApiClient } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/javdb-automation'

export type LtxOutcome = 'REPLACED' | 'FAILED' | 'SKIPPED'
export type LtxSkipReason = 'NO_LTX_SOURCE' | 'ALREADY_LTX' | 'STRM_COUNT' | 'OTHER_SKIP'

export type LtxRun = {
  id: string
  scope: 'DAILY' | 'WEEKLY'
  status: string
  started_at: string
  finished_at: string | null
  replaced: number
  skipped: number
  failed: number
  details_available: boolean
}

export type LtxReplacementView = {
  enabled: boolean
  daily_days: number
  weekly_days: number
  running: boolean
  last_run: LtxRun | null
  current_run?: LtxRun | null
}

export type LtxRunItem = {
  id: string
  date_dir: string
  folder: string
  is_temp: boolean
  outcome: string
  reason_code: string
  reason_label: string
  detail: string
  task_id: string | null
  task_status: string | null
  detail_path: string | null
}

export type LtxItemsQuery = {
  outcome: LtxOutcome
  reason_code?: LtxSkipReason
  q?: string
  page: number
  page_size: number
}

export type LtxItemsPage = {
  items: LtxRunItem[]
  total: number
  page: number
  page_size: number
  reason_counts: Record<string, number>
}

const fallback = 'LTX 替换请求失败，请稍后重试。'

async function request<T>(requester: () => Promise<{ data: JavaApiResponse<T> }>) {
  try {
    const response = await requester()
    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || fallback)
    }
    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(getJavaErrorMessage(error) ?? fallback)
  }
}

export function getLtxReplacement(signal?: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.get('/api/v1/admin/ltx-replacement', { signal }))
}

export function saveLtxReplacement(body: { enabled: boolean; daily_days: number; weekly_days: number }, signal?: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.put('/api/v1/admin/ltx-replacement', body, { signal }))
}

export function startLtxReplacement(scope: 'DAILY' | 'WEEKLY', signal?: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.post('/api/v1/admin/ltx-replacement/runs', { scope }, { signal }))
}

export function getLtxRunItems(runId: string, params: LtxItemsQuery, signal?: AbortSignal) {
  return request<LtxItemsPage>(() => javaApiClient.get(`/api/v1/admin/ltx-replacement/runs/${encodeURIComponent(runId)}/items`, { params, signal }))
}
