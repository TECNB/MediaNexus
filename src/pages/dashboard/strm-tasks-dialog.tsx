import { useEffect, useId, useRef, useState } from 'react'
import { FileText, X } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { getStrmTaskLog, getStrmTasks } from '@/lib/api/strm'
import {
  createStrmPoller,
  groupStrmTasks,
  isStrmSnapshotStale,
  nextStrmTab,
  strmRunningLabel,
} from '@/lib/strm-task-state'
import { cn } from '@/lib/utils'
import type { StrmTaskLog, StrmTasks } from '@/types/strm'

export function StrmTasksEntry() {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  return <>
    <Button ref={buttonRef} type="button" variant="outline" className="min-h-11" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
      <FileText aria-hidden="true" className="h-4 w-4" />任务与日志
    </Button>
    {open && <StrmTasksDialog onClose={() => { setOpen(false); buttonRef.current?.focus() }} />}
  </>
}

function StrmTasksDialog({ onClose }: { onClose: () => void }) {
  const id = useId()
  const dialogRef = useRef<HTMLDialogElement>(null)
  const logRef = useRef<HTMLPreElement>(null)
  const tabRefs = useRef(new Map<string, HTMLButtonElement>())
  const selectedRef = useRef<string | null>(null)
  const pollerRef = useRef<ReturnType<typeof createStrmPoller> | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [tasks, setTasks] = useState<StrmTasks | null>(null)
  const [log, setLog] = useState<StrmTaskLog | null>(null)
  const [tasksError, setTasksError] = useState<string | null>(null)
  const [logError, setLogError] = useState<string | null>(null)
  const [tasksLoading, setTasksLoading] = useState(true)
  const [logLoading, setLogLoading] = useState(false)
  const [follow, setFollow] = useState(true)
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const [now, setNow] = useState(Date.now)

  // Native showModal follows the existing SettingsDialog pattern: browser focus
  // containment, Escape handling and restoring the previously focused trigger.
  useEffect(() => {
    const previous = document.activeElement
    const dialog = dialogRef.current
    const previousOverflow = document.body.style.overflow
    dialog?.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog?.close()
      document.body.style.overflow = previousOverflow
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus()
    }
  }, [])

  useEffect(() => {
    const poller = createStrmPoller(async signal => {
      setNow(Date.now())
      setTasksLoading(true)
      try {
        const snapshot = await getStrmTasks(signal)
        if (signal.aborted) return
        setNow(Date.now())
        setTasks(snapshot)
        setTasksError(null)
        if (!snapshot.tasks.some(task => task.id === selectedRef.current)) {
          const next = snapshot.tasks[0]?.id ?? null
          selectedRef.current = next
          setSelectedId(next)
          setLog(null)
          setLogError(null)
        }
      } catch (error) {
        if (signal.aborted) return
        setTasksError(error instanceof Error ? error.message : 'STRM 任务更新失败')
      } finally {
        if (!signal.aborted) setTasksLoading(false)
      }
      if (signal.aborted) return
      const taskId = selectedRef.current
      if (!taskId) { setLogLoading(false); return }
      setLogLoading(true)
      try {
        const nextLog = await getStrmTaskLog(taskId, signal)
        if (signal.aborted || selectedRef.current !== taskId) return
        setNow(Date.now())
        setLog(nextLog)
        setLogError(null)
      } catch (error) {
        if (signal.aborted || selectedRef.current !== taskId) return
        setLogError(error instanceof Error ? error.message : 'STRM 日志更新失败')
      } finally {
        if (!signal.aborted && selectedRef.current === taskId) setLogLoading(false)
      }
    })
    pollerRef.current = poller
    const onVisibilityChange = () => {
      const isVisible = document.visibilityState === 'visible'
      setVisible(isVisible)
      setNow(Date.now())
      poller.setActive(isVisible)
    }
    onVisibilityChange()
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange)
      poller.dispose()
      pollerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!visible) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [visible])

  useEffect(() => {
    if (follow && log?.taskId === selectedId && logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight
    }
  }, [follow, log, selectedId])

  function selectTask(taskId: string) {
    if (selectedRef.current === taskId) return
    selectedRef.current = taskId
    setSelectedId(taskId)
    setLog(null)
    setLogError(null)
    setLogLoading(true)
    pollerRef.current?.setActive(document.visibilityState === 'visible')
  }

  const groups = groupStrmTasks(tasks?.tasks ?? [])
  const items = groups.flatMap(group => group.tasks)
  const selectedTask = items.find(task => task.id === selectedId)
  const staleTasks = !visible || !!tasksError || isStrmSnapshotStale(tasks?.fetchedAt, now)
  const currentLog = log?.taskId === selectedId ? log : null
  const staleLog = !!currentLog && (!visible || isStrmSnapshotStale(currentLog.fetchedAt, now))
  const selectedIndex = items.findIndex(task => task.id === selectedId)

  return <dialog
    ref={dialogRef}
    aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); onClose() }}
    className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-5xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-4 text-slate-900 shadow-xl backdrop:bg-slate-950/40 sm:p-6"
  >
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <h2 id={`${id}-title`} className="text-lg font-semibold">STRM 任务与日志</h2>
        <p className="mt-1 text-sm text-slate-500">按账号查看任务状态与最新日志</p>
      </div>
      <Button type="button" variant="ghost" className="h-11 w-11 shrink-0 p-0" aria-label="关闭任务与日志" onClick={onClose}>
        <X aria-hidden="true" className="h-5 w-5" />
      </Button>
    </div>

    <div className="mt-4 space-y-2 text-sm" aria-live="polite">
      {tasksLoading && !tasks && <p role="status">正在加载 STRM 任务…</p>}
      {tasksError && <p role="alert" className="break-words text-rose-700">任务更新失败：{tasksError}；任务状态未知，正在等待重试。</p>}
      {tasks && staleTasks && !tasksError && <p role="status" className="text-amber-700">任务状态未知：{visible ? '数据已过期，更新失败或尚未取得最新状态。' : '页面已隐藏，已暂停更新。'}</p>}
      {tasks && !items.length && <p role="status" className="text-slate-500">暂无 STRM 任务。</p>}
    </div>

    {!!items.length && <div
      role="tablist"
      aria-label="按账号分组的 STRM 任务"
      className="mt-4 space-y-3"
      onKeyDown={event => {
        const index = nextStrmTab(selectedIndex, event.key, items.length)
        if (index === null) return
        event.preventDefault()
        const next = items[index]
        selectTask(next.id)
        tabRefs.current.get(next.id)?.focus()
      }}
    >
      {groups.map(group => <div key={group.label} role="presentation">
        <div className="mb-1 text-xs font-semibold text-slate-500">{group.label}</div>
        <div role="presentation" className="flex min-w-0 flex-wrap gap-2">
          {group.tasks.map(task => {
            const index = items.findIndex(item => item.id === task.id)
            const status = strmRunningLabel(task.running, staleTasks)
            return <button
              key={task.id}
              ref={element => { if (element) tabRefs.current.set(task.id, element); else tabRefs.current.delete(task.id) }}
              type="button"
              role="tab"
              id={`${id}-tab-${index}`}
              aria-controls={`${id}-panel`}
              aria-selected={task.id === selectedId}
              tabIndex={task.id === selectedId ? 0 : -1}
              onClick={() => selectTask(task.id)}
              className={cn('inline-flex min-h-11 min-w-11 max-w-full flex-wrap items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500', task.id === selectedId ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50')}
            >
              <span className="min-w-0 break-words">{task.label}</span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs">
                <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', status === '运行中' ? 'bg-emerald-400' : status === '空闲' ? 'bg-slate-400' : 'bg-amber-400')} />{status}
              </span>
            </button>
          })}
        </div>
      </div>)}
    </div>}

    {selectedTask && <section id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-tab-${selectedIndex}`} className="mt-5 min-w-0" tabIndex={0}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="min-w-0 break-words text-sm font-semibold">{selectedTask.label} · 日志</h3>
        <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input type="checkbox" checked={follow} onChange={event => setFollow(event.target.checked)} className="h-4 w-4 accent-slate-900" />自动跟随最新
        </label>
      </div>
      {logLoading && !currentLog && <p role="status" className="py-3 text-sm text-slate-500">正在加载当前任务日志…</p>}
      {logError && <p role="alert" className="break-words py-2 text-sm text-rose-700">日志更新失败：{logError}{currentLog ? '（显示上次读取的内容）' : ''}</p>}
      {staleLog && <p role="status" className="py-2 text-sm text-amber-700">日志已过期，更新失败或等待恢复更新；以下是上次读取的内容。</p>}
      {currentLog && <>
        <p className="mb-2 break-words text-xs text-slate-500">读取时间：{currentLog.fetchedAt}{currentLog.truncated ? ' · 仅显示最近日志，较早内容已截断' : ''}</p>
        {currentLog.text ? <pre ref={logRef} tabIndex={0} aria-label={`${selectedTask.label} 日志内容`} className="max-h-[40dvh] min-h-40 w-full overflow-auto whitespace-pre-wrap break-words rounded-xl border border-slate-200 bg-slate-50 p-3 font-mono text-xs leading-6 text-slate-800 [overflow-wrap:anywhere]">{currentLog.text}</pre>
          : <p role="status" className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">该任务暂无日志。</p>}
      </>}
    </section>}
  </dialog>
}
