import { useEffect, useState } from 'react'
import { FileCheck2, RefreshCw } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { getBooksInspection } from '@/lib/api/books-inspection'
import type { BooksInspectionItem } from '@/types/books-inspection'

const labels = {
  READY: '检查通过', REVIEW: '需处理', FAILED: '未通过', PUBLISHED: '待更新书架', DONE: '已入库',
}

function needsAttention(item: BooksInspectionItem) {
  return item.status === 'REVIEW' || item.status === 'FAILED' || item.status === 'PUBLISHED'
}

function QualityReport({ item }: { item: BooksInspectionItem }) {
  const { documents, images, checks, issues, changes, rechecked } = item.details
  return (
    <article className="space-y-2 rounded-xl border bg-background p-3 text-sm leading-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 break-all text-xs text-muted-foreground">项目 {item.itemId}</span>
        <strong className={needsAttention(item) ? 'text-amber-700 dark:text-amber-400' : 'text-emerald-700 dark:text-emerald-400'}>
          {labels[item.status]}
        </strong>
      </div>
      <p>{item.message}</p>
      {issues.length > 0 && <ul className="list-disc pl-5">{issues.map((issue, index) => <li key={index}>{issue}</li>)}</ul>}
      {changes.length > 0 && (
        <div className="rounded-lg bg-muted p-3">
          <p className="font-medium">{rechecked ? '已复验副本 · 保留原件' : '修复记录'}</p>
          {changes.map((change, index) => <p key={index}>{change}</p>)}
        </div>
      )}
      {checks.length > 0 && (
        <details className="text-muted-foreground">
          <summary className="cursor-pointer">文件实测 · {documents} 个文档 · {images} 处图片引用</summary>
          {checks.map((check, index) => <p key={index}>{check}</p>)}
        </details>
      )}
    </article>
  )
}

function Reports({ taskId }: { taskId: string }) {
  const [items, setItems] = useState<BooksInspectionItem[]>([])
  const [loading, setLoading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [onlyProblems, setOnlyProblems] = useState(false)
  useEffect(() => {
    const request = new AbortController()
    setLoading(true)
    setFailed(false)
    getBooksInspection(taskId, request.signal)
      .then(result => { if (!request.signal.aborted) setItems(result) })
      .catch(() => { if (!request.signal.aborted) setFailed(true) })
      .finally(() => { if (!request.signal.aborted) setLoading(false) })
    return () => request.abort()
  }, [taskId, revision])
  const problems = items.filter(needsAttention)
  const visible = onlyProblems ? problems : items
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 text-sm" aria-label="质量详情" aria-busy={loading}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-semibold"><FileCheck2 size={18} />质量详情</h3>
        <Button type="button" variant="outline" size="sm" disabled={loading} onClick={() => setRevision(value => value + 1)}>
          <RefreshCw size={14} />{failed ? '重新加载' : '更新记录'}
        </Button>
      </div>
      {loading ? <p role="status">正在读取检查记录…</p> : failed ? <p role="alert">暂时无法读取检查记录，请稍后重试。</p> : (
        <>
          {items.length > 0 && <label className="flex items-center gap-2">
            <input type="checkbox" checked={onlyProblems} onChange={event => setOnlyProblems(event.target.checked)} />
            只看需处理（{problems.length}）
          </label>}
          {visible.length === 0 && <p role="status">{items.length ? '没有需处理的项目' : '尚无检查记录'}</p>}
          {visible.map(item => <QualityReport key={item.itemId} item={item} />)}
        </>
      )}
    </section>
  )
}

export default function Inspection({ taskId }: { taskId: string }) {
  return <Reports key={taskId} taskId={taskId} />
}
