import { isAxiosError } from 'axios'
import type { TaskDisplay, TaskStep } from '@/types/task-center'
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
  pause_requested?: boolean
  resumed_at?: string | null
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
      if (response.data.code === 409) throw new LtxConflict(response.data.message)
      throw new Error(response.data.message || fallback)
    }
    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    if (error instanceof LtxConflict) throw error
    if (isAxiosError(error) && error.response?.status === 409) throw new LtxConflict(getJavaErrorMessage(error) ?? fallback)
    throw new Error(getJavaErrorMessage(error) ?? fallback)
  }
}

export function getLtxReplacement(signal?: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.get('/api/v1/admin/ltx-replacement', { signal }))
}

export function saveLtxReplacement(body: { enabled: boolean; daily_days: number; weekly_days: number }, signal?: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.put('/api/v1/admin/ltx-replacement', body, { signal }))
}

export function resumeLtxTask(id: string, signal: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.post(`/api/v1/admin/ltx-replacement/tasks/${encodeURIComponent(id)}/resume`, {}, { signal }))
}

export function pauseLtxReplacement(id: string, signal: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.post(`/api/v1/admin/ltx-replacement/runs/${encodeURIComponent(id)}/pause`, {}, { signal }))
}

export function startLtxReplacement(scope: 'DAILY' | 'WEEKLY', signal?: AbortSignal) {
  return request<LtxReplacementView>(() => javaApiClient.post('/api/v1/admin/ltx-replacement/runs', { scope }, { signal }))
}

export function getLtxRunItems(runId: string, params: LtxItemsQuery, signal?: AbortSignal) {
  return request<LtxItemsPage>(() => javaApiClient.get(`/api/v1/admin/ltx-replacement/runs/${encodeURIComponent(runId)}/items`, { params, signal }))
}

export const scopes = { DAILY: '每日窗口', WEEKLY: '每周补看' }

export class LtxConflict extends Error {}

export type LtxSummary = {
  run: LtxRun
  trigger_type: 'MANUAL' | 'SCHEDULED' | null
  daily_days: number
  weekly_days: number
  total: number | null
}

export type LtxEntry = Pick<LtxRunItem, 'id' | 'date_dir' | 'folder' | 'reason_label' | 'detail' | 'detail_path'> & {
  outcome: LtxOutcome | 'PROCESSING'
  display: TaskDisplay | null
  milestones: Partial<Record<TaskStep, number>>
  ended_at: number | null
}

export type LtxReport = { summary: LtxSummary; items: LtxEntry[] }
export type LtxHistory = { items: LtxSummary[]; total: number; page: number }

export function getLtxHistory(page: number, signal: AbortSignal) {
  return request<LtxHistory>(() => javaApiClient.get('/api/v1/admin/ltx-replacement/runs', { params: { page }, signal }))
}

export function getLtxReport(id: string, signal: AbortSignal) {
  return request<LtxReport>(() => javaApiClient.get('/api/v1/admin/ltx-replacement/runs/' + encodeURIComponent(id), { signal }))
}
