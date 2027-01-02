import { useEffect, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { Link } from 'react-router-dom'
import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { getTvFollows } from '@/lib/api/tv-follow'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { TvFollow } from '@/types/tv-follow'
import { episodeLabel, formatFollowTime } from '@/pages/anime-follow/follow-state'

function time(value: number) {
  return formatFollowTime(new Date(value).toISOString())
}

function SeasonCard({ item }: { item: TvFollow }) {
  const collected = new Set(item.collected)
  const aired = new Set(item.aired)
  return (
    <article className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold text-slate-900">{item.title} · 第 {item.season} 季</h2>
        <span className="rounded-md bg-sky-50 px-3 py-1 text-sm text-sky-800">{item.message}</span>
      </div>
      <p className="text-sm text-slate-600">已入库 {collected.size} / {item.total} 集 · 已到补集日期 {aired.size} 集
        {item.nextAir && <> · 下集目录日期 {item.nextAir}</>}
      </p>
      <ol className="flex flex-wrap gap-2">
        {Array.from({ length: item.total }, (_, i) => i + 1).map(n => {
          const [status, style] = collected.has(n) ? ['已入库', 'bg-emerald-50 text-emerald-800']
            : aired.has(n) ? ['待补集', 'bg-amber-50 text-amber-900'] : ['待播', 'bg-slate-100 text-slate-600']
          return <li key={n} className={`flex flex-col items-center rounded-lg px-3 py-2 text-sm ${style}`}>
            <strong>{episodeLabel(n)}</strong><span className="text-xs">{status}</span>
          </li>
        })}
      </ol>
      <div className="flex flex-wrap gap-x-5 gap-y-2 border-t pt-3 text-sm text-slate-600">
        <span>上次核对 {time(item.checked)}</span>
        {item.nextCheck && <span>下次检查 {time(item.nextCheck)}</span>}
        {item.taskId && <Link className="text-sky-700 underline" to={`/tasks/series/${item.taskId}`}>查看入库任务</Link>}
      </div>
    </article>
  )
}

export function TvFollowPage() {
  const [items, setItems] = useState<TvFollow[]>([])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    getTvFollows(signal).then(rows => {
      if (!signal.aborted) setItems(rows)
    }).catch(cause => {
      if (!signal.aborted) setError(getJavaErrorMessage(cause) ?? '读取追更进度失败')
    }).finally(() => {
      if (!signal.aborted) setLoading(false)
    })
    return () => controller.abort()
  }, [revision])

  return (
    <PageContainer title="电视剧追更" description="按北京时间从 TMDB 播出日期次日开始补集，仅选择带中文字幕标记的 1080p 资源。" actions={
      <Button variant="outline" disabled={loading} onClick={() => { setLoading(true); setError(''); setRevision(v => v + 1) }}>
        <RefreshCw className={loading ? 'size-4 animate-spin' : 'size-4'} />刷新进度
      </Button>
    }>
      <div className="space-y-4" aria-busy={loading}>
        {error && <p role="alert" className="text-rose-700">{error}{items.length > 0 && '，以下保留上次读取的进度。'}</p>}
        {!error && !items.length && <p role="status">{loading ? '正在读取追更进度…' : '暂无追更中的电视剧'}</p>}
        {items.map(item => <SeasonCard key={`${item.tmdb}-${item.season}`} item={item} />)}
      </div>
    </PageContainer>
  )
}
