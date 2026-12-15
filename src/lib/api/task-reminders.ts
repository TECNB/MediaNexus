import { javaApiClient } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/magnet-ingest'
import type { OpenListTaskCenterItem } from '@/types/task-center'
import type { QuarkTaskCenterItem } from '@/types/quark-task-center'

export type Source = 'magnet' | 'quark'
type SubtitleNotice = {
  task_type: 'SUBTITLE'
  title: string
  season: number | null
  message: string
  detail_path: string
  updated_at: string
  created_at?: string
}
type Task = OpenListTaskCenterItem | QuarkTaskCenterItem | SubtitleNotice
export type Reminder = Task & { key: string; read: boolean }
type Page = {
  items: { task: Task; key: string; read: boolean }[]
  total: number
  unread: number
  page: number
  page_size: number
}
export type ReminderPage = Omit<Page, 'items'> & { items: Reminder[] }

const base = '/api/v1/task-center/reminders'

export async function loadReminders(source: Source, page: number, signal: AbortSignal): Promise<ReminderPage> {
  const { data } = await javaApiClient.get<JavaApiResponse<Page>>(base + '/' + source.toUpperCase(), {
    params: { page }, signal,
  })
  if (data.code !== 200 || !Array.isArray(data.data?.items) || typeof data.data.unread !== 'number') {
    throw new Error('提醒加载失败')
  }
  return {
    ...data.data,
    items: data.data.items.map(({ task, key, read }) => ({ ...task, key, read })),
  }
}

export async function markRemindersRead(target: Reminder | 'all') {
  const path = target === 'all' ? '/read-all'
    : '/' + (target.task_type === 'QUARK' ? 'QUARK' : 'MAGNET') + '/' + target.key + '/read'
  const { data } = await javaApiClient.post<JavaApiResponse<null>>(base + path)
  if (data.code !== 200) throw new Error('未能标记已读')
}
