import { useEffect, useMemo, useRef, useState, type RefObject, type UIEvent } from 'react'
import { AlertTriangle, CheckCircle2, Circle, Copy, Download, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { listOpenListTaskCenterLogs } from '@/lib/api/task-center'
import { copyTextToClipboard } from '@/lib/copy-to-clipboard'
import {
  aggregateTaskLogs, collectTaskLogHistory, exportTaskLogs, formatLogTime,
  isTechnicalLog, isWarningLog, sanitizeLogText, structuredLogDetail,
  type TaskLogSnapshot,
} from '@/lib/task-log'
import { cn } from '@/lib/utils'
import type { OpenListTaskCenterLog } from '@/types/task-center'

type TaskLogPanelProps = {
  task: TaskLogSnapshot
  taskType: string
  logs: OpenListTaskCenterLog[]
  lastWarning: OpenListTaskCenterLog | null
  hasOlder: boolean
  hasNewer: boolean
  isPolling: boolean
  isLoadingOlder: boolean
  onLoadOlder: () => void
  onLoadNewer: () => void
  onHistoryLoaded: (logs: OpenListTaskCenterLog[], throughId: number | null) => void
  scrollContainerRef: RefObject<HTMLDivElement>
  onLogsScroll: (event: UIEvent<HTMLDivElement>) => void
}

function LogEntry({ log }: { log: OpenListTaskCenterLog }) {
  const warning = isWarningLog(log)
  return (
    <li className={cn('min-w-0 rounded-xl border p-3', warning ? 'border-amber-200 bg-amber-50 text-amber-950' : 'border-slate-200 bg-slate-50 text-slate-700')}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span className="font-semibold">{sanitizeLogText(log.level)}</span>
        <time>{formatLogTime(log.created_at)}</time>
        <span className="break-all font-mono">{sanitizeLogText(log.stage)}</span>
        <span className="text-slate-500">#{log.id}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">{sanitizeLogText(log.message)}</p>
      {log.detail ? <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs leading-6 [overflow-wrap:anywhere]">{structuredLogDetail(log.detail)}</pre> : null}
    </li>
  )
}

// The parent keys this panel by task identity, resetting DEBUG and filters on navigation.
export function TaskLogPanel({ task, taskType, logs, lastWarning, hasOlder, hasNewer, isPolling, isLoadingOlder, onLoadOlder, onLoadNewer, onHistoryLoaded, scrollContainerRef, onLogsScroll }: TaskLogPanelProps) {
  const [debug, setDebug] = useState(false)
  const [warningsOnly, setWarningsOnly] = useState(false)
  const [busy, setBusy] = useState<'history' | 'copy' | 'download' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  const incomplete = hasOlder || hasNewer
  const summary = useMemo(() => aggregateTaskLogs(task, logs, !incomplete), [task, logs, incomplete])
  const issues = useMemo(() => {
    if (!lastWarning || lastWarning.task_id !== task.id || summary.issues.some(log => log.id === lastWarning.id)) return summary.issues
    return [...summary.issues, lastWarning].sort((a, b) => a.id - b.id)
  }, [lastWarning, summary.issues, task.id])
  const visibleLogs = warningsOnly ? issues : logs
  const technicalCount = logs.filter(isTechnicalLog).length

  async function readHistory(action: 'history' | 'copy' | 'download') {
    if (requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    setBusy(action)
    setError('')
    setNotice('正在读取此任务的全部可访问历史…')
    try {
      const history = await collectTaskLogHistory(task.id, params => listOpenListTaskCenterLogs(taskType, task.id, params, controller.signal))
      if (controller.signal.aborted) return
      onHistoryLoaded(history.logs, history.throughId)
      if (action !== 'history') {
        const text = exportTaskLogs(task.id, history.logs, new Date().toISOString())
        if (action === 'copy') await copyTextToClipboard(text)
        else {
          const url = URL.createObjectURL(new Blob([text], { type: 'application/json;charset=utf-8' }))
          const link = document.createElement('a')
          link.href = url
          link.download = `task-${task.id.replace(/[^a-zA-Z0-9_-]/g, '_')}-logs.json`
          document.body.appendChild(link)
          link.click()
          link.remove()
          window.setTimeout(() => URL.revokeObjectURL(url), 1000)
        }
      }
      if (!controller.signal.aborted) setNotice(`${action === 'copy' ? '已复制脱敏日志' : action === 'download' ? '已下载脱敏日志' : '已读取全部历史'}：${history.logs.length} 条，截至记录 #${history.throughId ?? '无'}。包含 DEBUG，不受当前筛选影响；后续新增记录需重新读取。`)
    } catch {
      if (!controller.signal.aborted) {
        setNotice('')
        setError(action === 'copy' ? '读取或复制失败，未复制不完整历史。请重试或下载脱敏日志。' : '历史读取或下载失败，未生成不完整导出，请重试。')
      }
    } finally {
      if (!controller.signal.aborted) { setBusy(null); requestRef.current = null }
    }
  }

  return (
    <section aria-label="任务日志" className="min-w-0 rounded-[28px] bg-white p-4 shadow-[0_18px_40px_rgba(15,23,42,0.035)] sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h3 className="text-lg font-semibold text-slate-950">任务日志</h3>
          <span className="text-xs text-slate-500">{isPolling ? '轮询中' : '已停止'}</span>
        </div>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm font-medium text-slate-700">
          <input type="checkbox" role="switch" aria-label="DEBUG 详情" checked={debug} onChange={event => setDebug(event.target.checked)} className="h-5 w-5 accent-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-slate-950" />
          DEBUG 详情
        </label>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={warningsOnly} onChange={event => setWarningsOnly(event.target.checked)} className="h-4 w-4 accent-slate-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4" />
          只看警告/错误
        </label>
        <Button type="button" variant="outline" className="min-h-11 rounded-xl" disabled={busy !== null} onClick={() => void readHistory('copy')}><Copy className="h-4 w-4" />复制脱敏日志</Button>
        <Button type="button" variant="outline" className="min-h-11 rounded-xl" disabled={busy !== null} onClick={() => void readHistory('download')}><Download className="h-4 w-4" />下载脱敏日志</Button>
        {busy ? <Loader2 aria-label="正在读取历史" className="h-4 w-4 animate-spin text-slate-500" /> : null}
      </div>
      {incomplete ? (
        <div className="mt-4 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-900">
          当前历史尚未读全，阶段信息仅来自已读取记录，暂不计算阶段耗时。最新页可能仅含 DEBUG，早期阶段和警告可能位于更早历史。
          <Button type="button" variant="outline" className="mt-2 min-h-11 rounded-xl" disabled={busy !== null} onClick={() => void readHistory('history')}>读取全部历史并汇总</Button>
        </div>
      ) : null}
      {notice ? <p role="status" className="mt-3 break-words text-sm leading-6 text-slate-600">{notice}</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm leading-6 text-rose-700">{error}</p> : null}
      {task.error_message || task.status === 'PARTIAL_SUCCESS' || task.status === 'FAILED' || task.status === 'INTERRUPTED' ? (
        <div className="mt-4 flex gap-2 rounded-xl bg-rose-50 p-3 text-sm leading-6 text-rose-800"><AlertTriangle className="mt-1 h-4 w-4 shrink-0" /><p className="min-w-0 break-words">需要处理：{sanitizeLogText(task.error_message || (task.status === 'PARTIAL_SUCCESS' ? '任务部分完成，请检查警告和失败记录。' : '任务失败或中断，请检查失败记录。'))}</p></div>
      ) : null}
      {!debug && issues.length > 0 ? <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">此任务有 {issues.length} 条已读取的警告 / 错误，请查看下方异常记录。</p> : null}
      {debug ? <p className="mt-4 text-xs leading-6 text-slate-500">仅查看此任务已采集的原始技术记录（已脱敏），不会启用全站 DEBUG 或补录旧日志。旧记录没有毫秒时保留原时间精度。已读取技术记录 {technicalCount} 条；未采集的技术日志无法补录。</p> : null}
      <div ref={scrollContainerRef} onScroll={onLogsScroll} tabIndex={0} aria-label={debug ? 'DEBUG 日志记录' : '任务阶段与异常记录'} className="mt-4 max-h-[640px] min-w-0 space-y-4 overflow-y-auto overscroll-contain rounded-xl focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500">
        {hasOlder ? <div className="flex justify-center"><Button type="button" variant="outline" className="min-h-11 rounded-xl" disabled={isLoadingOlder || busy !== null} onClick={onLoadOlder}>{isLoadingOlder ? '正在读取…' : '加载更早日志'}</Button></div> : null}
        {!debug && !warningsOnly ? (
          <ol className="space-y-3" aria-label="五阶段进度">
            {summary.stages.map(stage => (
              <li key={stage.key} className={cn('flex min-w-0 gap-3 rounded-xl border p-4', summary.currentStage === stage.key ? 'border-slate-400 bg-slate-50' : 'border-slate-100')}>
                {stage.completed ? <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-slate-700" /> : summary.currentStage === stage.key && ['FAILED', 'INTERRUPTED', 'PARTIAL_SUCCESS'].includes(task.status) ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold text-slate-950">{stage.label}{summary.currentStage === stage.key && task.status !== 'SUCCEEDED' ? ' · 当前阶段' : ''}</h4><span className="text-xs text-slate-500">{stage.durationMs === null ? '耗时未确认' : `阶段用时 ${(stage.durationMs / 1000).toLocaleString('zh-CN', { maximumFractionDigits: 3 })} 秒`}</span></div>
                  {stage.durationMs !== null ? <p className="mt-1 text-xs text-slate-500">按阶段记录计算</p> : null}
                  <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 text-slate-600 [overflow-wrap:anywhere]">{stage.message}</p>
                  {stage.detail ? <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-6 text-slate-500 [overflow-wrap:anywhere]">{stage.detail}</p> : null}
                  {stage.timestamp ? <time className="mt-1 block break-all text-xs text-slate-400">{formatLogTime(stage.timestamp)}</time> : null}
                </div>
              </li>
            ))}
          </ol>
        ) : null}
        {debug ? <ul className="space-y-3">{visibleLogs.map(log => <LogEntry key={log.id} log={log} />)}</ul> : null}
        {!debug && issues.length > 0 ? <div><h4 className="mb-3 text-sm font-semibold text-amber-800">警告 / 错误 · {issues.length} 条已读取</h4><ul className="space-y-3">{issues.map(log => <LogEntry key={log.id} log={log} />)}</ul></div> : null}
        {(debug && visibleLogs.length === 0) || (!debug && warningsOnly && issues.length === 0) ? <p className="p-4 text-sm text-slate-500">{incomplete ? '已读取范围没有匹配记录，可继续加载历史。' : '没有匹配记录。'}</p> : null}
        {hasNewer ? <Button type="button" variant="outline" className="min-h-11 rounded-xl" onClick={onLoadNewer}>读取后续日志</Button> : null}
      </div>
    </section>
  )
}
