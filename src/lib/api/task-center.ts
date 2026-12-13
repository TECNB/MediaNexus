import {
  getJavaErrorMessage,
  isJavaRequestCanceledError,
  javaApiClient,
} from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/magnet-ingest'
import type {
  OpenListManualMagnetRetryResult,
  OpenListReleaseRetryContext,
  OpenListReleaseRetryPayload,
  OpenListTaskCenterDetail,
  OpenListTaskCenterListData,
  OpenListTaskCenterListParams,
  OpenListTaskCenterLogsData,
  OpenListTaskCenterTaskType,
  TaskDecision,
} from '@/types/task-center'
import type {
  QuarkTaskCenterAction,
  QuarkTaskCenterDetail,
  QuarkTaskCenterListData,
  QuarkTaskCenterListParams,
  QuarkTaskCenterLogsData,
} from '@/types/quark-task-center'

const JAVA_TASK_CENTER_ERROR_MESSAGE = '任务中心加载失败，请稍后重试。'

export async function listOpenListTaskCenterItems(
  params: OpenListTaskCenterListParams,
  signal?: AbortSignal,
): Promise<OpenListTaskCenterListData> {
  try {
    const keyword = params.keyword?.trim()
    const response = await javaApiClient.get<
      JavaApiResponse<OpenListTaskCenterListData>
    >('/api/v1/task-center/openlist-ingest/tasks', {
      params: {
        view: params.view,
        state: params.state,
        step: params.step,
        product_type: params.product_type,
        source_type: params.source_type,
        keyword: keyword || undefined,
        page: params.page,
        page_size: params.page_size,
      },
      signal,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items) ||
      typeof response.data.data.total !== 'number'
    ) {
      throw new Error(response.data.message || 'task center fetch failed')
    }

    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || JAVA_TASK_CENTER_ERROR_MESSAGE,
    )
  }
}

export async function getOpenListTaskCenterDetail(
  taskType: OpenListTaskCenterTaskType | string,
  taskId: string,
  signal?: AbortSignal,
  logLimit?: number,
): Promise<OpenListTaskCenterDetail> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<OpenListTaskCenterDetail>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/${encodeURIComponent(
        taskType.toLowerCase(),
      )}/${encodeURIComponent(taskId)}`,
      {
        params: {
          log_limit: logLimit,
        },
        signal,
      },
    )

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.logs)
    ) {
      throw new Error(response.data.message || 'task center detail fetch failed')
    }

    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || JAVA_TASK_CENTER_ERROR_MESSAGE,
    )
  }
}

export async function decideOpenListTask(
  taskType: OpenListTaskCenterTaskType,
  taskId: string,
  action: TaskDecision,
  revision: number,
  signal?: AbortSignal,
) {
  try {
    const { data } = await javaApiClient.post<JavaApiResponse<OpenListTaskCenterDetail>>(
      `/api/v1/task-center/openlist-ingest/tasks/${taskType.toLowerCase()}/${encodeURIComponent(taskId)}/decisions`,
      { action, revision }, { signal },
    )
    if (data.code !== 200 || data.data?.id !== taskId || data.data.task_type !== taskType || !Array.isArray(data.data.logs)) {
      throw new Error(data.message || '未能确认操作结果，请刷新任务。')
    }
    return data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(getJavaErrorMessage(error) || '操作结果待核实，请刷新任务。')
  }
}

export async function listOpenListTaskCenterLogs(
  taskType: OpenListTaskCenterTaskType | string,
  taskId: string,
  params: {
    beforeId?: number
    afterId?: number
    limit?: number
  } = {},
  signal?: AbortSignal,
): Promise<OpenListTaskCenterLogsData> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<OpenListTaskCenterLogsData>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/${encodeURIComponent(
        taskType.toLowerCase(),
      )}/${encodeURIComponent(taskId)}/logs`,
      {
        params: {
          before_id: params.beforeId,
          after_id: params.afterId,
          limit: params.limit,
        },
        signal,
      },
    )

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.logs)
    ) {
      throw new Error(response.data.message || 'task center logs fetch failed')
    }

    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || JAVA_TASK_CENTER_ERROR_MESSAGE,
    )
  }
}

export async function reuseOriginalOpenListManualMagnet(
  taskType: OpenListTaskCenterTaskType | string,
  taskId: string,
): Promise<OpenListManualMagnetRetryResult> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<OpenListManualMagnetRetryResult>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/${encodeURIComponent(
        taskType.toLowerCase(),
      )}/${encodeURIComponent(
        taskId,
      )}/manual-magnet-retries/reuse-original`,
    )

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !response.data.data.detail_path
    ) {
      throw new Error(response.data.message || 'manual magnet retry failed')
    }

    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '创建重试任务失败，请稍后重试。',
    )
  }
}

export async function replaceOpenListManualMagnet(
  taskType: OpenListTaskCenterTaskType | string,
  taskId: string,
  magnet: string,
  acceptUnverifiedRisk = false,
): Promise<OpenListManualMagnetRetryResult> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<OpenListManualMagnetRetryResult>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/${encodeURIComponent(
        taskType.toLowerCase(),
      )}/${encodeURIComponent(taskId)}/manual-magnet-retries/replace-magnet`,
      { magnet, ...(acceptUnverifiedRisk ? { accept_unverified_risk: true } : {}) },
    )

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !response.data.data.detail_path
    ) {
      throw new Error(response.data.message || 'manual magnet retry failed')
    }

    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '创建重试任务失败，请稍后重试。',
    )
  }
}

export async function retryOpenListAdultBatch(
  taskId: string,
  downloadLinks: string[],
): Promise<OpenListManualMagnetRetryResult> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<OpenListManualMagnetRetryResult>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/adult/${encodeURIComponent(
        taskId,
      )}/batch-retries`,
      { download_links: downloadLinks },
    )

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !response.data.data.detail_path
    ) {
      throw new Error(response.data.message || 'adult batch retry failed')
    }

    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '整批重新提交失败，请稍后重试。',
    )
  }
}

export async function getOpenListReleaseRetryContext(
  taskType: string,
  taskId: string,
  signal?: AbortSignal,
): Promise<OpenListReleaseRetryContext> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<OpenListReleaseRetryContext>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/${encodeURIComponent(
        taskType.toLowerCase(),
      )}/${encodeURIComponent(taskId)}/release-retry-context`,
      { signal },
    )

    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'release retry context failed')
    }
    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) {
      throw error
    }
    throw new Error(
      getJavaErrorMessage(error) || '发布资源恢复上下文加载失败。',
    )
  }
}

export async function retryOpenListWithSelectedRelease(
  taskType: string,
  taskId: string,
  release: OpenListReleaseRetryPayload,
  acceptUnverifiedRisk = false,
  matches?: Record<string, number>,
  selection?: import('@/types/resources').EpisodeSelection,
): Promise<OpenListManualMagnetRetryResult> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<OpenListManualMagnetRetryResult>
    >(
      `/api/v1/task-center/openlist-ingest/tasks/${encodeURIComponent(
        taskType.toLowerCase(),
      )}/${encodeURIComponent(taskId)}/release-retries`,
      {
        ...(acceptUnverifiedRisk ? { accept_unverified_risk: true } : {}),
        episode_matches: selection ? undefined : matches,
        selection,
        release_title: release.title,
        indexer: release.indexer,
        size: release.size,
        indexer_id: release.indexer_id,
        download_ref: release.download_ref,
        resolution_tags: release.resolution_tags,
        dynamic_range_tags: release.dynamic_range_tags,
      },
    )

    if (
      response.data.code !== 200 ||
      !response.data.data?.detail_path
    ) {
      throw new Error(response.data.message || 'release retry failed')
    }
    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '发布资源重试创建失败，请稍后重试。',
    )
  }
}

const QUARK_TASK_CENTER_ERROR_MESSAGE = 'Quark 入库任务加载失败，请稍后重试。'

export async function listQuarkTaskCenterItems(
  params: QuarkTaskCenterListParams,
  signal?: AbortSignal,
): Promise<QuarkTaskCenterListData> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<QuarkTaskCenterListData>
    >('/api/v1/task-center/quark-ingest/tasks', {
      params: {
        view: params.view,
        product_type: params.product_type,
        source_type: params.source_type,
        subscription: params.subscription,
        keyword: params.keyword?.trim() || undefined,
        page: params.page,
        page_size: params.page_size,
      },
      signal,
    })

    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.items) ||
      typeof response.data.data.total !== 'number'
    ) {
      throw new Error(response.data.message || 'Quark task center fetch failed')
    }

    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || QUARK_TASK_CENTER_ERROR_MESSAGE,
    )
  }
}

export async function getQuarkTaskCenterDetail(
  taskId: string,
  signal?: AbortSignal,
  logLimit = 100,
): Promise<QuarkTaskCenterDetail> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<QuarkTaskCenterDetail>
    >(
      `/api/v1/task-center/quark-ingest/tasks/${encodeURIComponent(taskId)}`,
      { params: { log_limit: logLimit }, signal },
    )
    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'Quark task detail fetch failed')
    }
    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || 'Quark 任务详情加载失败，请稍后重试。',
    )
  }
}

export async function listQuarkTaskCenterLogs(
  taskId: string,
  params: { beforeId?: number; afterId?: number; limit?: number } = {},
  signal?: AbortSignal,
): Promise<QuarkTaskCenterLogsData> {
  try {
    const response = await javaApiClient.get<
      JavaApiResponse<QuarkTaskCenterLogsData>
    >(
      `/api/v1/task-center/quark-ingest/tasks/${encodeURIComponent(taskId)}/logs`,
      {
        params: {
          before_id: params.beforeId,
          after_id: params.afterId,
          limit: params.limit,
        },
        signal,
      },
    )
    if (
      response.data.code !== 200 ||
      !response.data.data ||
      !Array.isArray(response.data.data.logs)
    ) {
      throw new Error(response.data.message || 'Quark task logs fetch failed')
    }
    return response.data.data
  } catch (error) {
    if (isJavaRequestCanceledError(error)) throw error
    throw new Error(
      getJavaErrorMessage(error) || 'Quark 任务日志加载失败，请稍后重试。',
    )
  }
}

export async function retryQuarkTaskCenter(
  taskId: string,
  childTaskIds: string[] = [],
): Promise<QuarkTaskCenterAction> {
  try {
    const response = await javaApiClient.post<
      JavaApiResponse<QuarkTaskCenterAction>
    >(
      `/api/v1/task-center/quark-ingest/tasks/${encodeURIComponent(taskId)}/retry`,
      { child_task_ids: childTaskIds },
    )
    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'Quark retry failed')
    }
    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || 'Quark 任务重试提交失败，请稍后重试。',
    )
  }
}

export async function updateQuarkTaskSubscription(
  taskId: string,
  childId: string,
  enabled: boolean,
): Promise<QuarkTaskCenterAction> {
  try {
    const response = await javaApiClient.patch<
      JavaApiResponse<QuarkTaskCenterAction>
    >(
      `/api/v1/task-center/quark-ingest/tasks/${encodeURIComponent(
        taskId,
      )}/children/${encodeURIComponent(childId)}/subscription`,
      { enabled },
    )
    if (response.data.code !== 200 || !response.data.data) {
      throw new Error(response.data.message || 'Quark subscription update failed')
    }
    return response.data.data
  } catch (error) {
    throw new Error(
      getJavaErrorMessage(error) || '自动更新设置失败，请稍后重试。',
    )
  }
}

export async function taskPoster(type: OpenListTaskCenterTaskType, id: string, signal: AbortSignal) {
  const { data } = await javaApiClient.get<JavaApiResponse<string | null>>(
    `/api/v1/task-center/openlist-ingest/tasks/${type.toLowerCase()}/${encodeURIComponent(id)}/poster`,
    { signal },
  )
  return data.code === 200 ? data.data : null
}
