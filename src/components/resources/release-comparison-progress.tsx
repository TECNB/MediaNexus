import { useEffect, useRef, useState } from 'react'

import { Check, LoaderCircle, TriangleAlert } from 'lucide-react'
import './release-picker.css'
import { comparisonSummary } from './release-summary'
import { continueReleaseComparison, observeReleaseComparison } from '@/lib/api/resources'
import type { ProwlarrRelease, ProwlarrReleaseSearchData, ReleaseComparison } from '@/types/resources'

type Props = {
  comparison?: ReleaseComparison | null
  items: ProwlarrRelease[]
  onUpdate: (snapshot: ProwlarrReleaseSearchData) => void
  disabled?: boolean
  onSummary?: (message: string) => void
  ready?: number
  locate?: () => void
}

export function ReleaseComparisonProgress({ comparison, items, ready, onSummary, locate, onUpdate, disabled = false }: Props) {
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [revision, setRevision] = useState(0)
  const actionRef = useRef<AbortController | null>(null)
  const id = comparison?.id
  const status = comparison?.status

  useEffect(() => {
    setError(null)
    setBusy(false)
    return () => actionRef.current?.abort()
  }, [id])

  useEffect(() => {
    if (!id || status !== 'RUNNING' || disabled) return
    const controller = new AbortController()
    observeReleaseComparison({ id, status }, {
      signal: controller.signal,
      onSnapshot: snapshot => onUpdateRef.current(snapshot),
      onError: () => setError('进度读取失败，已保留结果。'),
    })
    return () => controller.abort()
  }, [id, status, disabled, revision])

  const recommended = comparison?.recommended_ref
  const previous = useRef(recommended)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    if (!recommended || previous.current === recommended) return
    const changed = previous.current
    previous.current = recommended
    if (!changed) return
    const item = items.find(item => item.download_ref === recommended)
    setNotice('推荐已更新' + (item?.resolution_tags.length ? '至 ' + item.resolution_tags.join(' · ') : ''))
  }, [recommended, items])
  useEffect(() => {
    if (!notice) return
    const timer = setTimeout(() => setNotice(''), 3500)
    return () => clearTimeout(timer)
  }, [notice])
  const report = useRef(onSummary)
  report.current = onSummary
  const summaryText = comparison ? comparisonSummary(comparison, ready ?? 0, error) : ''
  useEffect(() => { report.current?.(summaryText) }, [id, summaryText])
  if (!comparison) return null

  async function continueComparison() {
    if (!id || busy) return
    const controller = new AbortController()
    actionRef.current?.abort()
    actionRef.current = controller
    setBusy(true); setError(null)
    try {
      const snapshot = await continueReleaseComparison(id, controller.signal)
      if (!controller.signal.aborted) onUpdateRef.current(snapshot)
    } catch {
      if (!controller.signal.aborted) setError('重试失败，已保留结果。')
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }

  const done = status === 'COMPLETE'
  const blocked = status === 'BLOCKED' || status === 'PAUSED'
  const total = comparison.checked + comparison.pending
  const available = ready ?? items.filter(item => item.evidence?.status === 'RECOMMENDABLE').length
  const partialFailure = blocked && available > 0 && !error
  const unavailable = items.filter(item => item.evidence?.status === 'UNVERIFIED').length
  const unsuitable = items.filter(item => item.evidence?.status === 'UNSUITABLE').length
  const summary = [unavailable && unavailable + ' 条暂无法核验', unsuitable && unsuitable + ' 条不符合要求'].filter(Boolean).join('，')
  const tip = partialFailure
    ? `已有 ${available} 个可入库 · ${comparison.message || '部分来源暂不可用'}`
    : blocked ? comparison.message : done ? summary || (total ? '已核验全部候选' : '未找到相关资源')
      : comparison.searching ? '已收到首批资源，其他来源仍在搜索'
      : available ? '已找到可入库资源，正在核验其余候选' : '正在核验文件清单'
  const Icon = (blocked && !partialFailure) || error ? TriangleAlert : done || partialFailure ? Check : LoaderCircle
  const variant = error ? 'blocked' : partialFailure ? 'partial' : blocked ? 'blocked' : done ? 'done' : 'running'
  return <section className={'release-progress ' + variant}
    aria-label="资源核验进度" role="status">
    <div><strong><Icon size={15} className={Icon === LoaderCircle ? 'animate-spin' : ''} />
      {error ? '进度读取失败' : partialFailure ? '已有可用候选' : blocked ? '部分来源暂不可用' : done ? '核验完成' : comparison.searching ? '正在搜索资源' : '正在核验资源'}
    </strong><span>{done ? `共 ${total || items.length} 个候选\u3000·\u3000可入库 ${available}` : `已处理 ${comparison.checked} / ${total}\u3000·\u3000可入库 ${available}`}</span></div>
    {!partialFailure && <div className="track"><div style={{ width: (total ? comparison.checked / total * 100 : done ? 100 : 0) + '%' }} /></div>}
    <div><span>{error || notice || tip}</span>
      <span className="progress-actions">
        {error && status === 'RUNNING' ? <button type="button" disabled={disabled} onClick={() => { setError(null); setRevision(value => value + 1) }}>重试读取进度</button>
          : blocked ? <button type="button" disabled={busy || disabled} onClick={() => void continueComparison()}>{busy ? '正在重试…' : '重试失败部分'}</button>
          : null}
        {recommended && locate && <button type="button" onClick={locate}>定位推荐</button>}
      </span>
    </div>
  </section>
}
