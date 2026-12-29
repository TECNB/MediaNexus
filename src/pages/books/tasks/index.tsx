import { BookOpen, Check, ChevronRight, LibraryBig, Loader2, RefreshCw } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'

import { card, duration, tones } from '@/components/task-center/execution-format'
import { TaskProgress } from '@/components/task-center/task-progress'
import { Button } from '@/components/ui/button'
import { loadBooksTask, loadBooksTasks, redownloadVolume, resumeBooksItem } from '@/lib/api/books'
import { cn } from '@/lib/utils'
import type { BooksItem, BooksRedownload, BooksSource, BooksTask } from '@/types/books'

import Inspection from '../inspection'
import { sourceNames } from '../sources'
import { itemRedownloadOffer, labels, progress, redownloadOffer, representative, stages } from './progress'

function TaskHeading({ task }: { task: BooksTask }) {
  const done = task.items.filter(item => item.state === 'DONE').length
  return (
    <div className="flex min-w-0 flex-1 items-center gap-3">
      <span aria-hidden className="flex h-16 w-12 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-slate-400"><BookOpen /></span>
      <div className="min-w-0 space-y-1">
        <h3 className="text-sm font-semibold">{sourceNames[task.source]} · {task.replaceExisting ? '升级' : '入库'} {task.items.length} 项</h3>
        <p className="text-xs leading-5 text-slate-500">{new Date(task.createdAt).toLocaleString('zh-CN', { hour12: false })} · {task.taskId.slice(0, 8)}</p>
        <p className="text-xs text-slate-600">书架可见 {done} / {task.items.length}</p>
      </div>
    </div>
  )
}

function TaskRow({ task }: { task: BooksTask }) {
  const item = representative(task.items)
  const { tone, message } = progress(item)
  return (
    <Link to={`/books/tasks/${task.taskId}`} className={cn(card, 'flex items-center gap-3 p-4 transition-shadow hover:shadow-md')}>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
        <TaskHeading task={task} />
        <div className="flex w-full flex-wrap items-center justify-between gap-2 sm:w-auto sm:justify-end">
          <TaskProgress step={stages.indexOf(item.stage) + 1} tone={tone} compact />
          <span className={cn('rounded-xl px-2.5 py-1.5 text-xs', tones[tone])}>{message}</span>
        </div>
      </div>
      <ChevronRight size={18} className="shrink-0 text-slate-400" />
    </Link>
  )
}

function ItemProgress({ source, item, busy, resume, itemOffer, onRedownload }: {
  source: BooksSource; item: BooksItem; busy: boolean; resume: (ordinal: number) => void
  itemOffer: BooksRedownload | null; onRedownload: (offer: BooksRedownload) => void
}) {
  const [confirming, setConfirming] = useState(false)
  const current = stages.indexOf(item.stage)
  const { tone, message, action } = progress(item)
  useEffect(() => {
    if (!itemOffer || busy) setConfirming(false)
  }, [itemOffer, busy])
  return (
    <article className={cn(card, 'space-y-4 p-4 sm:p-5')}>
      <h3 className="text-sm font-semibold">第 {item.ordinal} 项 {item.sizeBytes != null && ` · ${(item.sizeBytes / 1048576).toFixed(2)} MB`}</h3>
      <ol aria-label="入库进度" className="grid grid-cols-4 text-center text-xs">
        {stages.map((stage, index) => {
          const passed = item.state === 'DONE' || index < current
          const here = current === index && !passed
          return (
            <li key={stage} className="relative flex min-w-0 flex-col items-center gap-1.5" aria-current={here ? 'step' : undefined}>
              {index < 3 && <div className={cn('absolute left-1/2 top-3.5 w-full border-t-2', passed ? 'border-emerald-300' : 'border-slate-200')} />}
              <span className={cn('relative grid size-7 place-items-center rounded-full border ring-4 ring-white transition-colors',
                passed ? tones.ok : here ? tones[tone] : tones.neutral)}>
                {passed ? <Check size={15} /> : here && item.state === 'RUNNING' ? <Loader2 size={15} className="motion-safe:animate-spin" /> : index + 1}
              </span>
              <b>{labels[stage]}</b>
              <span className="text-slate-500">{item.elapsedMs[stage] > 0 ? duration(item.elapsedMs[stage]) : '—'}</span>
            </li>
          )
        })}
      </ol>
      <div className={cn('flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-sm', tones[tone])}>
        <span role="status">{message}</span>
        <div className="flex flex-wrap items-center gap-2">
          {action && <Button size="sm" variant="outline" disabled={busy} onClick={() => resume(item.ordinal)}>{action}</Button>}
          {itemOffer && !confirming && (
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(true)}>重新下载</Button>
          )}
        </div>
      </div>
      {itemOffer && confirming && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2.5 text-xs leading-5 text-amber-950">
          <p>
            {source === 'ZLIBRARY'
              ? '确认重新下载？将清理无效暂存并重新获取（若暂存已有完整文件则直接验书），可能再次消耗 Z-Library 当日下载额度。'
              : '确认重新下载？将清理无效暂存并重新从夸克网盘拉取。'}
          </p>
          <div className="flex shrink-0 items-center gap-2">
            <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirming(false)}>取消</Button>
            <Button size="sm" disabled={busy} onClick={() => { setConfirming(false); onRedownload(itemOffer) }}>确认重新下载</Button>
          </div>
        </div>
      )}
    </article>
  )
}

function Detail({ task, busy, resume, offer, redownload, onItemRedownload }: {
  task: BooksTask; busy: boolean; resume: (ordinal: number) => void
  offer: BooksTask['redownload']; redownload: () => void; onItemRedownload: (itemOffer: BooksRedownload) => void
}) {
  const reportKey = task.items.map(item => `${item.stage}:${item.state}`).join(',')
  return (
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_30%]">
      <div className="min-w-0 space-y-3">
        <div className={cn(card, 'p-4')}><TaskHeading task={task} /></div>
        {task.items.map(item => (
          <ItemProgress key={item.ordinal} source={task.source} item={item} busy={busy} resume={resume}
            itemOffer={itemRedownloadOffer(task, item)} onRedownload={onItemRedownload} />
        ))}
        {offer?.status === 'AVAILABLE' && (
          <div className={cn(card, 'space-y-3 p-4 text-sm')}>
            <p>未找到原卷文件。核实结果不会重新申请；另行重下可能重复扣除 VIP 额度，且本任务仅限一次。</p>
            <Button variant="outline" disabled={busy} onClick={redownload}>重新下载一次</Button>
          </div>
        )}
        {offer?.status === 'USED' && <p role="status" className="text-sm">重下机会已使用，请只核实结果，不要重新提交。</p>}
        {offer?.status === 'RECOVER' && <p role="status" className="text-sm">已找到原卷文件，请核实结果，无需重新下载。</p>}
        {task.items.some(item => item.stage !== 'DOWNLOAD') && <Inspection taskId={task.taskId} key={reportKey} />}
      </div>
      <aside className={cn(card, 'space-y-3 p-4 text-sm')}>
        <h3 className="font-semibold">加入哪里</h3>
        <p className="flex items-center gap-2"><LibraryBig size={16} />
          {task.source === 'QUARK' ? '按文件检查结果加入漫画或小说书架' : task.source === 'KXO' ? '漫画书架' : '小说书架'}
        </p>
        <p className="text-xs leading-5 text-slate-500">
          {task.replaceExisting
            ? (task.source === 'ZLIBRARY' ? '书架已有同书时将原子替换为新版本。' : '无法保留进度、书签或批注时停止升级。')
            : '遇到不同版本时保留原件，其他项目继续。'}
        </p>
        <Link className="inline-block underline" to="/books/sources">查看来源状态</Link>
      </aside>
    </div>
  )
}

export default function Tasks({ taskId, enabled, kxoEnabled }: { taskId?: string; enabled: boolean; kxoEnabled: boolean }) {
  const [tasks, setTasks] = useState<BooksTask[]>()
  const [error, setError] = useState('')
  const [resumeError, setResumeError] = useState('')
  const [revision, setRevision] = useState(0)
  const [busy, setBusy] = useState(false)
  const mutation = useRef<AbortController>()
  const refresh = () => setRevision(value => value + 1)
  const canResume = enabled
  const offer = taskId && tasks?.[0]?.taskId === taskId && !error ? redownloadOffer(tasks[0], kxoEnabled) : null

  useEffect(() => () => mutation.current?.abort(), [])
  useEffect(() => {
    if (busy) return
    const controller = new AbortController()
    let timer: number | undefined
    async function read() {
      const { signal } = controller
      try {
        const rows = taskId ? [await loadBooksTask(taskId, signal)] : await loadBooksTasks(signal)
        if (signal.aborted || mutation.current) return
        setTasks(rows)
        setError('')
        if (rows.some(task => task.items.some(item => item.pending))) {
          timer = window.setTimeout(read, 3000)
        }
      } catch {
        if (!signal.aborted) setError('无法更新进度，请重新读取。')
      }
    }
    void read()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [taskId, revision, busy])

  async function mutate(send: (signal: AbortSignal) => Promise<BooksTask>, failure: string) {
    if (!canResume || mutation.current) return
    const controller = new AbortController()
    mutation.current = controller
    setResumeError('')
    setBusy(true)
    try {
      const task = await send(controller.signal)
      if (!controller.signal.aborted) { setTasks([task]); setError('') }
    } catch {
      if (!controller.signal.aborted) {
        setTasks(rows => rows?.map(row => ({ ...row, redownload: null })))
        setResumeError(failure)
      }
    } finally {
      mutation.current = undefined
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  function resume(ordinal: number) {
    if (taskId) void mutate(signal => resumeBooksItem(taskId, ordinal, signal), '恢复请求未确认，请核对提交人权限和最新进度。')
  }

  function redownload() {
    if (!taskId || mutation.current || offer?.status !== 'AVAILABLE') return
    if (!window.confirm(`确认重新下载原任务的这一卷（${offer.itemId}）？上次申请可能已扣额，本次可能再次扣除 VIP 额度。仅能重下一次，即使超时也不会自动重发。`)) return
    void mutate(signal => redownloadVolume(taskId, offer.itemId, offer.version, signal), '重下结果尚未确认，请更新进度或核实结果，不要重复申请。')
  }

  function redownloadItem(itemOffer: BooksRedownload) {
    if (!taskId || mutation.current || itemOffer.status !== 'AVAILABLE') return
    void mutate(signal => redownloadVolume(taskId, itemOffer.itemId, itemOffer.version, signal), '重新下载请求未确认，请更新进度后再试。')
  }

  return (
    <section className="space-y-3" aria-busy={busy}>
      <div className="flex items-center justify-between gap-2">
        {taskId ? <Link className="text-sm font-medium" to="/books/tasks">← 返回入库任务</Link> : <h2 className="font-semibold">入库任务</h2>}
        <Button variant="outline" size="sm" disabled={busy} onClick={refresh}><RefreshCw size={14} />更新进度</Button>
      </div>
      {error && <p role="alert" className="text-sm text-rose-700">{error}</p>}
      {resumeError && <p role="alert" className="text-sm text-amber-800">{resumeError}</p>}
      {!tasks && !error && <p role="status">正在读取任务…</p>}
      {tasks?.length === 0 && <p className={cn(card, 'p-5 text-sm text-slate-500')}>还没有入库任务。选择漫画、小说或网盘文件后，会在这里显示进度。</p>}
      {tasks && (taskId ? <Detail task={tasks[0]} busy={busy || !canResume} resume={resume} offer={offer} redownload={redownload} onItemRedownload={redownloadItem} /> : tasks.map(task => <TaskRow key={task.taskId} task={task} />))}
    </section>
  )
}
