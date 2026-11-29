import { getJavaErrorMessage, isJavaRequestCanceledError, javaApiClient } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/javdb-automation'

export type LtxRun = {
  scope: 'DAILY' | 'WEEKLY'
  status: string
  started_at: string
  finished_at: string
  replaced: number
  skipped: number
  failed: number
  lines: string[]
}

export type LtxReplacementView = {
  enabled: boolean
  daily_days: number
  weekly_days: number
  running: boolean
  last_run: LtxRun | null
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
