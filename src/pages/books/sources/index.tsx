import { RefreshCw } from 'lucide-react'
import { useEffect, useState } from 'react'

import { card, tones } from '@/components/task-center/execution-format'
import { Button } from '@/components/ui/button'
import { checkBooksSource } from '@/lib/api/books'
import { cn } from '@/lib/utils'
import type { BooksSourceStatus } from '@/types/books'

export const sourceNames = { KXO: 'KXO', ZLIBRARY: 'Z-Library', LIGHT_NOVEL: '轻小说', QUARK: '我的夸克网盘', INSPECTION: '检查与书架' }

function SourceRow({ source }: { source: BooksSourceStatus['source'] }) {
  const [status, setStatus] = useState<BooksSourceStatus>()
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    checkBooksSource(source, controller.signal).then(value => {
      if (!controller.signal.aborted) setStatus(value)
    }).catch(() => {
      if (!controller.signal.aborted) setStatus({ source, available: false, message: '暂时无法确认连接，请稍后重试。' })
    })
    return () => controller.abort()
  }, [source, revision])
  return (
    <div className="flex flex-wrap items-center gap-3 py-4 text-sm" aria-busy={!status}>
      <div className="min-w-40 flex-1 space-y-1">
        <h3 className="font-medium">{sourceNames[source]}</h3>
        <p className="text-xs leading-5 text-slate-500">{status?.message ?? '正在检查连接…'}</p>
      </div>
      <span role="status" className={cn('rounded-full px-2.5 py-1 text-xs font-semibold',
        !status ? tones.neutral : status.available ? tones.ok : tones.warn)}>
        {!status ? '检查中' : status.available ? '可用' : '暂不可用'}
      </span>
      <Button variant="outline" size="icon" aria-label={`重新检查${sourceNames[source]}`} disabled={!status}
        onClick={() => { setStatus(undefined); setRevision(value => value + 1) }}>
        <RefreshCw size={16} className={status ? '' : 'motion-safe:animate-spin'} />
      </Button>
    </div>
  )
}

export default function Sources() {
  return (
    <section className={cn(card, 'px-4 pb-1 pt-5 sm:px-5')}>
      <h2 className="font-semibold">来源与书架</h2>
      <div className="divide-y divide-slate-100">
        {(Object.keys(sourceNames) as BooksSourceStatus['source'][]).map(source => <SourceRow key={source} source={source} />)}
      </div>
    </section>
  )
}
