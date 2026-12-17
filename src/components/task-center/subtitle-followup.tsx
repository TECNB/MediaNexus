import { useContext, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Captions, ChevronRight, LoaderCircle } from 'lucide-react'
import { javaApiClient } from '@/lib/java-api'
import type { OpenListTaskCenterDetail } from '@/types/task-center'
import { duration } from './execution-format'
import { ReminderContext } from './use-reminders'

type Progress = { state: 'WAITING' | 'RUNNING' | 'DONE' | 'MANUAL'; message: string; path: string; updated_at?: string | null }

function manualPath(detail: OpenListTaskCenterDetail, path: string) {
  const params = new URLSearchParams(path.split('?')[1])
  const type = { ANIME: 'anime', SERIES: 'tv', MOVIE: 'movies', ADULT: '' }[detail.product_type]
  if (type) params.set('type', type)
  // 任务名仅用于无法唯一定位的历史记录，不作为首次片库查询词。
  params.set('fallback', params.get('q') || detail.title)
  params.delete('q')
  params.set('kind', detail.task_type)
  params.set('task', detail.id)
  if (!params.has('season') && detail.execution?.season != null && type !== 'movies') {
    params.set('season', String(detail.execution.season))
  }
  return '/subtitles?' + params
}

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
  const sinceDelivery = detail.finished_at && progress.updated_at
    ? Date.parse(progress.updated_at) - Date.parse(detail.finished_at) : NaN
  const manual = progress.state === 'MANUAL'
  return (
    <div role="status" className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
      <span className="flex items-center gap-2 font-semibold text-slate-800">
        {pending ? <LoaderCircle className="size-4 animate-spin text-blue-600" /> : <Captions className="size-4" />}
        搜寻字幕
      </span>
      <span className={manual ? 'text-amber-800' : pending ? 'text-blue-700' : 'text-emerald-700'}>{progress.message}</span>
      {progress.updated_at && <time className="text-xs tabular-nums text-slate-500" dateTime={progress.updated_at}>
        {pending ? '最近更新' : manual ? '转人工' : '完成于'} {progress.updated_at.replace('T', ' ').slice(0, 19)}
        {!pending && sinceDelivery >= 0 && ` · 入库后 ${duration(sinceDelivery)}`}
      </time>}
      {!pending && <Link to={manual ? manualPath(detail, progress.path) : progress.path} className="ml-auto inline-flex items-center gap-1 font-medium text-blue-700">
        {manual ? '手动配对' : '字幕管理'}<ChevronRight size={15} />
      </Link>}
    </div>
  )
}
