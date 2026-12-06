import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, FileText, Maximize2, Minimize2, PanelLeftClose, PanelLeftOpen, Search, X } from 'lucide-react'

import { OperationalLogPanel } from '@/components/operation-log/operational-log-panel'
import { Button } from '@/components/ui/button'
import { getStrmTaskLog, getStrmTasks } from '@/lib/api/strm'
import { createStrmPoller, groupStrmTasks, isStrmSnapshotStale, nextStrmTab, strmRunningLabel } from '@/lib/strm-task-state'
import { cn } from '@/lib/utils'
import type { StrmTaskLog, StrmTasks } from '@/types/strm'
import { StrmRunAction } from './strm-run-action'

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
  const taskButtonRef = useRef<HTMLButtonElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const drawerRef = useRef<HTMLDivElement>(null)
  const headerRef = useRef<HTMLDivElement>(null)
  const mainRef = useRef<HTMLDivElement>(null)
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
  const [visible, setVisible] = useState(document.visibilityState === 'visible')
  const [now, setNow] = useState(Date.now)
  const [query, setQuery] = useState('')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [fullscreen, setFullscreen] = useState(false)
  const [narrow, setNarrow] = useState(() => !window.matchMedia('(min-width: 1024px)').matches)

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
    const media = window.matchMedia('(min-width: 1024px)')
    const update = () => { setNarrow(!media.matches); setDrawerOpen(false) }
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])

  useEffect(() => {
    const backgrounds = [headerRef.current, mainRef.current]
    for (const element of backgrounds) {
      if (element) element.inert = drawerOpen && narrow
    }
    if (drawerOpen) searchRef.current?.focus()
    return () => {
      for (const element of backgrounds) {
        if (element) element.inert = false
      }
    }
  }, [drawerOpen, narrow])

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

  function closeDrawer() {
    setDrawerOpen(false)
    window.requestAnimationFrame(() => taskButtonRef.current?.focus())
  }

  function selectTask(taskId: string, close = false) {
    if (selectedRef.current !== taskId) {
      selectedRef.current = taskId
      setSelectedId(taskId)
      setLog(null)
      setLogError(null)
      setLogLoading(true)
      pollerRef.current?.setActive(document.visibilityState === 'visible')
    }
    if (close) closeDrawer()
  }

  const allTasks = tasks?.tasks ?? []
  const filteredTasks = allTasks.filter(task => `${task.label} ${task.group}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const groups = groupStrmTasks(filteredTasks)
  const items = groups.flatMap(group => group.tasks)
  const selectedTask = allTasks.find(task => task.id === selectedId)
  const staleTasks = !visible || !!tasksError || isStrmSnapshotStale(tasks?.fetchedAt, now)
  const currentLog = log?.taskId === selectedId ? log : null
  const staleLog = !!currentLog && (!visible || !!logError || isStrmSnapshotStale(currentLog.fetchedAt, now))
  const selectedIndex = items.findIndex(task => task.id === selectedId)
  const activeTabId = selectedTask ? `${id}-tab-${encodeURIComponent(selectedTask.id)}` : undefined
  const readingTime = currentLog ? new Date(currentLog.fetchedAt).toLocaleTimeString('zh-CN', { hour12: false }) : null

  return <dialog
    ref={dialogRef}
    aria-labelledby={`${id}-title`}
    onCancel={event => { event.preventDefault(); if (drawerOpen) closeDrawer(); else onClose() }}
    className={cn('m-auto flex max-h-none flex-col overflow-hidden border border-slate-200 bg-[#f4f6f9] p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/30 backdrop:backdrop-blur-sm',
      fullscreen || narrow ? 'h-dvh w-screen max-w-none rounded-none' : 'h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[1440px] rounded-[20px]')}
  >
    <div ref={headerRef} className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 py-2">
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 id={`${id}-title`} className="text-base font-semibold">STRM 任务与日志</h2>
        <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-xs text-slate-600">任务运行与监控</span>
        <span className="text-xs text-slate-500">{tasks ? `${allTasks.length} 个任务` : '正在连接'}</span>
      </div>
      <div className="flex items-center gap-1">
        {!narrow && <Button type="button" variant="ghost" className="h-11 px-3 text-slate-600" aria-label={sidebarCollapsed ? '展开任务侧栏' : '收起任务侧栏'} aria-expanded={!sidebarCollapsed} onClick={() => setSidebarCollapsed(value => !value)}>
          {sidebarCollapsed ? <PanelLeftOpen aria-hidden="true" className="h-4 w-4" /> : <PanelLeftClose aria-hidden="true" className="h-4 w-4" />}<span className="hidden xl:inline">{sidebarCollapsed ? '展开侧栏' : '收起侧栏'}</span>
        </Button>}
        {!narrow && <Button type="button" variant="ghost" className="h-11 px-3 text-slate-600" aria-label={fullscreen ? '退出全屏' : '全屏'} aria-pressed={fullscreen} onClick={() => setFullscreen(value => !value)}>
          {fullscreen ? <Minimize2 aria-hidden="true" className="h-4 w-4" /> : <Maximize2 aria-hidden="true" className="h-4 w-4" />}
        </Button>}
        <Button type="button" variant="ghost" className="h-11 w-11 p-0" aria-label="关闭任务与日志" onClick={onClose}><X aria-hidden="true" className="h-5 w-5" /></Button>
      </div>
    </div>

    <div className="relative flex min-h-0 flex-1 overflow-hidden">
      {narrow && drawerOpen && <div aria-hidden="true" className="absolute inset-0 z-20 bg-slate-950/25" onClick={closeDrawer} />}
      {((!narrow && !sidebarCollapsed) || (narrow && drawerOpen)) && <div
        ref={drawerRef}
        role={narrow ? 'dialog' : undefined}
        aria-modal={narrow ? true : undefined}
        aria-label={narrow ? '选择 STRM 任务' : undefined}
        className={cn('flex min-h-0 w-[280px] shrink-0 flex-col border-r border-slate-200 bg-slate-50', narrow && 'absolute inset-y-0 left-0 z-30 max-w-[calc(100%_-_2rem)] shadow-xl')}
        onKeyDown={event => {
          if (event.key !== 'Tab' || !narrow) return
          const controls = drawerRef.current?.querySelectorAll<HTMLElement>('button:not([disabled]), input, [tabindex="0"]')
          if (!controls?.length) return
          const first = controls[0], last = controls[controls.length - 1]
          if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
        }}
      >
        <div className="shrink-0 space-y-2 border-b border-slate-200 p-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold tracking-wide text-slate-600">任务列表</p>
            {narrow && <button type="button" className="flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-200" aria-label="关闭任务选择" onClick={closeDrawer}><X aria-hidden="true" className="h-4 w-4" /></button>}
          </div>
          <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 focus-within:ring-2 focus-within:ring-sky-600">
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
            <input ref={searchRef} type="search" aria-label="筛选任务名称或分组" placeholder="筛选名称或分组" value={query} onChange={event => setQuery(event.target.value)} className="h-11 min-w-0 w-full bg-transparent text-sm outline-none" />
          </label>
        </div>
        <div className="task-log-scrollbar min-h-0 flex-1 overflow-y-auto p-3">
          {tasksLoading && !tasks && <p role="status" className="p-2 text-sm text-slate-500">正在加载任务…</p>}
          {tasks && !allTasks.length && <p role="status" className="p-2 text-sm text-slate-500">暂无 STRM 任务。</p>}
          {allTasks.length > 0 && !items.length && <p role="status" className="p-2 text-sm text-slate-500">没有匹配的任务。</p>}
          <div role="tablist" aria-label="按账号分组的 STRM 任务" aria-orientation="vertical" className="space-y-4" onKeyDown={event => {
            const index = nextStrmTab(items.findIndex(task => tabRefs.current.get(task.id) === event.target), event.key, items.length)
            if (index === null) return
            event.preventDefault()
            const next = items[index]
            selectTask(next.id)
            tabRefs.current.get(next.id)?.focus()
          }}>
            {groups.map(group => <div key={group.label} role="presentation">
              <p className="mb-1 px-2 text-xs font-medium text-slate-500">{group.label}</p>
              <div role="presentation" className="space-y-1">
                {group.tasks.map((task, index) => {
                  const status = strmRunningLabel(task.running, staleTasks)
                  return <button key={task.id} ref={element => { if (element) tabRefs.current.set(task.id, element); else tabRefs.current.delete(task.id) }} type="button" role="tab"
                    id={`${id}-tab-${encodeURIComponent(task.id)}`} aria-controls={`${id}-panel`} aria-selected={task.id === selectedId}
                    tabIndex={task.id === selectedId || (selectedIndex < 0 && items[0]?.id === task.id) ? 0 : -1}
                    onClick={() => selectTask(task.id, narrow)}
                    className={cn('relative flex min-h-11 w-full flex-col items-start gap-1 rounded-xl border px-3 py-3 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-sky-600', task.id === selectedId ? 'border-slate-200 bg-white shadow-sm before:absolute before:inset-y-3 before:left-0 before:w-[3px] before:rounded-full before:bg-sky-500' : 'border-transparent hover:bg-white/70')}
                  >
                    <span className="w-full whitespace-normal break-words font-medium text-slate-800 [overflow-wrap:anywhere]">{task.label}</span>
                    <span className="flex items-center gap-1.5 text-xs text-slate-600"><span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', status === '运行中' ? 'bg-emerald-500' : status === '空闲' ? 'bg-slate-400' : 'bg-amber-500')} />{status}</span>
                    <span className="sr-only">{index + 1}</span>
                  </button>
                })}
              </div>
            </div>)}
          </div>
        </div>
      </div>}

      <div ref={mainRef} className="flex min-h-0 min-w-0 flex-1 flex-col">
        {narrow && <button ref={taskButtonRef} type="button" aria-haspopup="dialog" aria-expanded={drawerOpen} onClick={() => setDrawerOpen(true)} className="flex min-h-11 shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600">
          <span className="min-w-0 break-words">{selectedTask?.label ?? '选择任务'}<span className="ml-2 text-xs text-slate-500">{selectedTask && strmRunningLabel(selectedTask.running, staleTasks)}</span></span><ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-slate-500" />
        </button>}
        <div className="shrink-0 text-xs" aria-live="polite">
          {tasksError && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-amber-800">任务更新失败：{tasksError}；状态未知，等待重试。</p>}
          {tasks && staleTasks && !tasksError && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-amber-800">{visible ? '任务状态已过期，等待最新数据。' : '页面已隐藏，暂停更新；任务状态未知。'}</p>}
          {staleLog && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-amber-800">日志非最新快照，以下保留上次读取的内容。</p>}
          {currentLog?.truncated && <p className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-amber-800">仅保留最近日志，较早内容已截断；查找、复制和下载仅包含当前快照。</p>}
        </div>
        <section id={`${id}-panel`} role="tabpanel" aria-labelledby={activeTabId && items.some(task => task.id === selectedId) && !sidebarCollapsed && !narrow ? activeTabId : undefined} aria-label={selectedTask ? `${selectedTask.label} 日志` : '任务日志'} className="flex min-h-0 min-w-0 flex-1 flex-col gap-3 p-3 sm:p-4" tabIndex={0}>
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <h3 className="min-w-0 break-words text-sm font-semibold text-slate-800">{selectedTask?.label ?? '选择任务查看日志'}</h3>
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
              {selectedTask && <span>{strmRunningLabel(selectedTask.running, staleTasks)}</span>}
              {readingTime && <span>读取于 {readingTime}（本地时间）</span>}
            </div>
          </div>
          {selectedTask && <StrmRunAction task={selectedTask} stale={staleTasks || !currentLog || staleLog} logText={currentLog?.text ?? ''} onSubmitted={() => pollerRef.current?.setActive(document.visibilityState === 'visible')} />}
          <OperationalLogPanel rawText={currentLog?.text ?? ''} status={logError ? 'error' : logLoading && !currentLog ? 'loading' : currentLog?.text ? 'success' : 'empty'}
            error={logError} hasSelection={!!selectedTask} title="任务日志" monitorLabel="实时日志" showCurrentAction={false} fillHeight expandable={false}
            className="min-h-0 flex-1" scrollKey={selectedId} loadingMessage="正在读取所选任务日志…" emptyLogsMessage="该任务暂无日志。" emptySelectionMessage={tasksLoading && !tasks ? '正在加载任务…' : '选择任务后查看日志。'} />
        </section>
      </div>
    </div>
  </dialog>
}
