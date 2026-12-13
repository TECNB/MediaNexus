import { createContext, useCallback, useEffect, useRef, useState } from 'react'
import { listOpenListTaskCenterItems, listQuarkTaskCenterItems } from '@/lib/api/task-center'
import type { OpenListTaskCenterItem } from '@/types/task-center'
import type { QuarkTaskCenterItem } from '@/types/quark-task-center'

export type Reminder = OpenListTaskCenterItem | QuarkTaskCenterItem
export type Source = 'magnet' | 'quark'
export type ReminderPage = { items: Reminder[]; total: number; page: number; page_size: number }

export function loadReminders(source: Source, page: number, signal: AbortSignal): Promise<ReminderPage> {
  const params = {
    view: 'NEEDS_ATTENTION', product_type: 'ALL', source_type: 'ALL', page, page_size: 10,
  } as const
  return source === 'magnet'
    ? listOpenListTaskCenterItems(params, signal)
    : listQuarkTaskCenterItems({ ...params, subscription: 'ALL' }, signal)
}

export function waiting(item: Reminder) {
  return item.task_type !== 'QUARK' && item.display.state === 'WAITING'
}

export function preview(items: Reminder[]) {
  const time = (item: Reminder) => Date.parse(item.updated_at ?? item.created_at ?? '') || 0
  return items.slice().sort((a, b) => Number(waiting(b)) - Number(waiting(a)) || time(b) - time(a)).slice(0, 5)
}

export function useReminderFeed() {
  const [feed, setFeed] = useState<Partial<Record<Source, ReminderPage | null>>>({})
  const request = useRef<AbortController>()
  const refresh = useCallback(() => {
    if (document.hidden) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const read = (source: Source) => loadReminders(source, 1, controller.signal).catch(() => null)
    void Promise.all([read('magnet'), read('quark')]).then(([magnet, quark]) => {
      if (!controller.signal.aborted) setFeed({ magnet, quark })
    })
  }, [])

  useEffect(() => {
    const initial = window.setTimeout(() => { if (!request.current) refresh() }, 0)
    const timer = window.setInterval(refresh, 60000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      request.current?.abort()
      request.current = undefined
      window.clearTimeout(initial)
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [refresh])

  const { magnet, quark } = feed
  const total = (magnet?.total ?? 0) + (quark?.total ?? 0)
  return { magnet, quark, total, refresh, incomplete: magnet === null || quark === null }
}

export const ReminderContext = createContext<ReturnType<typeof useReminderFeed>>(null!)
