import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type UIEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  Loader2,
  RotateCcw,
  Send,
} from 'lucide-react'

import { ReminderContext } from '@/components/task-center/use-reminders'
import { PageContainer } from '@/components/layout/page-container'
import { magnetHint } from '@/components/task-center/execution-format'
import { retainEvidence } from '@/components/task-center/organization-motion'
import { TaskExecutionView } from '@/components/task-center/task-execution'
import { Button } from '@/components/ui/button'
import {
  decideOpenListTask,
  getOpenListTaskCenterDetail,
  listOpenListTaskCenterLogs,
  replaceOpenListManualMagnet,
  retryOpenListAdultBatch,
  reuseOriginalOpenListManualMagnet,
} from '@/lib/api/task-center'
import { isJavaRequestCanceledError } from '@/lib/java-api'
import { submitManualMagnet } from '@/lib/release-selection'
import { resumeLtxTask } from '@/lib/api/ltx-replacement'
import { useAuth } from '@/lib/use-auth'
import { collectTaskLogHistory, sanitizeLogText, structuredLogDetail } from '@/lib/task-log'
import type {
  TaskDecision,
  OpenListTaskCenterDetail,
  OpenListTaskCenterLog,
} from '@/types/task-center'

type PageStatus = 'loading' | 'success' | 'error'

type PageState = {
  status: PageStatus
  detail: OpenListTaskCenterDetail | null
  message: string | null
}

type RetrySubmitAction = 'reuse' | 'replace'

const DETAIL_POLL_INTERVAL_MS = 2000
const LOG_PAGE_SIZE = 100
const supportedTaskTypes = new Set(['movie', 'series', 'anime', 'adult'])

function normalizeTaskType(value: string | undefined) {
  const normalized = value?.trim().toLowerCase()
  return normalized && supportedTaskTypes.has(normalized) ? normalized : null
}

function taskIdentity(detail: OpenListTaskCenterDetail) {
  return `${detail.task_type}:${detail.id}`
}

function isSameTask(
  current: OpenListTaskCenterDetail | null,
  incoming: OpenListTaskCenterDetail,
) {
  return current !== null && taskIdentity(current) === taskIdentity(incoming)
}

function firstLogId(logs: OpenListTaskCenterLog[]) {
  return logs.length > 0 ? logs[0].id : null
}

function lastLogId(logs: OpenListTaskCenterLog[]) {
  return logs.length > 0 ? logs[logs.length - 1].id : null
}

function mergeLogs(
  current: OpenListTaskCenterLog[],
  incoming: OpenListTaskCenterLog[],
) {
  const byId = new Map<number, OpenListTaskCenterLog>()
  for (const log of current) {
    byId.set(log.id, log)
  }
  for (const log of incoming) {
    byId.set(log.id, log)
  }
  return Array.from(byId.values()).sort((left, right) => left.id - right.id)
}


function FailedAdultMagnetsCard({
  detail,
}: {
  detail: OpenListTaskCenterDetail
}) {
  if (detail.task_type !== 'ADULT' || detail.failed_magnets.length === 0) {
    return null
  }

  return (
    <section className="rounded-[28px] border border-rose-200 bg-rose-50/70 p-5">
      <div>
        <p className="text-sm font-semibold text-rose-900">失败磁力</p>
        <p className="mt-1 text-xs text-rose-700">可根据番号重新寻找其他磁力。</p>
      </div>
      <div className="mt-4 space-y-3">
        {detail.failed_magnets.map((item, index) => (
          <div key={index} className="rounded-2xl bg-white/80 p-3">
            <p className="text-base font-semibold text-slate-950">{sanitizeLogText(item.number)}</p>
            <p className="mt-1 break-all font-mono text-xs leading-5 text-slate-600">
              {magnetHint(item.magnet)}
            </p>
          </div>
        ))}
      </div>
    </section>
  )
}

function canRetryAdultBatch(detail: OpenListTaskCenterDetail) {
  return detail.retry_actions?.includes('ADULT_BATCH')
}

function batchLabel(link: string, index: number) {
  const hash = link.match(/[?&]xt=urn:btih:([a-z0-9]{32,40})(?:&|$)/i)?.[1]
  return `原链接 ${index + 1} · ${hash ? `${hash.slice(0, 6)}…${hash.slice(-4)}` : '已脱敏'}`
}

function parseAdultBatchLinks(value: string, originals: string[]) {
  const byLabel = new Map(originals.map((link, index) => [batchLabel(link, index), link]))
  return value.split(/\r?\n/).map(line => line.trim()).filter(Boolean).map(line => byLabel.get(line) ?? line)
}

export function TaskCenterDetailPage() {
  const { taskType, taskId } = useParams()
  const { user } = useAuth()
  const type = normalizeTaskType(taskType)
  const allowed = type !== 'adult' || user?.role === 'ADMIN'
  return <TaskDetail key={`${user?.id}:${type}:${taskId}`} normalizedTaskType={allowed ? type : null} taskId={taskId} />
}

function TaskDetail({ normalizedTaskType, taskId }: { normalizedTaskType: string | null; taskId?: string }) {
  const { refresh: refreshReminders } = useContext(ReminderContext)
  const navigate = useNavigate()
  const location = useLocation()
  // TaskDetail 按任务标识重新挂载，只在进入时定位，轮询不打断日志阅读。
  useLayoutEffect(() => {
    // 部分浏览器的 scrollTo 返回 Promise，不能作为 React 清理函数。
    window.scrollTo(0, 0)
  }, [])
  const [isPageVisible, setIsPageVisible] = useState(
    () => document.visibilityState === 'visible',
  )
  const [pageState, setPageState] = useState<PageState>({
    status: 'loading',
    detail: null,
    message: null,
  })
  const [retryMagnet, setRetryMagnet] = useState('')
  const [retryError, setRetryError] = useState<string | null>(null)
  const [retrySubmitAction, setRetrySubmitAction] =
    useState<RetrySubmitAction | null>(null)
  const [adultBatchLinks, setAdultBatchLinks] = useState('')
  const [adultBatchError, setAdultBatchError] = useState<string | null>(null)
  const [isAdultBatchSubmitting, setIsAdultBatchSubmitting] = useState(false)
  const initializedAdultBatchTaskRef = useRef<string | null>(null)
  const activeLoadControllerRef = useRef<AbortController | null>(null)
  const latestLoadRequestIdRef = useRef(0)
  const detailRef = useRef<OpenListTaskCenterDetail | null>(null)
  const logScrollContainerRef = useRef<HTMLDivElement | null>(null)
  const [decision, setDecision] = useState<TaskDecision | null>(null)
  const [ltxRequested, setLtxRequested] = useState(false)
  const [decisionNotice, setDecisionNotice] = useState('')
  const decisionController = useRef<AbortController | null>(null)
  const mounted = useRef(false)
  const loadingOlderLogsRef = useRef(false)
  const [isLoadingOlderLogs, setIsLoadingOlderLogs] = useState(false)

  useEffect(() => {
    detailRef.current = pageState.detail
  }, [pageState.detail])

  const loadDetail = useCallback(
    async (silent = false) => {
      if (decisionController.current) return
      if (!normalizedTaskType || !taskId) {
        setPageState({
          status: 'error',
          detail: null,
          message: '任务地址无效。',
        })
        return
      }

      activeLoadControllerRef.current?.abort()
      const controller = new AbortController()
      activeLoadControllerRef.current = controller
      latestLoadRequestIdRef.current += 1
      const requestId = latestLoadRequestIdRef.current

      setPageState((current) => ({
        status: silent && current.detail ? current.status : 'loading',
        detail: current.detail,
        message: null,
      }))

      try {
        const previousDetail = detailRef.current
        const shouldPreserveLogs =
          silent &&
          previousDetail !== null &&
          previousDetail.id === taskId &&
          previousDetail.task_type.toLowerCase() === normalizedTaskType
        const detail = await getOpenListTaskCenterDetail(
          normalizedTaskType,
          taskId,
          controller.signal,
          shouldPreserveLogs ? 0 : LOG_PAGE_SIZE,
        )
        if (latestLoadRequestIdRef.current !== requestId) {
          return
        }
        let historyError: string | null = null
        if (!shouldPreserveLogs && detail.logs_has_older) {
          try {
            const history = await collectTaskLogHistory(taskId,
              params => listOpenListTaskCenterLogs(normalizedTaskType, taskId, params, controller.signal),
              { logs: detail.logs, has_older: true, has_newer: detail.logs_has_newer },
            )
            detail.logs = history.logs
            detail.logs_has_older = false
          } catch {
            historyError = '早期日志未读全，请在执行日志中重试。'
          }
          if (controller.signal.aborted || latestLoadRequestIdRef.current !== requestId) return
        }
        const currentLogs = detailRef.current
        const nextDetail =
          shouldPreserveLogs && isSameTask(currentLogs, detail) && currentLogs
            ? {
                ...detail,
                execution: retainEvidence(currentLogs.execution, detail.execution),
                last_warning_or_error_log: detail.last_warning_or_error_log ?? currentLogs.last_warning_or_error_log,
                logs: currentLogs.logs,
                logs_has_older: currentLogs.logs_has_older,
                logs_has_newer: currentLogs.logs_has_newer,
              }
            : detail
        detailRef.current = nextDetail
        setPageState({
          status: 'success',
          detail: nextDetail,
          message: historyError,
        })

        const afterId =
          shouldPreserveLogs
            ? lastLogId(nextDetail.logs)
            : null
        const logParams = shouldPreserveLogs
          ? afterId !== null
            ? { afterId, limit: LOG_PAGE_SIZE }
            : { limit: LOG_PAGE_SIZE }
          : null
        if (logParams !== null) {
          const container = logScrollContainerRef.current
          const logPage = await listOpenListTaskCenterLogs(
            normalizedTaskType,
            taskId,
            logParams,
            controller.signal,
          )
          if (latestLoadRequestIdRef.current !== requestId) {
            return
          }
          setPageState((current) => {
            if (!current.detail || !isSameTask(current.detail, detail)) {
              return current
            }
            const mergedDetail = {
              ...current.detail,
              logs: mergeLogs(current.detail.logs, logPage.logs),
              logs_has_older:
                current.detail.logs.length > 0
                  ? current.detail.logs_has_older
                  : logPage.has_older,
              logs_has_newer: (lastLogId(current.detail.logs) ?? 0) > Math.max(afterId ?? 0, lastLogId(logPage.logs) ?? 0)
                ? current.detail.logs_has_newer : logPage.has_newer,
            }
            detailRef.current = mergedDetail
            return {
              status: 'success',
              detail: mergedDetail,
              message: null,
            }
          })
          if (container && container.scrollHeight - container.scrollTop - container.clientHeight < 25 && logPage.logs.length) {
            window.requestAnimationFrame(() => {
              const currentContainer = logScrollContainerRef.current
              if (currentContainer === container) {
                currentContainer.scrollTop = currentContainer.scrollHeight
              }
            })
          }
        }
      } catch (error) {
        if (
          isJavaRequestCanceledError(error) ||
          latestLoadRequestIdRef.current !== requestId
        ) {
          return
        }
        setPageState(current => ({
          status: silent && current.detail ? 'success' : 'error',
          detail: silent ? current.detail : null,
          message: silent ? '任务或日志读取失败，已保留上次快照，请重试。' : '任务详情读取失败。',
        }))
      } finally {
        if (latestLoadRequestIdRef.current === requestId) {
          activeLoadControllerRef.current = null
        }
      }
    },
    [normalizedTaskType, taskId],
  )

  useEffect(() => {
    mounted.current = true
    void loadDetail()

    return () => {
      mounted.current = false
      decisionController.current?.abort()
      latestLoadRequestIdRef.current += 1
      activeLoadControllerRef.current?.abort()
      activeLoadControllerRef.current = null
    }
  }, [loadDetail])

  useEffect(() => {
    const handleVisibilityChange = () => {
      const visible = document.visibilityState === 'visible'
      setIsPageVisible(visible)
      if (visible && pageState.detail?.is_active) {
        void loadDetail(true)
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange)
    }
  }, [loadDetail, pageState.detail?.is_active])

  useEffect(() => {
    if (
      decision || pageState.status !== 'success' || pageState.detail?.status === 'CANCELLED' ||
      !(pageState.detail?.is_active || pageState.detail?.logs_has_newer) ||
      !isPageVisible
    ) {
      return
    }

    const intervalId = window.setInterval(() => {
      if (!activeLoadControllerRef.current) void loadDetail(true)
    }, DETAIL_POLL_INTERVAL_MS)

    return () => window.clearInterval(intervalId)
  }, [decision, isPageVisible, loadDetail, pageState.status, pageState.detail?.status, pageState.detail?.is_active, pageState.detail?.logs_has_newer])

  async function decide(action: TaskDecision, revision: number) {
    const current = detailRef.current
    if (!current?.execution || decisionController.current || current.execution.revision !== revision || !current.execution.actions.includes(action)) return
    const controller = new AbortController()
    decisionController.current = controller
    activeLoadControllerRef.current?.abort()
    activeLoadControllerRef.current = null
    latestLoadRequestIdRef.current++
    setDecision(action)
    setDecisionNotice('')
    try {
      const next = await decideOpenListTask(current.task_type, current.id, action, revision, controller.signal)
      if (controller.signal.aborted) return
      if (action === 'CANCEL_DOWNLOAD') {
        if (next.status !== 'CANCELLED') throw new Error('未确认取消结果，请刷新任务后重试。')
        detailRef.current = next
        setPageState({ status: 'success', detail: next, message: null })
        setDecisionNotice('已取消下载，已有文件已保留。')
        return
      }
      refreshReminders()
      // Keep the contiguous cursor. The decision response can contain just the latest page.
      const previous = detailRef.current ?? current
      const detail = { ...next, logs: previous.logs, logs_has_older: previous.logs_has_older, logs_has_newer: true }
      detailRef.current = detail
      setPageState({ status: 'success', detail, message: null })
      setDecisionNotice(action === 'RECHECK' ? '核查已受理，请查看原断点和最新进度。' : '已提交，任务状态已更新。')
    } catch (error) {
      if (!controller.signal.aborted) setDecisionNotice(sanitizeLogText(error instanceof Error ? error.message : '操作结果待核实，请刷新任务。'))
    } finally {
      if (!controller.signal.aborted) {
        decisionController.current = null
        setDecision(null)
        if (detailRef.current?.status !== 'CANCELLED') void loadDetail(true)
      }
    }
  }

  const loadOlderLogs = useCallback(async () => {
    const currentDetail = detailRef.current
    if (
      !normalizedTaskType ||
      !taskId ||
      !currentDetail ||
      !currentDetail.logs_has_older ||
      loadingOlderLogsRef.current
    ) {
      return
    }
    const beforeId = firstLogId(currentDetail.logs)
    if (beforeId === null) {
      return
    }

    const container = logScrollContainerRef.current
    const previousScrollHeight = container?.scrollHeight ?? 0
    const previousScrollTop = container?.scrollTop ?? 0
    loadingOlderLogsRef.current = true
    setIsLoadingOlderLogs(true)
    try {
      const logPage = await listOpenListTaskCenterLogs(
        normalizedTaskType,
        taskId,
        { beforeId, limit: LOG_PAGE_SIZE },
      )
      setPageState((current) => {
        if (!current.detail || !isSameTask(current.detail, currentDetail)) {
          return current
        }
        const mergedDetail = {
          ...current.detail,
          logs: mergeLogs(logPage.logs, current.detail.logs),
          logs_has_older: current.detail.logs_has_older && logPage.has_older,
        }
        detailRef.current = mergedDetail
        return {
          status: 'success',
          detail: mergedDetail,
          message: null,
        }
      })
      window.requestAnimationFrame(() => {
        const currentContainer = logScrollContainerRef.current
        if (!currentContainer) {
          return
        }
        currentContainer.scrollTop =
          currentContainer.scrollHeight - previousScrollHeight + previousScrollTop
      })
    } catch (error) {
      if (!isJavaRequestCanceledError(error)) {
        setPageState((current) => ({
          ...current,
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '历史日志加载失败，请稍后重试。',
        }))
      }
    } finally {
      loadingOlderLogsRef.current = false
      setIsLoadingOlderLogs(false)
    }
  }, [normalizedTaskType, taskId])

  const handleHistoryLoaded = useCallback((logs: OpenListTaskCenterLog[], throughId: number | null) => {
    setPageState(current => {
      const detail = current.detail
      if (!detail || detail.id !== taskId || detail.task_type.toLowerCase() !== normalizedTaskType) return current
      const mergedDetail = {
        ...detail,
        logs: mergeLogs(logs, detail.logs),
        logs_has_older: false,
        logs_has_newer: (lastLogId(detail.logs) ?? 0) > (throughId ?? 0) ? detail.logs_has_newer : false,
      }
      detailRef.current = mergedDetail
      return { ...current, detail: mergedDetail }
    })
  }, [normalizedTaskType, taskId])

  const handleLogsScroll = useCallback(
    (event: UIEvent<HTMLDivElement>) => {
      if (event.currentTarget.scrollTop <= 24) {
        void loadOlderLogs()
      }
    },
    [loadOlderLogs],
  )

  useEffect(() => {
    const detail = pageState.detail
    if (!detail || !canRetryAdultBatch(detail)) {
      return
    }
    const taskKey = `${detail.task_type}:${detail.id}`
    if (initializedAdultBatchTaskRef.current === taskKey) {
      return
    }
    initializedAdultBatchTaskRef.current = taskKey
    setAdultBatchLinks(detail.batch_download_links?.map(batchLabel).join('\n') ?? '')
    setAdultBatchError(null)
  }, [pageState.detail])

  const handleReuseOriginalMagnet = async () => {
    const currentDetail = pageState.detail
    if (!currentDetail) {
      return
    }
    setRetryError(null)
    setRetrySubmitAction('reuse')
    try {
      const response = await reuseOriginalOpenListManualMagnet(
        currentDetail.task_type,
        currentDetail.id,
      )
      if (mounted.current) {
        refreshReminders()
        navigate(response.detail_path)
      }
    } catch (error) {
      setRetryError(
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : '创建重试任务失败，请稍后重试。',
      )
    } finally {
      setRetrySubmitAction(null)
    }
  }

  const handleReplaceMagnet = async () => {
    const currentDetail = pageState.detail
    if (!currentDetail) {
      return
    }
    const magnet = retryMagnet.trim()
    if (!magnet.toLowerCase().startsWith('magnet:?')) {
      setRetryError('magnet 链接需以 magnet:? 开头。')
      return
    }
    if (!/[?&]xt=urn:btih:[a-z0-9]+/i.test(magnet)) {
      setRetryError('magnet 链接缺少 btih hash。')
      return
    }

    setRetryError(null)
    setRetrySubmitAction('replace')
    try {
      const response = await submitManualMagnet(risk => replaceOpenListManualMagnet(
        currentDetail.task_type, currentDetail.id, magnet, risk.accept_unverified_risk,
      ))
      if (mounted.current && response) {
        refreshReminders()
        navigate(response.detail_path)
      }
    } catch (error) {
      setRetryError(
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : '创建重试任务失败，请稍后重试。',
      )
    } finally {
      setRetrySubmitAction(null)
    }
  }

  const handleAdultBatchRetry = async () => {
    const currentDetail = pageState.detail
    if (!currentDetail || !canRetryAdultBatch(currentDetail)) {
      return
    }
    const downloadLinks = parseAdultBatchLinks(adultBatchLinks, currentDetail.batch_download_links ?? [])
    if (downloadLinks.length === 0) {
      setAdultBatchError('请至少填写一条 magnet 或 ed2k 下载链接。')
      return
    }
    if (downloadLinks.length > 50) {
      setAdultBatchError('单批最多提交 50 条下载链接。')
      return
    }
    const invalidLink = downloadLinks.find((link) => {
      const normalized = link.toLowerCase()
      if (normalized.startsWith('ed2k://')) {
        return false
      }
      return !(
        normalized.startsWith('magnet:?') &&
        /[?&]xt=urn:btih:[a-z0-9]+/i.test(link)
      )
    })
    if (invalidLink) {
      setAdultBatchError(
        invalidLink.toLowerCase().startsWith('magnet:?')
          ? 'magnet 链接缺少 btih hash。'
          : '下载链接需以 magnet:? 或 ed2k:// 开头。',
      )
      return
    }

    setAdultBatchError(null)
    setIsAdultBatchSubmitting(true)
    try {
      const response = await retryOpenListAdultBatch(
        currentDetail.id,
        downloadLinks,
      )
      if (mounted.current) {
        refreshReminders()
        navigate(response.detail_path)
      }
    } catch (error) {
      setAdultBatchError(
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : '整批重新提交失败，请稍后重试。',
      )
    } finally {
      setIsAdultBatchSubmitting(false)
    }
  }

  if (pageState.status === 'loading') {
    return (
      <PageContainer
        title="媒体入库任务日志"
        description="正在读取媒体入库任务状态与实时日志。"
      >
        <div className="rounded-[28px] bg-white px-8 py-16 text-center shadow-[0_18px_40px_rgba(15,23,42,0.035)]">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-slate-400" />
          <p className="mt-4 text-sm font-medium text-slate-500">
            正在加载任务快照…
          </p>
        </div>
      </PageContainer>
    )
  }

  if (pageState.status === 'error' || !pageState.detail) {
    return (
      <PageContainer
        title="媒体入库任务日志"
        description="任务详情暂时无法读取。"
      >
        <div className="rounded-[28px] bg-white px-8 py-12 shadow-[0_18px_40px_rgba(15,23,42,0.035)]">
          <AlertTriangle className="h-8 w-8 text-rose-500" />
          <p className="mt-4 text-lg font-semibold text-slate-950">读取失败</p>
          <p className="mt-2 text-sm text-slate-500">
            {pageState.message ?? '入库任务日志加载失败，请稍后重试。'}
          </p>
          <Button asChild className="mt-6">
            {location.state?.paths?.includes(location.pathname)
              ? <button type="button" onClick={() => navigate(-1)}><ArrowLeft />{location.state.fromLtx ? '返回 LTX 原位替换' : '返回列表'}</button>
              : <Link to="/tasks"><ArrowLeft />返回任务中心</Link>}
          </Button>
        </div>
      </PageContainer>
    )
  }

  const detail = pageState.detail
  const isPolling = detail.status !== 'CANCELLED' && (detail.is_active || detail.logs_has_newer)
  const recovering = detail.execution?.actions.some(action => action === 'RECHECK' || action === 'RESUME' || action === 'REQUEUE')
  const showManualMagnetRetry = !recovering && detail.retry_actions?.includes('MAGNET')
  const showReleaseSelection = !recovering && detail.retry_actions?.includes('RELEASE')
  const showAdultBatchRetry = !recovering && canRetryAdultBatch(detail)
  const retrySubmitting = retrySubmitAction !== null

  return (
    <TaskExecutionView
      key={taskIdentity(detail)}
      detail={detail}
      busy={decision}
      decide={decide}
      notice={<>
        {decisionNotice && <p role="status" className="mt-3 text-sm text-slate-700">{decisionNotice}</p>}
        {pageState.message && <p role="alert" className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">{sanitizeLogText(pageState.message)} <button type="button" className="min-h-11 underline" disabled={!!decision} onClick={() => void loadDetail(true)}>刷新</button></p>}
      </>}
      logProps={{
        task: detail, taskType: detail.task_type, logs: detail.logs,
        lastWarning: detail.last_warning_or_error_log, hasOlder: detail.logs_has_older,
        hasNewer: detail.logs_has_newer, isPolling, isLoadingOlder: isLoadingOlderLogs,
        onLoadOlder: loadOlderLogs, onLoadNewer: () => void loadDetail(true),
        onHistoryLoaded: handleHistoryLoaded, scrollContainerRef: logScrollContainerRef, onLogsScroll: handleLogsScroll,
      }}
    >
      {detail.source_type === 'LTX' && <section className="space-y-2 rounded-xl border bg-slate-50 p-4 text-sm">
        <p>原轮次保留当时结果。请在 <Link to="/automation/ltx" className="underline">LTX 原位替换页</Link> 管理后续领取。</p>
        {detail.status === 'INTERRUPTED' && /^LTX_(PUBLISHED|DELIVERY_INTENT|DELIVERING|DELIVERED)$/.test(detail.stage) &&
          <button type="button" disabled={ltxRequested} className="min-h-11 font-semibold text-blue-700 disabled:opacity-50" onClick={async () => {
            if (decisionController.current || ltxRequested || !window.confirm('核实原版备份、目标版本和播放入口，确认后继续该项交付。不会重新下载或清理备份。')) return
            const controller = new AbortController()
            decisionController.current = controller
            setLtxRequested(true)
            try {
              await resumeLtxTask(detail.id, controller.signal)
              if (mounted.current) setDecisionNotice('单项续接已受理，请查看本任务的最新核验记录。')
            } catch {
              if (mounted.current) setDecisionNotice('续接结果未核实，请刷新原任务，不要重复提交。')
            } finally {
              decisionController.current = null
              if (mounted.current) void loadDetail(true)
            }
          }}>{ltxRequested ? '已请求续接' : '仅核实并续接当前交付'}</button>}
        {ltxRequested && <button type="button" className="ml-3 min-h-11 underline" onClick={() => void loadDetail(true)}>刷新原任务</button>}
      </section>}

      {showManualMagnetRetry ? (
        <section className="rounded-[28px] bg-white p-6 shadow-[0_18px_40px_rgba(15,23,42,0.035)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">
                处理此任务
              </p>
              <h3 className="mt-2 text-lg font-semibold text-slate-950">
                恢复此任务
              </h3>
            </div>
          </div>

          <div className="mt-5 rounded-2xl bg-slate-50 p-4">
            <p className="text-xs font-semibold text-slate-500">
              失败证据
            </p>
            <p className="mt-2 break-words text-sm leading-6 text-slate-700">
              {sanitizeLogText(detail.error_message ||
                detail.last_warning_or_error_log?.message ||
                '暂无错误信息。')}
            </p>
            {detail.last_warning_or_error_log?.detail ? (
              <p className="mt-2 break-words font-mono text-xs leading-5 text-slate-500">
                {structuredLogDetail(detail.last_warning_or_error_log.detail)}
              </p>
            ) : null}
          </div>

          {retryError ? (
            <div className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {sanitizeLogText(retryError)}
            </div>
          ) : null}

          {showReleaseSelection ? (
            <div className="mt-5 rounded-2xl border border-slate-200 p-4">
              <p className="text-sm font-semibold text-slate-950">
                重新选择发布资源
              </p>
              <p className="mt-1 text-sm leading-6 text-slate-500">
                重新搜索并选择发布来源；确认后会创建同一尝试链中的新任务。
              </p>
              <Link
                to={`/resources/publish?retry_task_type=${detail.task_type.toLowerCase()}&retry_task_id=${encodeURIComponent(detail.id)}`}
                className="mt-3 inline-flex items-center gap-2 rounded-xl bg-slate-950 px-4 py-2 text-sm font-semibold text-white"
              >
                <RotateCcw className="h-4 w-4" />
                重新选择发布资源
              </Link>
            </div>
          ) : null}

          <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start">
            <div>
              <label
                htmlFor="manual-magnet-retry"
                className="text-sm font-semibold text-slate-950"
              >
                {showReleaseSelection ? '手动提供 magnet' : '新 magnet'}
              </label>
              <textarea
                id="manual-magnet-retry"
                value={retryMagnet}
                onChange={(event) => setRetryMagnet(event.target.value)}
                rows={4}
                className="mt-2 min-h-[112px] w-full resize-y rounded-2xl border border-slate-200 bg-white px-4 py-3 font-mono text-sm text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-950"
                placeholder="magnet:?xt=urn:btih:..."
                disabled={retrySubmitting}
              />
            </div>
            <div className="flex flex-col gap-3 lg:pt-7">
              <Button
                type="button"
                variant="outline"
                className="justify-center rounded-xl"
                onClick={handleReuseOriginalMagnet}
                disabled={retrySubmitting}
              >
                {retrySubmitAction === 'reuse' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RotateCcw className="h-4 w-4" />
                )}
                沿用当前 magnet
              </Button>
              <Button
                type="button"
                className="justify-center rounded-xl"
                onClick={handleReplaceMagnet}
                disabled={retrySubmitting}
              >
                {retrySubmitAction === 'replace' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {showReleaseSelection
                  ? '手动 magnet 重试'
                  : '使用新 magnet'}
              </Button>
            </div>
          </div>
        </section>
      ) : null}

      {showAdultBatchRetry ? (
        <section className="rounded-[28px] bg-white p-6 shadow-[0_18px_40px_rgba(15,23,42,0.035)]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-400">
                处理此任务
              </p>
              <h3 className="mt-2 text-lg font-semibold text-slate-950">
                Adult 整批重新提交
              </h3>
            </div>
          </div>

          <div className="mt-5 rounded-2xl bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
            下方所有行将作为新批次提交。保留脱敏标识可沿用原链接，也可删除整行或替换为新链接。原任务和统计不变。
          </div>

          {detail.batch_download_links === null ? (
            <div className="mt-4 rounded-2xl bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">
              该历史任务没有保存完整原始链接，无法自动回填。请手动填写希望重新提交的完整批次；系统不会根据 hash 拼造链接。
            </div>
          ) : null}

          {adultBatchError ? (
            <div className="mt-4 rounded-2xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700">
              {sanitizeLogText(adultBatchError)}
            </div>
          ) : null}

          <label
            htmlFor="adult-batch-retry"
            className="mt-5 block text-sm font-semibold text-slate-950"
          >
            新批次下载链接（每行一条，最多 50 条）
          </label>
          <textarea
            id="adult-batch-retry"
            value={adultBatchLinks}
            onChange={(event) => setAdultBatchLinks(event.target.value)}
            rows={10}
            className="mt-2 min-h-[240px] w-full resize-y rounded-2xl border border-slate-200 bg-white px-4 py-3 font-mono text-sm text-slate-950 outline-none transition placeholder:text-slate-400 focus:border-slate-950"
            placeholder={'magnet:?xt=urn:btih:...\ned2k://|file|...'}
            disabled={isAdultBatchSubmitting}
          />
          <div className="mt-4 flex justify-end">
            <Button
              type="button"
              className="rounded-xl"
              onClick={handleAdultBatchRetry}
              disabled={isAdultBatchSubmitting}
            >
              {isAdultBatchSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              整批重新提交
            </Button>
          </div>
        </section>
      ) : null}

      <FailedAdultMagnetsCard detail={detail} />

    </TaskExecutionView>
  )
}
