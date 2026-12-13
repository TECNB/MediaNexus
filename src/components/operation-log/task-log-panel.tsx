import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject, type UIEvent } from 'react'
import { AlertTriangle, CheckCircle2, ChevronDown, Copy, Download, Loader2 } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { listOpenListTaskCenterLogs } from '@/lib/api/task-center'
import { copyTextToClipboard } from '@/lib/copy-to-clipboard'
import {
  collectTaskLogHistory, exportTaskLogs, formatLogTime,
  isTechnicalLog, isWarningLog, logStageLabel, sanitizeLogText, structuredLogDetail,
  type TaskLogSnapshot,
} from '@/lib/task-log'
import { cn } from '@/lib/utils'
import type { OpenListTaskCenterLog } from '@/types/task-center'

export type TaskLogPanelProps = {
  tabs?: ReactNode
  locate?: (log: OpenListTaskCenterLog) => ReactNode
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
        <span className="break-all font-mono">{logStageLabel(log.stage)}</span>
        <span className="text-slate-500">#{log.id}</span>
      </div>
      <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-6 [overflow-wrap:anywhere]">{sanitizeLogText(log.message)}</p>
      {log.detail ? <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs leading-6 [overflow-wrap:anywhere]">{structuredLogDetail(log.detail)}</pre> : null}
    </li>
  )
}

function EventRow({ log, link }: { log: OpenListTaskCenterLog; link?: ReactNode }) {
  const message = sanitizeLogText(log.message)
  const [label, ...description] = message.split(/ · |，(?=等待整理)/)
  const progress = description.join(' · ').match(/^下载进度 (\d+(?:\.\d+)?)%$/)
  const warning = isWarningLog(log)
  const time = formatLogTime(log.created_at)
  return (
    <li className="group flex items-start gap-1.5 text-xs leading-5 sm:gap-3 sm:text-sm">
      <time className="shrink-0 tabular-nums text-slate-600 max-sm:text-[11px]" title={time}>{time.match(/\d{2}:\d{2}:\d{2}/)?.[0] ?? time}</time>
      <div className="relative flex w-4 shrink-0 self-stretch justify-center pt-0.5 after:absolute after:bottom-0 after:top-5 after:border-l after:border-slate-200 group-last:after:hidden">
        {warning ? <AlertTriangle className="h-4 w-4 text-amber-700" /> : <CheckCircle2 className="h-4 w-4 text-emerald-700" />}
      </div>
      <div className="min-w-0 flex-1 pb-4 [overflow-wrap:anywhere]">
        <b className={warning ? 'text-amber-900' : 'text-slate-900'}>{label || logStageLabel(log.stage)}</b>
        {progress ? <>
          <span className="ml-2 rounded bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-700"><span className="sr-only">下载进度 </span>{progress[1]}%</span>
          <div className="mt-1.5 h-1 w-24 max-w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-blue-500" style={{ width: `${Number(progress[1])}%` }} /></div>
        </> : description.length > 0 && <p className="text-slate-600">{description.join(' · ')}</p>}
        {warning && log.detail && <p className="whitespace-pre-wrap text-xs text-amber-800">{structuredLogDetail(log.detail)}</p>}
      </div>
      {link}
    </li>
  )
}

export function TaskLogPanel({ task, taskType, tabs, locate, logs, lastWarning, hasOlder, hasNewer, isPolling, isLoadingOlder, onLoadOlder, onLoadNewer, onHistoryLoaded, scrollContainerRef, onLogsScroll }: TaskLogPanelProps) {
  const [debug, setDebug] = useState(false)
  const [busy, setBusy] = useState<'history' | 'copy' | 'download' | null>(null)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const requestRef = useRef<AbortController | null>(null)
  useEffect(() => () => requestRef.current?.abort(), [])
  const incomplete = hasOlder || hasNewer
  const visibleLogs = useMemo(() => {
    const entries = logs.filter(log => log.task_id === task.id && (debug || !isTechnicalLog(log)))
    if (!debug && lastWarning?.task_id === task.id && !entries.some(log => log.id === lastWarning.id)) entries.push(lastWarning)
    return entries.sort((a, b) => a.id - b.id)
  }, [debug, logs, task.id, lastWarning])
  const hasVisibleLogs = visibleLogs.length > 0
  // Only position a newly opened log view. Polling must not pull readers away from older entries.
  useLayoutEffect(() => {
    const container = scrollContainerRef.current
    if (container && hasVisibleLogs) container.scrollTop = container.scrollHeight
  }, [taskType, task.id, debug, hasVisibleLogs, scrollContainerRef])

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
    <section aria-label="执行日志" className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-2 border-b border-slate-200 px-2 sm:px-4">
        {tabs}
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-1 text-xs font-medium text-slate-600">
          <input type="checkbox" role="switch" aria-label="DEBUG 详情" checked={debug} onChange={event => setDebug(event.target.checked)} className="h-4 w-4 accent-slate-950" />
          DEBUG<span className="hidden sm:inline">详情</span>
        </label>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 text-xs text-slate-600 sm:px-4">
        <span>按发生时间排列 · {visibleLogs.length} 条{isPolling && ' · 更新中'}</span>
        <button type="button" className="inline-flex min-h-11 items-center gap-1 font-semibold text-blue-700" onClick={() => {
          const container = scrollContainerRef.current
          if (container) container.scrollTop = container.scrollHeight
          if (hasNewer) onLoadNewer()
        }}>查看最新 <ChevronDown className="h-3.5 w-3.5" /></button>
      </div>
      {incomplete && <div className="m-3 rounded-xl bg-amber-50 p-3 text-sm leading-6 text-amber-900">
        历史尚未读全，缺少记录的阶段耗时未知。
        <Button type="button" variant="outline" className="ml-1 min-h-11 rounded-xl" disabled={busy !== null} onClick={() => void readHistory('history')}>读取全部历史</Button>
      </div>}
      {debug && <p className="px-4 pt-3 text-xs leading-6 text-slate-500">已读取 {technicalCount} 条技术记录。仅展示本任务已采集的脱敏记录，旧日志无法补录。</p>}
      <div key={String(debug)} ref={scrollContainerRef} onScroll={onLogsScroll} tabIndex={0} aria-label={debug ? 'DEBUG 日志记录' : '按时间正序的执行日志'} className="max-h-[min(65vh,640px)] min-w-0 space-y-3 overflow-y-auto overscroll-contain px-2 py-4 focus-visible:outline-blue-600 sm:px-4">
        {hasOlder && <Button type="button" variant="outline" disabled={isLoadingOlder || busy !== null} onClick={onLoadOlder}>{isLoadingOlder ? '正在读取…' : '加载更早日志'}</Button>}
        {debug ? <ul className="space-y-3">{visibleLogs.map(log => <LogEntry key={log.id} log={log} />)}</ul>
          : <ol>{visibleLogs.map(log => <EventRow key={log.id} log={log} link={locate?.(log)} />)}</ol>}
        {!visibleLogs.length && <p className="p-4 text-sm text-slate-500">{incomplete ? '当前范围没有匹配记录。' : '暂无执行记录。'}</p>}
        {hasNewer && <Button type="button" variant="outline" onClick={onLoadNewer}>读取后续日志</Button>}
      </div>
      <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 px-3 py-1">
        <Button type="button" variant="ghost" className="min-h-11 px-1 text-xs text-slate-600" disabled={busy !== null} onClick={() => void readHistory('copy')}><Copy className="h-4 w-4" />复制脱敏日志</Button>
        <Button type="button" variant="ghost" className="min-h-11 px-1 text-xs text-slate-600" disabled={busy !== null} onClick={() => void readHistory('download')}><Download className="h-4 w-4" />下载脱敏日志</Button>
        {busy && <Loader2 aria-label="正在读取历史" className="h-4 w-4 animate-spin text-slate-500" />}
        {notice && <p role="status" className="text-sm text-slate-600">{notice}</p>}
        {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      </div>
    </section>
  )
}
