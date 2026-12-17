import { useLocation } from 'react-router-dom'
import { Film, Search } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { libraryPage, manualSelection, poster } from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { LibraryPage, Work } from '@/types/local-subtitles'
import { SubtitleDetails } from './subtitle-details'
import { card, categories } from './presentation'

function Cover({ work, large = false }: { work: Work; large?: boolean }) {
  const [image, setImage] = useState('')
  useEffect(() => {
    if (!work.poster) return
    const controller = new AbortController()
    let url = ''
    poster(work, controller.signal)
      .then((blob) => {
        if (controller.signal.aborted || !blob.type.startsWith('image/')) return
        url = URL.createObjectURL(blob)
        setImage(url)
      })
      .catch(() => {
        /* 没有可用封面时保留片名和图标 */
      })
    return () => {
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [work])
  const style = cn(
    'grid aspect-[2/3] shrink-0 place-items-center bg-slate-100 object-cover shadow-sm',
    large ? 'w-[84px] rounded-xl sm:w-28 xl:w-32' : 'w-9 rounded-md lg:w-11 xl:w-[50px]',
  )
  return image ? (
    <img className={style} src={image} alt={large ? work.title + '封面' : ''} />
  ) : (
    <span className={style}>
      <Film className="w-5 text-slate-400" />
    </span>
  )
}

export function SubtitleManagePage() {
  const { search } = useLocation()
  return <SubtitleLibrary key={search} params={new URLSearchParams(search)} />
}

function SubtitleLibrary({ params }: { params: URLSearchParams }) {
  const [type, setType] = useState(params.get('type') || 'all')
  const [query, setQuery] = useState(params.get('q') || params.get('fallback') || '')
  const [workId, setWorkId] = useState(params.get('work') || undefined)
  const [manual, setManual] = useState(() => {
    const kind = params.get('kind')
    const task = params.get('task')
    return kind && task ? { kind, task } : undefined
  })
  const [matchedId, setMatchedId] = useState('')
  const [page, setPage] = useState(1)
  const [retry, setRetry] = useState(0)
  const [data, setData] = useState<LibraryPage>()
  const [selected, setSelected] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setBusy(true)
    setError('')
    const timer = window.setTimeout(
      async () => {
        try {
          const target = manual && page === 1
            ? await manualSelection(manual.kind, manual.task, type, controller.signal)
            : undefined
          const next = target?.page ?? await libraryPage(type, query.trim(), page, controller.signal, manual ? undefined : workId)
          if (controller.signal.aborted) return
          setData(next)
          setMatchedId(target?.workId ?? '')
          if (manual) setSelected(target?.workId ?? '')
          else setSelected((id) => (next.items.some((w) => w.id === id) ? id : (next.items[0]?.id ?? '')))
          list.current?.scrollTo(0, 0)
        } catch (err) {
          if (!controller.signal.aborted) {
            setData(undefined)
            setError(getJavaErrorMessage(err) || '媒体库加载失败')
          }
        } finally {
          if (!controller.signal.aborted) setBusy(false)
        }
      },
      query && !manual ? 280 : 0,
    )
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [type, query, page, retry, workId, manual])

  useEffect(() => {
    const box = list.current
    const match = box?.querySelector<HTMLElement>('[aria-current="true"]')
    if (!box || !match) return
    const row = match.getBoundingClientRect()
    const area = box.getBoundingClientRect()
    if (row.top < area.top || row.bottom > area.bottom) box.scrollTop += row.top - area.top - 2
    if (row.left < area.left || row.right > area.right) box.scrollLeft += row.left - area.left - 2
  }, [data, selected])

  const matched = manual && matchedId ? data?.items.find((item) => item.id === matchedId) : undefined
  function clearTarget() {
    setManual(undefined)
    setMatchedId('')
    setWorkId(undefined)
  }

  const work = data?.items.find((w) => w.id === selected)
  const pages = Math.ceil((data?.total ?? 0) / 24)
  return (
    <PageContainer title="字幕管理" description="选择影片或整季，查看、补充和管理字幕。">
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(222px,27%)_minmax(0,1fr)]">
        <aside
          aria-label="媒体库"
          className={cn(
            card,
            'grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3 p-3 lg:block xl:p-4',
          )}
        >
          <div className="flex items-center justify-between gap-2 lg:mb-3">
            <h2 className="font-semibold">媒体库</h2>
            <span className="text-xs text-slate-500" aria-live="polite">
              {busy ? '加载中…' : data && data.total + ' 部'}
            </span>
          </div>
          <div
            role="group"
            aria-label="媒体库分类"
            className="col-span-2 row-start-2 grid grid-cols-[1fr_1fr_1.3fr_1fr] rounded-xl bg-slate-100 p-1 lg:mb-3"
          >
            {Object.entries(categories).map(([value, name]) => (
              <button
                key={value}
                aria-pressed={type === value}
                onClick={() => {
                  setQuery(matched?.title ?? query)
                  clearTarget()
                  setType(value)
                  setPage(1)
                }}
                className={cn(
                  'rounded-lg py-2 text-xs font-medium xl:text-sm',
                  type === value
                    ? 'bg-white text-slate-950 shadow-sm'
                    : 'text-slate-500 hover:text-slate-900',
                )}
              >
                {name}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 focus-within:ring-2 focus-within:ring-slate-300">
            <Search className="size-4 shrink-0 text-slate-400" />
            <input
              type="search"
              aria-label="搜索片名或年份"
              placeholder="搜索片名或年份"
              value={manual && busy ? '' : matched?.title ?? query}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none"
              onChange={(e) => {
                clearTarget()
                setQuery(e.target.value)
                setPage(1)
              }}
            />
          </label>
          <div
            ref={list}
            aria-busy={busy}
            className={cn(
              'col-span-2 flex gap-1.5 overflow-auto p-0.5 lg:mt-3 lg:max-h-[540px] lg:flex-col',
              busy && 'opacity-50',
            )}
          >
            {data?.items.map((item) => (
              <button
                key={item.id}
                disabled={busy}
                aria-current={item.id === selected}
                onClick={() => setSelected(item.id)}
                className={cn(
                  'flex w-40 shrink-0 items-center gap-2 rounded-xl border p-1.5 text-left lg:w-full lg:p-2 xl:gap-3',
                  item.id === selected
                    ? 'border-blue-200 bg-blue-50 text-blue-700'
                    : 'border-transparent hover:bg-slate-50',
                )}
              >
                <Cover work={item} />
                <span className="min-w-0">
                  <strong
                    className="block truncate text-[13px] font-semibold xl:text-sm"
                    title={item.title}
                  >
                    {item.title}
                  </strong>
                  <span className="mt-1 block text-xs text-slate-500">
                    {[item.year, categories[item.library]].filter(Boolean).join(' · ')}
                  </span>
                  {item.source && (
                    <span className="mt-1 block truncate text-[11px] text-slate-500" title={item.source}>
                      {item.source}
                    </span>
                  )}
                </span>
              </button>
            ))}
          </div>
          {pages > 1 && (
            <div className="col-span-2 flex items-center justify-between text-xs lg:mt-3">
              <Button
                size="sm"
                variant="outline"
                disabled={page <= 1 || busy}
                onClick={() => setPage(page - 1)}
              >
                上一页
              </Button>
              {page} / {pages}
              <Button
                size="sm"
                variant="outline"
                disabled={page >= pages || busy}
                onClick={() => setPage(page + 1)}
              >
                下一页
              </Button>
            </div>
          )}
        </aside>
        {work && data ? (
          <div className={cn('min-w-0', busy && 'hidden')}>
            <SubtitleDetails
              key={work.id}
              initialSeason={work.id === (manual ? matchedId : workId) ? params.get('season') ?? '' : ''}
              work={work}
              canEdit={data.canEdit}
              cover={<Cover work={work} large />}
            />
          </div>
        ) : (
          <div className={cn(card, 'space-y-3 p-10 text-center text-sm text-slate-500')}>
            <p>{busy ? '正在读取媒体库…' : error || (data?.items.length ? '请选择要配对的作品' : '没有匹配的作品')}</p>
            {error ? (
              <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
                重试
              </Button>
            ) : (
              !busy &&
              query && (
                <Button variant="outline" onClick={() => { clearTarget(); setQuery(''); setPage(1) }}>
                  清空搜索
                </Button>
              )
            )}
          </div>
        )}
      </div>
    </PageContainer>
  )
}
