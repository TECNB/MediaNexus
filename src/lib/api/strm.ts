import { getJavaErrorMessage, isJavaRequestCanceledError, javaApiClient } from '@/lib/java-api'
import { strmUserMessage } from '@/lib/strm-task-state'
import type { StrmApiResponse, StrmTaskLog, StrmTasks } from '@/types/strm'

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
