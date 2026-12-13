import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { MarkAllRead, ReminderEmpty, ReminderRows } from '@/components/task-center/reminders'
import { loadReminders, type ReminderPage, type Source } from '@/lib/api/task-reminders'
import { ReminderContext } from '@/components/task-center/use-reminders'

const labels = { magnet: '磁力入库', quark: 'Quark 入库' }
const sources = ['magnet', 'quark'] as const

function SourceSection({ source }: { source: Source }) {
  const feed = useContext(ReminderContext)
  const first = feed[source]
  const [page, setPage] = useState(1)
  const [extra, setExtra] = useState<ReminderPage | null>()
  const pages = first ? Math.ceil(first.total / first.page_size) : 0
  const current = Math.min(page, Math.max(pages, 1))
  useEffect(() => {
    if (current === 1) return
    const controller = new AbortController()
    void loadReminders(source, current, controller.signal).then(result => {
      if (!controller.signal.aborted) setExtra(result)
    }).catch(() => {
      if (!controller.signal.aborted) setExtra(null)
    })
    return () => controller.abort()
  }, [source, current, first])

  if (first?.total === 0) return null
  const data = current === 1 ? first : extra
  return (
    <section className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold">{labels[source]} {first?.total}</h2>
      {data === null ? <button className="p-4 text-sm text-rose-700" onClick={() => { setPage(1); feed.refresh() }}>加载失败，点击重试</button>
        : data?.page === current ? <ReminderRows items={data.items} />
        : <p role="status" className="p-4 text-sm">正在加载…</p>}
      {pages > 1 && <div className="flex items-center justify-end gap-3 p-3 text-sm">
        <Button variant="outline" size="sm" disabled={current === 1} onClick={() => setPage(current - 1)}>上一页</Button>
        {current} / {pages}
        <Button variant="outline" size="sm" disabled={current === pages} onClick={() => setPage(current + 1)}>下一页</Button>
      </div>}
    </section>
  )
}

export function TaskAttentionPage() {
  const { magnet, quark, total, refresh, markError } = useContext(ReminderContext)
  const [filter, setFilter] = useState<Source | 'all'>('all')
  useEffect(() => { refresh() }, [refresh])
  const empty = filter === 'all' ? magnet && quark && !total : (filter === 'magnet' ? magnet : quark)?.total === 0
  return (
    <section className="mx-auto max-w-3xl">
      <Link className="text-sm text-slate-500 hover:text-slate-900" to="/tasks">任务中心</Link>
      <div className="mb-4 mt-1 flex items-center justify-between">
        <h1 className="text-[25px] font-bold tracking-tight text-slate-900">需要处理</h1>
        {filter === 'all' && <MarkAllRead />}
      </div>
      {markError && <p role="alert" className="mb-2 text-sm text-rose-700">未能标记已读，请核对最新提醒后重试。</p>}
      <div className="flex gap-1">
        {(['all', ...sources] as const).map(key => (
          <Button key={key} size="sm" aria-pressed={filter === key} variant={filter === key ? 'default' : 'ghost'}
            className="px-2 text-xs sm:px-4 sm:text-sm" onClick={() => setFilter(key)}>
            {key === 'all' ? '全部' : labels[key]} {key === 'all' ? (magnet && quark ? total : '') : (key === 'magnet' ? magnet : quark)?.total}
          </Button>
        ))}
      </div>
      {empty && <ReminderEmpty />}
      {sources.map(source => (filter === 'all' || filter === source) && <SourceSection key={source} source={source} />)}
    </section>
  )
}
