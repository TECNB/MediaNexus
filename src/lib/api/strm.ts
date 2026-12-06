import { getJavaErrorMessage, isJavaRequestCanceledError, javaApiClient } from '@/lib/java-api'
import { strmUserMessage } from '@/lib/strm-task-state'
import type { StrmApiResponse, StrmTaskLog, StrmTasks, StrmRunResult } from '@/types/strm'

async function getStrmData<T>(path: string, signal?: AbortSignal, params?: { taskId: string }): Promise<T> {
  try {
    const response = await javaApiClient.get<StrmApiResponse<T>>(path, { signal, params })
    if (response.data.code !== 200 || response.data.data == null) {
      throw new Error(response.data.message || 'STRM 更新失败，请稍后重试。')
    }
    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(strmUserMessage(getJavaErrorMessage(error) ?? 'STRM 更新失败，请稍后重试。'))
  }
}

export function getStrmTasks(signal?: AbortSignal) {
  return getStrmData<StrmTasks>('/api/v1/admin/strm/tasks', signal)
}

export async function getStrmTaskLog(taskId: string, signal?: AbortSignal) {
  const log = await getStrmData<StrmTaskLog>('/api/v1/admin/strm/tasks/log', signal, { taskId })
  if (log.taskId !== taskId) throw new Error('STRM 日志任务不匹配，请重新读取。')
  return log
}

export class StrmRunRejectedError extends Error {}

/** A run request is sent once. Transport errors must be verified from task state, never replayed. */
export async function runStrmTask(taskId: string, requestId: string): Promise<StrmRunResult> {
  try {
    const { data } = await javaApiClient.post<StrmApiResponse<StrmRunResult>>('/api/v1/admin/strm/tasks/run', { taskId, requestId })
    if (data.code !== 200 || !data.data) throw new StrmRunRejectedError(data.message || 'STRM 未提交，请检查任务状态。')
    if (data.data.taskId !== taskId) throw new Error('STRM 运行响应任务不匹配，请查看任务状态，勿重复提交。')
    return data.data
  } catch (error) {
    if (error instanceof StrmRunRejectedError) throw error
    const status = (error as { response?: { status?: number } }).response?.status
    if (status && [400, 401, 403, 404, 409, 429].includes(status)) {
      throw new StrmRunRejectedError(strmUserMessage(getJavaErrorMessage(error) ?? 'STRM 未提交，请检查任务状态。'))
    }
    throw new Error(strmUserMessage(getJavaErrorMessage(error) ?? 'STRM 提交结果待核实，请查看状态与日志，勿重复提交。'))
  }
}
