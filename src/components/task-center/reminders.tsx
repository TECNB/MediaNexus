import { useContext, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowRight, Bell, Check, CheckCheck, Film, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { sanitizeLogText } from '@/lib/task-log'
import { Poster } from './task-card'
import { workTitle } from './execution-format'
import { presentation, updateTime } from './task-display'
import type { Reminder } from '@/lib/api/task-reminders'
import { preview, ReminderContext, waiting } from './use-reminders'

const decisions: Record<string, string> = {
  identity_confirm: '媒体身份确认', replace_confirm: '同盘替换确认', missing_confirm: '缺集二次确认',
}
const issues: Record<string, string> = {
  FAILED: '入库失败', INTERRUPTED: '任务中断', UNKNOWN: '状态未知', PARTIAL_SUCCESS: '部分完成',
}

function reason(item: Reminder) {
  if (item.task_type === 'SUBTITLE') return '字幕待处理 · ' + item.message
  if (item.task_type === 'QUARK') return 'Quark · ' + (issues[item.status] ?? '入库异常')
  if (waiting(item)) return decisions[item.stage.toLowerCase()] ?? '待确认'
  if (item.stage === 'review') return '整理结果待核查'
  if (item.stage === 'organization_identity_isolated') return '媒体身份待核查'
  if (item.stage === 'delivery_failed') return '入库失败'
  if (item.status === 'PARTIAL_SUCCESS' || item.status === 'INTERRUPTED') return issues[item.status]
  return item.display.step === 'UNKNOWN' ? '任务异常' : presentation(item.display).stage.label + '异常'
}

export function ReminderRows({ items }: { items: Reminder[] }) {
  const { marking, markRead } = useContext(ReminderContext)
  const now = Date.now()
  return <>{items.map(item => {
    const season = item.task_type === 'QUARK' ? null : item.season
    const time = item.updated_at ?? item.created_at ?? null
    return (
      <div key={item.key} className="flex items-center gap-1 border-b border-slate-100 pr-2 hover:bg-slate-50">
        <Link to={item.detail_path} className="flex min-w-0 flex-1 items-center gap-3 py-2.5 pl-4 text-left focus-visible:bg-slate-100">
          {item.task_type === 'QUARK' || item.task_type === 'SUBTITLE'
            ? <span className="grid h-[49px] w-[34px] shrink-0 place-items-center rounded-md bg-slate-100 text-slate-400"><Film size={16} aria-label="暂无封面" /></span>
            : <Poster compact item={item} />}
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-slate-900">{workTitle(sanitizeLogText(item.title), season)}</span>
            <span className="mt-1 block truncate text-xs text-slate-500">
              <span className={waiting(item) ? 'text-[#935000]' : 'text-[#bd2445]'}>{reason(item)}</span>
              {season != null && ' · 第 ' + season + ' 季'}
            </span>
          </span>
        </Link>
        <div className="flex shrink-0 flex-col items-end pt-1">
          <time className="pr-2 text-[11px] text-slate-500" dateTime={time ?? undefined} title={updateTime(time, false, now)}>{updateTime(time, true, now)}</time>
          {item.read ? <span className="inline-flex h-8 items-center gap-1 px-2 text-xs text-slate-500"><Check size={13} />已读</span>
            : <button type="button" disabled={!!marking} onClick={() => markRead(item)}
                aria-label={'标为已读：' + sanitizeLogText(item.title)}
                className="h-8 rounded-md px-2 text-xs font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-50">
                {marking === item.key ? '保存中…' : '标为已读'}
              </button>}
        </div>
      </div>
    )
  })}</>
}

export function ReminderEmpty() {
  return <div className="py-10 text-center text-sm font-semibold text-slate-800">
    <Check className="mx-auto mb-3 size-10 rounded-full bg-emerald-50 p-2 text-emerald-700" />
    暂无需要处理的任务
  </div>
}

export function MarkAllRead() {
  const { marking, markRead, incomplete, unread } = useContext(ReminderContext)
  return <Button variant="ghost" size="sm" className="gap-1 px-2 text-xs text-sky-700"
    disabled={incomplete || !!marking || !unread} onClick={() => markRead('all')}>
    <CheckCheck size={15} />{marking === 'all' ? '保存中…' : '全部已读'}
  </Button>
}

export function ReminderBell() {
  const { magnet, quark, total, unread, markError, incomplete, refresh } = useContext(ReminderContext)
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  useEffect(() => setOpen(false), [location])
  useEffect(() => {
    if (!open) return
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('focusin', outside)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('focusin', outside)
    }
  }, [open])

  const items = preview([...(magnet?.items ?? []), ...(quark?.items ?? [])])
  const count = incomplete ? '!' : unread > 99 ? '99+' : unread
  return (
    <div ref={root} onKeyDown={event => {
      if (open && event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        setOpen(false)
        trigger.current?.focus()
      }
    }}>
      <Button ref={trigger} variant="ghost" size="icon" aria-expanded={open}
        aria-label={incomplete ? '提醒加载不完整' : '提醒，' + unread + ' 条未读'}
        className="relative text-slate-500 hover:bg-slate-100 aria-expanded:bg-slate-100"
        onClick={() => {
          if (!open) {
            trigger.current?.focus()
            refresh()
          }
          setOpen(!open)
        }}>
        <Bell className="size-4" />
        {!!count && <span className="absolute -right-1 -top-1 min-w-5 rounded-full border-2 border-white bg-rose-600 px-1 text-[11px] font-bold leading-4 text-white">{count}</span>}
      </Button>
      {open && <section aria-label="任务提醒" className="absolute inset-x-2 top-[58px] flex max-h-[calc(100dvh-74px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl sm:left-auto sm:right-6 sm:w-[372px]">
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 py-2 pl-4 pr-2">
          <h2 className="font-semibold text-slate-900">需要处理</h2>
          {magnet && quark && <span className="rounded-md bg-slate-100 px-2 text-xs font-semibold leading-5">{unread} 未读</span>}
          <div className="ml-auto"><MarkAllRead /></div>
          <Button variant="ghost" size="icon" className="size-9" aria-label="关闭提醒" onClick={() => { setOpen(false); trigger.current?.focus() }}><X size={16} /></Button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain">
          {magnet === undefined && <p role="status" className="p-5 text-center text-sm">正在加载…</p>}
          {markError && <p role="alert" className="p-3 text-sm text-rose-700">未能标记已读，请核对最新提醒后重试。</p>}
          {incomplete && <button className="w-full p-3 text-sm text-rose-700" onClick={refresh}>提醒加载不完整，点击重试</button>}
          {magnet && quark && !total && <ReminderEmpty />}
          <ReminderRows items={items} />
        </div>
        <Link to="/tasks/attention" className="flex shrink-0 items-center justify-center gap-2 bg-slate-50 py-3 text-sm font-semibold hover:bg-slate-100">
          查看全部待处理任务 {magnet && quark ? total : null} <ArrowRight size={15} />
        </Link>
      </section>}
    </div>
  )
}
