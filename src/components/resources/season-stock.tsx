import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { javaApiClient, getJavaErrorMessage } from '@/lib/java-api'
import { useAuth } from '@/lib/use-auth'

export type SeasonTarget = { tmdb: number; season: number; title: string; original: string | null; category: 'TV' | 'ANIME' }
export type SeasonStock = {
  checked: string; blocked: string | null; owner: string | null
  episodes: { number: number; cloud: boolean; pointer: boolean; indexed: boolean; merged: boolean; state: string }[]
}
const base = '/api/v1/resources/season-delivery'
export function useSeasonStock(target?: SeasonTarget, task?: string) {
  const key = task || (target && JSON.stringify(target))
  const [result, setResult] = useState<{ key: string; stock: SeasonStock }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [report, setReport] = useState('')
  const controller = useRef<AbortController>()
  const read = useCallback(async (episode?: number) => {
    if (!key || controller.current) return
    const request = new AbortController()
    controller.current = request
    const signal = request.signal
    setBusy(true)
    setError('')
    setReport('')
    setResult(undefined)
    try {
      const response = task
        ? await javaApiClient.get(task + '/stock', { signal })
        : await javaApiClient.post(episode ? base + '/repair/' + episode : base + '/check', JSON.parse(key), { signal })
      if (response.data.code !== 200 || !response.data.data) throw new Error(response.data.message || '库存未核实')
      if (!signal.aborted) setResult({ key, stock: response.data.data })
      if (episode && !signal.aborted) setReport('已核对播放入口并请求收录，最终状态以 Emby 精确路径核查为准。')
      if (task) {
        const check = await javaApiClient.get(task + '/publication-check', { signal })
        if (!signal.aborted) setReport(check.data.data || check.data.message)
      }
    } catch (e) {
      if (!signal.aborted) setError(getJavaErrorMessage(e) || '未能核查，请稍后重查')
    } finally {
      if (!signal.aborted) { controller.current = undefined; setBusy(false) }
    }
  }, [key, task])
  useEffect(() => {
    setResult(undefined)
    setReport('')
    setError('')
    setBusy(false)
    if (!task && key) void read()
    return () => { controller.current?.abort(); controller.current = undefined }
  }, [key, task, read])
  return { stock: result?.key === key ? result?.stock : undefined, error, busy, read, report, task }
}

export function StockPanel({ query }: { query: ReturnType<typeof useSeasonStock> }) {
  const { user } = useAuth()
  const { stock, busy, read, report, error, task } = query
  const owner = stock?.owner?.match(/^(series|movie|anime):([0-9a-f-]{36})$/i)
  return <section className="my-2 rounded-lg border bg-slate-50 p-3 text-xs leading-6 text-slate-700">
    <button type="button" disabled={busy} className="font-semibold text-blue-700" onClick={() => void read()}>
      {busy ? '正在核查…' : task ? '只核查原任务与库存' : '刷新三层库存'}</button>
    {stock && <> · {new Date(stock.checked).toLocaleTimeString()}{!stock.blocked?.includes('未核实') && <> · 云端正片 {stock.episodes.filter(e => e.cloud).length} · STRM {stock.episodes.filter(e => e.pointer).length} · 精确收录 {stock.episodes.filter(e => e.indexed).length} · 合并收录 {stock.episodes.filter(e => e.merged).length}</>}
      {stock.blocked && <p role="alert" className="text-amber-800">{stock.blocked} {owner && <Link className="underline" to={`/tasks/${owner[1].toLowerCase()}/${owner[2]}`}>查看原任务 {owner[2].slice(0, 8)}</Link>}</p>}
      {stock.episodes.length > 0 && <details open={stock.episodes.some(e => !e.indexed)}><summary>逐集核查 · 缺失项不会自动下载</summary>
        <div className="max-h-48 overflow-y-auto">{stock.episodes.map(e => <div key={e.number} className="flex flex-wrap items-center gap-x-2 border-t">
          <b>E{e.number}</b> 云端{e.cloud ? '有' : '无'} · 入口{e.pointer ? '已核对' : '未核对'} · {e.state}
          {!task && !stock.blocked && user?.role === 'ADMIN' && e.state === '缺少播放入口' && !stock.episodes.some(row => row.indexed)
            && <small>同季无精确收录样本，需先核实目录归属</small>}
          {!task && !stock.blocked && user?.role === 'ADMIN' && (e.state === '等待收录' || e.state === '缺少播放入口' && stock.episodes.some(row => row.indexed)) &&
            <button className="min-h-10 text-blue-700" type="button" disabled={busy} onClick={() => void read(e.number)}>{e.pointer ? '刷新收录' : '仅修复入口'}</button>}
        </div>)}</div></details>}
    </>}
    {report && <p role="status">{report}</p>}
    {error && <p role="alert">{error}</p>}
  </section>
}

export function TaskStock({ type, id }: { type: string; id: string }) {
  const query = useSeasonStock(undefined, '/api/v1/task-center/openlist-ingest/tasks/' + type.toLowerCase() + '/' + encodeURIComponent(id))
  return <StockPanel query={query} />
}
