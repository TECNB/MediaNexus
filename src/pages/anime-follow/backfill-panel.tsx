import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { readAnimeBackfill, submitAnimeBackfill } from '@/lib/api/anime-follow'
import type { AnimeBackfillBatch, AnimeFollowSubscription } from '@/types/anime-follow'

const statuses = { SUBMITTED: '已提交', SKIPPED: '已跳过', VERIFY: '待核实', FAILED: '失败', NOT_FOUND: '暂无资源' }
const sources = { CURRENT: '当前 RSS', HISTORY: '同源历史', OTHER: '其他组 RSS' }

function requestUuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function pendingBatch(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

function rememberBatch(key: string, operation: string | null) {
  try {
    if (operation) sessionStorage.setItem(key, operation)
    else sessionStorage.removeItem(key)
  } catch {
    // The open dialog still retains the operation when browser storage is unavailable.
  }
}

function unavailableReason(sub: AnimeFollowSubscription) {
  if (sub.binding_status !== 'BOUND') return '请先核实作品和季度绑定。'
  if (sub.inventory?.status !== 'VERIFIED' || !sub.inventory.episodes) return '请先刷新并核实媒体库库存。'
  const owned = new Set(sub.inventory.episodes)
  if (!sub.aired_episodes?.some(number => !owned.has(number))) return '暂无已确认播出且未收录的正片。'
  return null
}

export function BackfillPanel({ subscription, onRefresh }: { subscription: AnimeFollowSubscription; onRefresh: () => void }) {
  const ruleId = subscription.rule_id
  const storageKey = `anime-follow-backfill:${ruleId}`
  const [operation, setOperation] = useState(() => pendingBatch(storageKey))
  const [batch, setBatch] = useState<AnimeBackfillBatch | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef(false)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const reason = unavailableReason(subscription)

  async function run() {
    if (pending.current || (!operation && reason)) return
    const id = operation || requestUuid()
    pending.current = true
    setBusy(true)
    setBatch(null)
    setError('')
    try {
      rememberBatch(storageKey, id)
      setOperation(id)
      const result = await (operation ? readAnimeBackfill(ruleId, id) : submitAnimeBackfill(ruleId, id))
      if (!active.current) return
      setBatch(result)
      if (result.complete) {
        rememberBatch(storageKey, null)
        setOperation(null)
        if (result.results.some(row => row.status === 'SUBMITTED')) onRefresh()
      }
    } catch {
      if (active.current) setError('结果待核实，请查询原批次。')
    } finally {
      pending.current = false
      if (active.current) setBusy(false)
    }
  }

  return <section className="space-y-3 rounded-xl border border-slate-200 p-3 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="min-w-40 flex-1 text-xs leading-5 text-slate-600">
        {operation ? '请先核实本次补集结果。' : reason ?? '自动匹配本季缺集，优先原字幕组，不更换订阅。入库后才更新库存。'}
      </p>
      <Button type="button" className="h-11 shrink-0" disabled={busy || Boolean(!operation && reason)} onClick={run}>
        {busy ? '处理中…' : operation ? '查询补集结果' : '一键补集'}
      </Button>
    </div>
    <div role="status">{error || batch?.message}</div>
    {batch && <ol className="divide-y divide-slate-100">{batch.results.map(row =>
      <li key={row.episode} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <div className="min-w-0 flex-1 break-words">
          第 {row.episode} 集 · {statuses[row.status]}{row.source && ` · ${sources[row.source]}`}{row.group && ` · ${row.group}`}
          <p className="text-xs leading-5 text-slate-500">{row.reason}</p>
        </div>
        {row.task_id && <Link className="py-2 text-blue-700 underline" to={`/tasks/anime/${encodeURIComponent(row.task_id)}`}>查看任务</Link>}
      </li>)}</ol>}
  </section>
}
