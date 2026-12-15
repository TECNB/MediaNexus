import { createContext, useCallback, useEffect, useRef, useState } from 'react'
import { loadReminders, markRemindersRead, type Reminder, type ReminderPage, type Source } from '@/lib/api/task-reminders'

export function waiting(item: Reminder) {
  return item.task_type !== 'QUARK' && item.task_type !== 'SUBTITLE' && item.display.state === 'WAITING'
}

export function preview(items: Reminder[]) {
  const time = (item: Reminder) => Date.parse(item.updated_at ?? item.created_at ?? '') || 0
  const actionable = (item: Reminder) => item.task_type === 'SUBTITLE' || waiting(item)
  return items.slice().sort((a, b) => Number(a.read) - Number(b.read) || Number(actionable(b)) - Number(actionable(a)) || time(b) - time(a)).slice(0, 5)
}

export function useReminderFeed() {
  const [feed, setFeed] = useState<Partial<Record<Source, ReminderPage | null>>>({})
  const request = useRef<AbortController>()
  const [marking, setMarking] = useState<string | null>(null)
  const [markError, setMarkError] = useState(false)
  const refresh = useCallback(async () => {
    if (document.hidden) return
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    const read = (source: Source) => loadReminders(source, 1, controller.signal).catch(() => null)
    const [magnet, quark] = await Promise.all([read('magnet'), read('quark')])
    if (!controller.signal.aborted) setFeed({ magnet, quark })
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

  async function markRead(target: Reminder | 'all') {
    if (marking) return
    setMarking(target === 'all' ? 'all' : target.key)
    setMarkError(false)
    try {
      await markRemindersRead(target)
    } catch {
      setMarkError(true)
    } finally {
      await refresh()
      setMarking(null)
    }
  }

  const { magnet, quark } = feed
  const unread = (magnet?.unread ?? 0) + (quark?.unread ?? 0)
  const total = (magnet?.total ?? 0) + (quark?.total ?? 0)
  return { magnet, quark, total, unread, marking, markError, markRead, refresh, incomplete: magnet === null || quark === null }
}

export const ReminderContext = createContext<ReturnType<typeof useReminderFeed>>(null!)
