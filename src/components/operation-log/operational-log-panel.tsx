import {
  useCallback, useEffect, useMemo, useRef, useState,
  type MutableRefObject, type ReactNode, type UIEvent,
} from 'react'
import { ArrowDown, Check, Copy, Download, Loader2, Maximize2, Search, TerminalSquare, WrapText, X } from 'lucide-react'

import { copyTextToClipboard } from '@/lib/copy-to-clipboard'
import { cn } from '@/lib/utils'
import { findLogMatches, initialLogFollowState, logFollowReducer, rawLogTokens, type LogFollowEvent } from './operational-log-reader'

export type OperationalLogEntry = {
  id: number | string
  level: string
  stage: string
  message: string
  detail: string | null
  created_at: string | null
}

export type OperationalLogStatus = 'idle' | 'loading' | 'success' | 'empty' | 'error'
type OperationalLogActionTone = 'idle' | 'active' | 'success' | 'warning' | 'error'

type OperationalLogPanelProps<TLog extends OperationalLogEntry> = {
  logs?: TLog[]
  /** When supplied (including an empty string), takes precedence over structured logs. */
  rawText?: string
  status: OperationalLogStatus
  error?: string | null
  hasSelection?: boolean
  title?: string
  monitorLabel?: string
  emptySelectionMessage?: string
  emptyLogsMessage?: string
  loadingMessage?: string
  errorFallbackMessage?: string
  stageLabels?: Record<string, string>
  terminalStages?: ReadonlySet<string>
  scrollKey?: number | string | null
  className?: string
  contentClassName?: string
  expandedContentClassName?: string
  beforeLogs?: ReactNode
  scrollContainerRef?: MutableRefObject<HTMLDivElement | null>
  onLogsScroll?: (event: UIEvent<HTMLDivElement>) => void
  showCurrentAction?: boolean
  fillHeight?: boolean
  expandable?: boolean
}

const defaultTerminalStages = new Set(['succeeded', 'failed', 'interrupted'])
const defaultStageLabels: Record<string, string> = {
  created: '已创建', submitted: '已提交', downloading: '下载中', organizing: '整理中',
  succeeded: '已完成', failed: '失败', interrupted: '已中断',
}
const actionToneClassName: Record<OperationalLogActionTone, string> = {
  idle: 'text-slate-500', active: 'text-sky-700', success: 'text-emerald-700',
  warning: 'text-amber-700', error: 'text-rose-700',
}
const actionDotClassName: Record<OperationalLogActionTone, string> = {
  idle: 'bg-slate-400', active: 'bg-sky-500', success: 'bg-emerald-500',
  warning: 'bg-amber-500', error: 'bg-rose-500',
}
const toolClassName = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-600 shadow-sm hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-not-allowed disabled:opacity-45'
const fillClassName = 'flex-1 min-h-0 max-h-none'

function formatLogTime(value: string | null) {
  if (!value) return '-'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '-'
  return date.toLocaleString('zh-CN', {
    month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  })
}

function getLogLevelClassName(level: string) {
  if (level === 'ERROR') return 'text-rose-700'
  if (level === 'WARN') return 'text-amber-700'
  if (level === 'DEBUG') return 'text-sky-700'
  return 'text-emerald-700'
}

type TextPart = { text: string; className?: string; entryId?: string }

export function OperationalLogPanel<TLog extends OperationalLogEntry>({
  logs, rawText, status, error = null, hasSelection = true,
  title = '任务日志', monitorLabel = '任务监控',
  emptySelectionMessage = '选择任务后查看执行日志。', emptyLogsMessage = '暂无日志',
  loadingMessage = '正在加载日志...', errorFallbackMessage = '任务日志加载失败',
  stageLabels = defaultStageLabels, terminalStages = defaultTerminalStages,
  className, contentClassName, expandedContentClassName, beforeLogs,
  scrollContainerRef, onLogsScroll, scrollKey, showCurrentAction = rawText === undefined,
  fillHeight = false, expandable = true,
}: OperationalLogPanelProps<TLog>) {
  const [isExpanded, setIsExpanded] = useState(false)
  const [follow, setFollow] = useState(initialLogFollowState)
  const followRef = useRef(initialLogFollowState)
  const [wrap, setWrap] = useState(true)
  const [searchOpen, setSearchOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeMatch, setActiveMatch] = useState(0)
  const [feedback, setFeedback] = useState('')
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const dialogRef = useRef<HTMLDialogElement | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const searchButtonRef = useRef<HTMLButtonElement | null>(null)
  const scrollGeometryRef = useRef({ height: 0, clientHeight: 0 })
  const expandButtonRef = useRef<HTMLButtonElement | null>(null)
  const positionRef = useRef(0)
  const entryAnchorRef = useRef<{ id: string; offset: number } | null>(null)
  const previousFirstEntryRef = useRef<number | string | undefined>(undefined)
  const userScrollUntilRef = useRef(0)
  const suppressScrollUntilRef = useRef(0)
  const layoutFrameRef = useRef<number | null>(null)
  const isRaw = rawText !== undefined

  const parts = useMemo<TextPart[]>(() => {
    if (isRaw) return rawLogTokens(rawText).map(token => ({
      text: token.text,
      className: token.kind === 'timestamp' ? 'text-slate-400'
        : token.kind === 'redacted' ? 'rounded border border-amber-200 bg-amber-50 px-1 text-amber-700' : undefined,
    }))
    return (logs ?? []).flatMap((entry, index) => [
      ...(index ? [{ text: '\n' }] : []),
      { text: `[${formatLogTime(entry.created_at)}] `, className: 'text-slate-400', entryId: String(entry.id) },
      { text: entry.level, className: cn('font-semibold', getLogLevelClassName(entry.level)) },
      { text: ` [${entry.stage}] `, className: 'text-slate-500' },
      { text: entry.message },
      ...(entry.detail ? [{ text: `\n    ${entry.detail}`, className: 'text-slate-500' }] : []),
    ])
  }, [isRaw, rawText, logs])
  const snapshot = useMemo(() => parts.map(part => part.text).join(''), [parts])
  const hasData = snapshot.length > 0
  const matches = useMemo(() => findLogMatches(snapshot, searchOpen ? query : ''), [snapshot, searchOpen, query])
  const selectedMatch = matches.length ? activeMatch % matches.length : 0
  const previousSnapshotRef = useRef(snapshot)

  const updateFollow = useCallback((event: LogFollowEvent) => {
    followRef.current = logFollowReducer(followRef.current, event)
    setFollow(followRef.current)
  }, [])
  const ignoreLayoutScroll = useCallback(() => {
    userScrollUntilRef.current = 0
    suppressScrollUntilRef.current = Date.now() + 160
  }, [])
  const goToBottom = useCallback(() => {
    ignoreLayoutScroll()
    const viewport = viewportRef.current
    if (viewport) {
      viewport.scrollTop = viewport.scrollHeight
      positionRef.current = viewport.scrollTop
      scrollGeometryRef.current = { height: viewport.scrollHeight, clientHeight: viewport.clientHeight }
    }
  }, [ignoreLayoutScroll])
  const resumeFollow = useCallback(() => {
    updateFollow({ type: 'resume' })
    goToBottom()
  }, [updateFollow, goToBottom])
  const setViewportRef = useCallback((element: HTMLDivElement | null) => {
    viewportRef.current = element
    if (scrollContainerRef) scrollContainerRef.current = element
  }, [scrollContainerRef])

  const captureEntryAnchor = useCallback(() => {
    const viewport = viewportRef.current
    if (isRaw || !viewport) return
    const entries = Array.from(viewport.querySelectorAll?.<HTMLElement>('[data-log-entry]') ?? [])
    const top = viewport.getBoundingClientRect().top
    const entry = entries.find(element => element.getBoundingClientRect().bottom > top) ?? entries[entries.length - 1]
    entryAnchorRef.current = entry ? { id: entry.dataset.logEntry!, offset: entry.getBoundingClientRect().top - top } : null
  }, [isRaw])

  useEffect(() => {
    updateFollow({ type: 'reset' })
    previousSnapshotRef.current = snapshot
    positionRef.current = 0
    if (viewportRef.current) viewportRef.current.scrollLeft = 0
    entryAnchorRef.current = null
    previousFirstEntryRef.current = logs?.[0]?.id
    setQuery('')
    setActiveMatch(0)
    setSearchOpen(false)
    setFeedback('')
    // Reset belongs to the selected task, not to every poll snapshot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSelection, scrollKey, updateFollow])

  useEffect(() => {
    const previousFirstEntry = previousFirstEntryRef.current
    const prepended = !isRaw && previousFirstEntry !== undefined
      && logs?.[0]?.id !== previousFirstEntry && (logs?.findIndex(entry => entry.id === previousFirstEntry) ?? -1) > 0
    previousFirstEntryRef.current = logs?.[0]?.id
    const anchor = prepended ? entryAnchorRef.current : null
    if (previousSnapshotRef.current !== snapshot) {
      if (hasSelection && hasData) updateFollow({ type: 'snapshot' })
      previousSnapshotRef.current = snapshot
    }
    ignoreLayoutScroll()
    const frame = window.requestAnimationFrame(() => {
      if (followRef.current.following) goToBottom()
      else if (viewportRef.current) {
        const viewport = viewportRef.current
        viewport.scrollTop = positionRef.current
        if (anchor) {
          const entry = Array.from(viewport.querySelectorAll<HTMLElement>('[data-log-entry]')).find(element => element.dataset.logEntry === anchor.id)
          if (entry) viewport.scrollTop += entry.getBoundingClientRect().top - viewport.getBoundingClientRect().top - anchor.offset
        }
        positionRef.current = viewport.scrollTop
      }
      captureEntryAnchor()
    })
    return () => window.cancelAnimationFrame(frame)
  }, [snapshot, logs, isRaw, hasSelection, hasData, scrollKey, isExpanded, updateFollow, ignoreLayoutScroll, goToBottom, captureEntryAnchor])

  const restoreExpandFocus = useCallback((previousFocus: HTMLElement | null) => {
    (expandButtonRef.current ?? previousFocus)?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    if (!isExpanded) return
    const dialog = dialogRef.current
    if (!dialog) return
    const previousFocus = document.activeElement as HTMLElement | null
    const previousOverflow = document.body.style.overflow
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = previousOverflow
      // The inline expand control is remounted after the modal closes.
      window.requestAnimationFrame(() => restoreExpandFocus(previousFocus))
    }
  }, [isExpanded, restoreExpandFocus])

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus({ preventScroll: true })
  }, [searchOpen])

  useEffect(() => {
    if (!feedback) return
    const timer = window.setTimeout(() => setFeedback(''), 3000)
    return () => window.clearTimeout(timer)
  }, [feedback])

  useEffect(() => () => {
    if (layoutFrameRef.current !== null) window.cancelAnimationFrame(layoutFrameRef.current)
  }, [])

  function markUserScroll() {
    suppressScrollUntilRef.current = 0
    userScrollUntilRef.current = Date.now() + 1000
  }
  function handleScroll(event: UIEvent<HTMLDivElement>) {
    const viewport = event.currentTarget
    const geometry = scrollGeometryRef.current
    const movedUp = viewport.scrollTop < positionRef.current
      && geometry.height === viewport.scrollHeight && geometry.clientHeight === viewport.clientHeight
    if (Date.now() >= suppressScrollUntilRef.current) {
      positionRef.current = viewport.scrollTop
      if (Date.now() < userScrollUntilRef.current || movedUp) {
        updateFollow({ type: 'user-scroll', distance: viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight })
      }
    }
    scrollGeometryRef.current = { height: viewport.scrollHeight, clientHeight: viewport.clientHeight }
    captureEntryAnchor()
    onLogsScroll?.(event)
  }
  function openSearch() {
    ignoreLayoutScroll()
    setSearchOpen(true)
    searchRef.current?.focus({ preventScroll: true })
  }
  function closeSearch() {
    ignoreLayoutScroll()
    setSearchOpen(false)
    setQuery('')
    setActiveMatch(0)
    searchButtonRef.current?.focus({ preventScroll: true })
  }
  function showMatch(index: number) {
    if (!matches.length) return
    updateFollow({ type: 'pause' })
    const next = (index + matches.length) % matches.length
    setActiveMatch(next)
    ignoreLayoutScroll()
    const viewport = viewportRef.current
    const mark = viewport?.querySelector<HTMLElement>(`[data-log-match="${next}"]`)
    if (viewport && mark) {
      const viewportRect = viewport.getBoundingClientRect()
      const markRect = mark.getBoundingClientRect()
      viewport.scrollTop += markRect.top - viewportRect.top - viewport.clientHeight / 2
      if (!wrap) viewport.scrollLeft += markRect.left - viewportRect.left - viewport.clientWidth / 2
      positionRef.current = viewport.scrollTop
      captureEntryAnchor()
    }
  }
  async function copySnapshot() {
    try {
      await copyTextToClipboard(snapshot)
      setFeedback('已复制')
    } catch {
      setFeedback('复制失败，请选择正文后手动复制。')
    }
  }
  function downloadSnapshot() {
    try {
      const url = URL.createObjectURL(new Blob([snapshot], { type: 'text/plain;charset=utf-8' }))
      const link = document.createElement('a')
      link.href = url
      link.download = 'task-log.txt'
      link.click()
      window.setTimeout(() => URL.revokeObjectURL(url), 0)
    } catch {
      setFeedback('下载失败，请重试。')
    }
  }

  const highlightedParts = useMemo(() => {
    let offset = 0
    let matchIndex = 0
    return parts.map((part, partIndex) => {
      const start = offset
      const end = start + part.text.length
      offset = end
      const children: ReactNode[] = []
      let cursor = start
      while (matchIndex < matches.length && matches[matchIndex].end <= start) matchIndex++
      let current = matchIndex
      while (current < matches.length && matches[current].start < end) {
        const match = matches[current]
        const from = Math.max(start, match.start)
        const to = Math.min(end, match.end)
        if (cursor < from) children.push(part.text.slice(cursor - start, from - start))
        children.push(<mark key={`${current}-${from}`} data-log-match={current} className={cn(
          'rounded-sm text-slate-900', current === selectedMatch ? 'bg-amber-400' : 'bg-yellow-200',
        )}>{part.text.slice(from - start, to - start)}</mark>)
        cursor = to
        current++
      }
      if (cursor < end) children.push(part.text.slice(cursor - start))
      return <span key={partIndex} className={part.className} data-log-entry={part.entryId}>{children}</span>
    })
  }, [parts, matches, selectedMatch])

  const latest = logs?.[logs.length - 1]
  const tone: OperationalLogActionTone = !hasSelection ? 'idle' : status === 'error' ? 'error'
    : status === 'loading' ? 'active' : !latest ? 'idle' : latest.level === 'ERROR' ? 'error'
      : latest.level === 'WARN' ? 'warning' : terminalStages.has(latest.stage) ? 'success' : 'active'
  const actionStage = !hasSelection ? '未选择' : status === 'loading' ? '加载中' : status === 'error' ? '加载失败'
    : latest ? stageLabels[latest.stage] ?? latest.stage : '等待日志'
  const actionMessage = !hasSelection ? emptySelectionMessage : status === 'loading' ? '正在加载任务日志...'
    : status === 'error' ? error ?? errorFallbackMessage : latest?.message ?? '任务尚未写入日志。'
  const filling = fillHeight || isExpanded

  // Render one reader only. Native showModal supplies focus containment, inert background and Escape handling.
  const card = (
    <div
      tabIndex={-1}
      aria-label={`${title}阅读器`}
      onKeyDown={(event) => {
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
          event.preventDefault()
          event.stopPropagation()
          openSearch()
        } else if (event.key === 'Escape' && searchOpen) {
          event.preventDefault()
          event.stopPropagation()
          closeSearch()
        }
      }}
      className={cn('flex min-w-0 flex-col overflow-hidden rounded-[20px] border border-slate-200 bg-white text-slate-800 shadow-[0_12px_32px_-8px_rgba(15,23,42,0.08),0_2px_6px_rgba(15,23,42,0.03)]', filling && fillClassName)}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-3.5 py-2.5">
        <div className="flex min-w-0 items-center gap-3">
          <div aria-hidden="true" className="flex shrink-0 gap-1.5">
            <span className="h-2 w-2 rounded-full bg-slate-300" /><span className="h-2 w-2 rounded-full bg-slate-300" /><span className="h-2 w-2 rounded-full bg-slate-300" />
          </div>
          <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500"><TerminalSquare className="h-3.5 w-3.5 shrink-0" />{monitorLabel}</span>
        </div>
        <div role="toolbar" aria-label="日志阅读工具" className="flex flex-wrap items-center gap-1.5">
          <button type="button" aria-pressed={follow.following} className={cn(toolClassName, follow.following && 'border-sky-200 bg-sky-50 text-sky-700')} onClick={() => follow.following ? updateFollow({ type: 'pause' }) : resumeFollow()}><ArrowDown className="h-3.5 w-3.5" />自动跟随{follow.following ? '' : '已暂停'}</button>
          <button type="button" aria-pressed={wrap} className={toolClassName} onClick={() => {
            ignoreLayoutScroll()
            const top = viewportRef.current?.scrollTop ?? 0
            setWrap(value => !value)
            if (layoutFrameRef.current !== null) window.cancelAnimationFrame(layoutFrameRef.current)
            layoutFrameRef.current = window.requestAnimationFrame(() => {
              if (viewportRef.current) viewportRef.current.scrollTop = top
              positionRef.current = viewportRef.current?.scrollTop ?? top
              captureEntryAnchor()
            })
          }}><WrapText className="h-3.5 w-3.5" />{wrap ? '折行' : '不折行'}</button>
          <button ref={searchButtonRef} type="button" aria-expanded={searchOpen} className={toolClassName} onClick={searchOpen ? closeSearch : openSearch}><Search className="h-3.5 w-3.5" />查找</button>
          <button type="button" disabled={!hasSelection || !hasData} className={toolClassName} onClick={() => void copySnapshot()}>{feedback === '已复制' ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}复制</button>
          <button type="button" disabled={!hasSelection || !hasData} className={toolClassName} onClick={downloadSnapshot}><Download className="h-3.5 w-3.5" />下载</button>
          {expandable && !isExpanded ? <button ref={expandButtonRef} type="button" aria-label={`放大${title}`} title="放大日志" className={toolClassName} onClick={() => setIsExpanded(true)}><Maximize2 className="h-3.5 w-3.5" /></button> : null}
          {isExpanded ? <button type="button" autoFocus aria-label={`关闭${title}`} className={toolClassName} onClick={() => setIsExpanded(false)}><X className="h-4 w-4" /></button> : null}
        </div>
      </div>
      {searchOpen ? <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-slate-200 bg-white px-3.5 py-2 text-xs text-slate-500">
        <input ref={searchRef} type="search" aria-label="查找当前日志快照" placeholder="查找当前快照…" value={query} className="h-8 min-w-0 flex-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 text-slate-800 outline-none focus:ring-2 focus:ring-sky-500 sm:max-w-64" onChange={event => { ignoreLayoutScroll(); setQuery(event.target.value); setActiveMatch(0) }} onKeyDown={event => {
          if (event.key === 'Enter') { event.preventDefault(); showMatch(selectedMatch + (event.shiftKey ? -1 : 1)) }
        }} />
        <span aria-live="polite">{matches.length ? `${selectedMatch + 1} / ${matches.length}` : query ? '无匹配' : '输入关键词'}</span>
        <button type="button" className={toolClassName} disabled={!matches.length} onClick={() => showMatch(selectedMatch - 1)}>上一处</button>
        <button type="button" className={toolClassName} disabled={!matches.length} onClick={() => showMatch(selectedMatch + 1)}>下一处</button>
        <span>仅查找当前快照</span>
        <button type="button" aria-label="关闭日志查找" className={toolClassName} onClick={closeSearch}><X className="h-3.5 w-3.5" /></button>
      </div> : null}
      {feedback ? <p role="status" className="shrink-0 border-b border-slate-200 px-4 py-2 text-xs text-slate-600">{feedback}</p> : null}
      {showCurrentAction && !isRaw ? <div className="shrink-0 border-b border-slate-200 px-4 py-3" aria-live="polite">
        <div className="flex items-start gap-3">
          <div className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-slate-50', actionToneClassName[tone])}>
            {tone === 'active' ? <Loader2 className="h-4 w-4 animate-spin" /> : <span className={cn('h-2.5 w-2.5 rounded-full', actionDotClassName[tone])} />}
          </div>
          <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500"><span>当前动作</span><span className="rounded-md bg-slate-100 px-2 py-0.5">{actionStage}</span></div>
            <p className={cn('mt-1 break-words text-sm font-medium', actionToneClassName[tone])}>{actionMessage}</p>
            {hasSelection && status !== 'error' && status !== 'loading' && latest?.detail ? <p className="mt-1 break-all font-mono text-[11px] leading-5 text-slate-500">{latest.detail}</p> : null}
          </div>
        </div>
      </div> : null}
      {hasSelection && status === 'loading' ? <p role="status" className="flex shrink-0 items-center gap-2 border-b border-sky-100 bg-sky-50 px-4 py-2 text-xs text-sky-700"><Loader2 className="h-3.5 w-3.5 animate-spin" />{loadingMessage}{hasData ? '（保留已有日志）' : ''}</p> : null}
      {hasSelection && status === 'error' ? <p role="alert" className="shrink-0 border-b border-rose-100 bg-rose-50 px-4 py-2 text-xs text-rose-700">{error ?? errorFallbackMessage}{hasData ? '（保留已有日志）' : ''}</p> : null}
      <div className={cn('relative flex min-w-0 flex-col bg-white', filling && fillClassName)}>
        <div
          ref={setViewportRef} tabIndex={0} aria-label={`${title}正文`} onScroll={handleScroll}
          onWheel={markUserScroll} onTouchMove={markUserScroll} onPointerDown={markUserScroll}
          onKeyDown={event => { if (['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '].includes(event.key) && event.target === event.currentTarget) markUserScroll() }}
          className={cn('task-log-scrollbar min-w-0 overflow-auto px-4 pb-14 pt-4 font-mono text-[13px] leading-[1.7] outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500 [overflow-anchor:none]',
            filling ? fillClassName : 'max-h-[420px] min-h-[260px]', contentClassName, isExpanded && expandedContentClassName,
            filling && fillClassName,
            '[&_button]:border-slate-300 [&_button]:text-slate-600 [&_button:hover]:text-sky-700')}
        >
          {beforeLogs}
          {!hasSelection ? <p className="text-slate-500">{emptySelectionMessage}</p> : hasData ? <pre className={cn('m-0 font-inherit text-inherit [font:inherit]', wrap ? 'whitespace-pre-wrap [overflow-wrap:anywhere]' : 'whitespace-pre')}>{highlightedParts}</pre>
            : status !== 'loading' && status !== 'error' ? <p className="text-slate-500">{emptyLogsMessage}</p> : null}
        </div>
        {hasSelection && follow.hasNewLogs && !follow.following ? <button type="button" className="absolute bottom-3 right-4 inline-flex min-h-9 items-center gap-2 rounded-full border border-slate-300 bg-white/95 px-3.5 text-xs font-semibold text-slate-800 shadow-lg backdrop-blur-sm hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500" onClick={resumeFollow}><span className="h-1.5 w-1.5 rounded-full bg-sky-500" />有新日志 · 回到底部<ArrowDown className="h-3.5 w-3.5" /></button> : null}
      </div>
    </div>
  )

  return <section className={cn('flex min-w-0 flex-col gap-3', fillHeight && fillClassName, className)}>
    <p className="shrink-0 text-xs font-semibold uppercase tracking-[0.28em] text-slate-400">{title}</p>
    {isExpanded ? <dialog ref={dialogRef} aria-label={title} onCancel={event => { event.preventDefault(); setIsExpanded(false) }} onClick={event => { if (event.target === event.currentTarget) setIsExpanded(false) }} className="fixed inset-0 m-auto h-[calc(100dvh-2rem)] max-h-none w-[calc(100vw-2rem)] max-w-6xl overflow-hidden rounded-[20px] border-0 bg-white p-0 text-slate-800 shadow-2xl backdrop:bg-slate-950/40 backdrop:backdrop-blur-sm open:flex open:flex-col">{card}</dialog> : card}
  </section>
}
