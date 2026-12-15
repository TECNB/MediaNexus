import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Captions, ChevronRight, LoaderCircle } from 'lucide-react'
import { javaApiClient } from '@/lib/java-api'
import type { OpenListTaskCenterDetail } from '@/types/task-center'
import { ReminderContext } from './use-reminders'

type Progress = { state: 'WAITING' | 'RUNNING' | 'DONE' | 'MANUAL'; message: string; path: string }

export function SubtitleFollowup({ detail }: { detail: OpenListTaskCenterDetail }) {
  const { task_type: kind, id } = detail
  const { refresh } = useContext(ReminderContext)
  const [progress, setProgress] = useState<Progress | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let timer: number | undefined
    let wasPending = false
    let emptyReads = 0
    async function load() {
      try {
        const { data } = await javaApiClient.get<{ code: number; data: Progress | null }>(
          '/api/v1/task-center/subtitles/' + kind + '/' + encodeURIComponent(id),
          { signal: controller.signal },
        )
        if (controller.signal.aborted) return
        if (data.code !== 200) throw new Error()
        setProgress(data.data)
        setFailed(false)
        if (!data.data && emptyReads++ < 2) {
          timer = window.setTimeout(load, 4000)
        } else if (data.data?.state === 'WAITING' || data.data?.state === 'RUNNING') {
          wasPending = true
          timer = window.setTimeout(load, 4000)
        } else if (wasPending && data.data?.state === 'MANUAL') refresh()
      } catch {
        if (!controller.signal.aborted) setFailed(true)
      }
    }
    void load()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [kind, id, retry, refresh])

  if (failed) return <button className="mt-3 text-sm text-amber-800" onClick={() => setRetry(n => n + 1)}>字幕进度读取失败，点击重试</button>
  if (!progress) return null
  const pending = progress.state === 'WAITING' || progress.state === 'RUNNING'
  const manual = progress.state === 'MANUAL'
  return (
    <div role="status" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
      <span className="flex items-center gap-2 font-semibold text-slate-800">
        {pending ? <LoaderCircle className="size-4 animate-spin text-blue-600" /> : <Captions className="size-4" />}
        搜寻字幕
      </span>
      <span className={manual ? 'text-amber-800' : pending ? 'text-blue-700' : 'text-emerald-700'}>{progress.message}</span>
      {!pending && <Link to={progress.path} className="ml-auto inline-flex items-center gap-1 font-medium text-blue-700">
        {manual ? '手动配对' : '字幕管理'}<ChevronRight size={15} />
      </Link>}
    </div>
  )
}
