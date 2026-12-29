import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, BookOpen, Check, Loader2, Plus, Search, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  inspectOnlineManga,
  onlineMangaCover,
  onlineMangaSources,
  searchOnlineManga,
  subscribeOnlineManga,
} from '@/lib/api/books-manga'
import { cn } from '@/lib/utils'
import type {
  OnlineMangaInspect,
  OnlineMangaItem,
  OnlineMangaSource,
  OnlineSearchWarning,
} from '@/types/books-manga'
import { formatOnlineQuality, formatOnlineStatus } from './online-helpers'

const panel = 'rounded-2xl border bg-card p-4 shadow-sm sm:p-5'
const muted = 'text-sm leading-6 text-muted-foreground'

const onlineCovers = new Map<number, string>()

function OnlineCover({ mangaId, title, hasCover }: { mangaId: number; title: string; hasCover: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [image, setImage] = useState<string | null | undefined>(() => onlineCovers.get(mangaId))

  useEffect(() => {
    setImage(onlineCovers.get(mangaId))
    if (!hasCover || !container.current || onlineCovers.has(mangaId)) return
    const controller = new AbortController()
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      onlineMangaCover(mangaId, controller.signal)
        .then(value => {
          if (controller.signal.aborted) return
          if (value) onlineCovers.set(mangaId, value)
          setImage(value)
        })
        .catch(() => {
          if (!controller.signal.aborted) setImage(null)
        })
    })
    observer.observe(container.current)
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [mangaId, hasCover])

  return (
    <div
      ref={container}
      className="grid aspect-[3/4] w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-xs text-muted-foreground"
    >
      {image ? (
        <img
          alt={`${title} 原封面`}
          className="size-full object-contain"
          src={image}
          onError={() => {
            onlineCovers.delete(mangaId)
            setImage(null)
          }}
        />
      ) : image === undefined && hasCover ? (
        <Loader2 aria-label="加载封面" className="animate-spin" />
      ) : (
        <span className="text-center">
          <BookOpen aria-hidden className="mx-auto mb-1" />
          暂无封面
        </span>
      )}
    </div>
  )
}

function ShelfBadge({ inLibrary, categories }: { inLibrary: boolean; categories: string[] }) {
  if (inLibrary && categories.includes('在线追更')) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-medium text-emerald-800">
        <Check size={12} />
        已在在线追更
      </span>
    )
  }
  if (inLibrary) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-medium text-sky-800">
        <Check size={12} />
        已在书架
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
      未订阅
    </span>
  )
}

export default function OnlineManga() {
  const [sources, setSources] = useState<OnlineMangaSource[]>([])
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([])
  const [sourcesState, setSourcesState] = useState<'loading' | 'ready' | 'error'>('loading')

  const [query, setQuery] = useState('')
  const [items, setItems] = useState<OnlineMangaItem[] | null>(null)
  const [warnings, setWarnings] = useState<OnlineSearchWarning[]>([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')

  const [active, setActive] = useState<OnlineMangaItem | null>(null)
  const [inspect, setInspect] = useState<OnlineMangaInspect | null>(null)
  const [inspecting, setInspecting] = useState(false)
  const [inspectError, setInspectError] = useState('')

  const [subscribing, setSubscribing] = useState(false)
  const [subscribeError, setSubscribeError] = useState('')

  const searchRef = useRef<AbortController | null>(null)
  const inspectRef = useRef<AbortController | null>(null)
  const subRef = useRef<AbortController | null>(null)

  useEffect(() => {
    const controller = new AbortController()
    setSourcesState('loading')
    onlineMangaSources(controller.signal)
      .then(result => {
        if (controller.signal.aborted) return
        setSources(result.sources)
        setSelectedSourceIds(result.sources.map(source => source.id))
        setSourcesState('ready')
      })
      .catch(() => {
        if (!controller.signal.aborted) setSourcesState('error')
      })
    return () => {
      controller.abort()
      searchRef.current?.abort()
      inspectRef.current?.abort()
      subRef.current?.abort()
    }
  }, [])

  const allSelected = sources.length > 0 && selectedSourceIds.length === sources.length

  function toggleSource(id: string) {
    setSelectedSourceIds(current =>
      current.includes(id) ? current.filter(item => item !== id) : [...current, id],
    )
  }

  function toggleAllSources() {
    setSelectedSourceIds(allSelected ? [] : sources.map(source => source.id))
  }

  async function runSearch() {
    const cleaned = query.trim()
    if (!cleaned || !selectedSourceIds.length || searching) return
    searchRef.current?.abort()
    const controller = new AbortController()
    searchRef.current = controller
    setSearching(true)
    setSearchError('')
    setWarnings([])
    try {
      const response = await searchOnlineManga(cleaned, selectedSourceIds, controller.signal)
      if (!controller.signal.aborted) {
        setItems(response.items)
        setWarnings(response.warnings)
      }
    } catch {
      if (!controller.signal.aborted) {
        setSearchError('在线漫画搜索暂不可用，请检查 Suwayomi 服务状态或稍后重试。')
      }
    } finally {
      if (!controller.signal.aborted) setSearching(false)
    }
  }

  async function openDetail(item: OnlineMangaItem) {
    inspectRef.current?.abort()
    const controller = new AbortController()
    inspectRef.current = controller
    setActive(item)
    setInspect(null)
    setInspectError('')
    setSubscribeError('')
    setInspecting(true)
    try {
      const result = await inspectOnlineManga(item.mangaId, controller.signal)
      if (!controller.signal.aborted) {
        setInspect(result)
        setActive(prev => (prev && prev.mangaId === result.mangaId
          ? { ...prev, inLibrary: result.inLibrary, categories: result.categories }
          : prev))
        setItems(prev => prev?.map(row => (row.mangaId === result.mangaId
          ? { ...row, inLibrary: result.inLibrary, categories: result.categories }
          : row)) ?? null)
      }
    } catch {
      if (!controller.signal.aborted) {
        setInspectError('暂未能获取完整章节信息，你仍可直接订阅或重试。')
      }
    } finally {
      if (!controller.signal.aborted) setInspecting(false)
    }
  }

  async function handleSubscribe(subscribe: boolean) {
    if (!active || subscribing) return
    subRef.current?.abort()
    const controller = new AbortController()
    subRef.current = controller
    setSubscribing(true)
    setSubscribeError('')
    try {
      const result = await subscribeOnlineManga(active.mangaId, subscribe, controller.signal)
      if (!controller.signal.aborted) {
        setActive(prev => (prev ? { ...prev, inLibrary: result.inLibrary, categories: result.categories } : prev))
        setInspect(prev => (prev ? { ...prev, inLibrary: result.inLibrary, categories: result.categories } : prev))
        setItems(prev => prev?.map(row => (row.mangaId === result.mangaId
          ? { ...row, inLibrary: result.inLibrary, categories: result.categories }
          : row)) ?? null)
      }
    } catch {
      if (!controller.signal.aborted) {
        setSubscribeError(subscribe ? '订阅操作未确认，请稍后重试。' : '取消订阅未确认，请稍后重试。')
      }
    } finally {
      if (!controller.signal.aborted) setSubscribing(false)
    }
  }

  if (active) {
    const inLibrary = inspect?.inLibrary ?? active.inLibrary
    const categories = inspect?.categories ?? active.categories

    return (
      <div className="space-y-4">
        <Button
          type="button"
          variant="ghost"
          disabled={subscribing}
          onClick={() => {
            inspectRef.current?.abort()
            setActive(null)
            setInspect(null)
            setInspectError('')
            setSubscribeError('')
            setInspecting(false)
          }}
        >
          <ArrowLeft size={16} />
          返回搜索结果
        </Button>

        <section className={cn(panel, 'space-y-4')}>
          <div className="flex flex-wrap items-start gap-4">
            <OnlineCover mangaId={active.mangaId} title={active.title} hasCover={active.hasCover} />
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="break-words text-lg font-semibold">{inspect?.title || active.title}</h2>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700">
                  {active.sourceName}
                </span>
                <ShelfBadge inLibrary={inLibrary} categories={categories} />
              </div>
              <p className={muted}>
                订阅后将归入 Suwayomi「在线追更」分类，可随时同步到 Aidoku / Komikku 阅读。
              </p>
            </div>
          </div>

          {inspecting && (
            <p role="status" className={cn(muted, 'flex items-center gap-2')}>
              <Loader2 size={15} className="animate-spin" />
              正在查询章节概况与抽检单页画质…
            </p>
          )}

          {inspectError && (
            <div role="alert" className="flex flex-wrap items-center gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
              <span>{inspectError}</span>
              <Button type="button" variant="outline" size="sm" onClick={() => void openDetail(active)}>
                重试查询
              </Button>
            </div>
          )}

          {inspect && (
            <dl className="grid gap-3 rounded-xl bg-muted/40 p-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-muted-foreground">作者</dt>
                <dd className="mt-0.5 font-medium">{inspect.author || '未知'}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">连载状态</dt>
                <dd className="mt-0.5 font-medium">{formatOnlineStatus(inspect.status)}</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">总话数</dt>
                <dd className="mt-0.5 font-medium">{inspect.chapterCount} 话</dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">最新章节</dt>
                <dd className="mt-0.5 break-words font-medium">{inspect.latestChapter || '暂无章节'}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Sparkles size={12} />
                  清晰度与单页体积
                </dt>
                <dd className={cn('mt-0.5 font-medium', !inspect.qualityAvailable && 'text-muted-foreground font-normal')}>
                  {formatOnlineQuality(inspect)}
                </dd>
              </div>
            </dl>
          )}

          {subscribeError && (
            <p role="alert" className="text-sm text-destructive">
              {subscribeError}
            </p>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            {inLibrary ? (
              <Button
                type="button"
                variant="outline"
                disabled={subscribing}
                onClick={() => void handleSubscribe(false)}
              >
                {subscribing && <Loader2 size={15} className="animate-spin" />}
                取消订阅
              </Button>
            ) : (
              <Button
                type="button"
                disabled={subscribing}
                onClick={() => void handleSubscribe(true)}
              >
                {subscribing ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
                订阅到在线追更
              </Button>
            )}
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <section className={cn(panel, 'space-y-3')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-medium">在线漫画源（Suwayomi）</span>
          {sources.length > 0 && (
            <Button type="button" variant="ghost" size="sm" onClick={toggleAllSources}>
              {allSelected ? '清空选择' : '全选来源'}
            </Button>
          )}
        </div>

        {sourcesState === 'loading' && (
          <p role="status" className={muted}>正在读取已安装的中文在线漫画源…</p>
        )}
        {sourcesState === 'error' && (
          <p role="alert" className="text-sm text-destructive">
            无法读取 Suwayomi 在线源列表，请确认服务正常运行后刷新重试。
          </p>
        )}
        {sourcesState === 'ready' && !sources.length && (
          <p className={muted}>当前 Suwayomi 尚未安装可用的在线漫画源。</p>
        )}

        {sources.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {sources.map(source => {
              const checked = selectedSourceIds.includes(source.id)
              return (
                <button
                  key={source.id}
                  type="button"
                  aria-pressed={checked}
                  onClick={() => toggleSource(source.id)}
                  className={cn(
                    'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                    checked
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground',
                  )}
                >
                  {source.displayName}
                </button>
              )
            })}
          </div>
        )}

        <form
          className="flex gap-2"
          onSubmit={event => {
            event.preventDefault()
            void runSearch()
          }}
        >
          <input
            type="search"
            aria-label="在线漫画名称"
            placeholder="搜索在线漫画，如 异人之下 / 一人之下"
            className="min-w-0 flex-1 rounded-xl border bg-background px-3 text-sm"
            maxLength={80}
            value={query}
            onChange={event => setQuery(event.target.value)}
          />
          <Button disabled={!query.trim() || !selectedSourceIds.length || searching}>
            {searching ? <Loader2 size={16} className="animate-spin" /> : <Search size={16} />}
            搜索
          </Button>
        </form>
      </section>

      {searching && (
        <p role="status" className={muted}>正在并发搜索所选在线漫画源…</p>
      )}

      {searchError && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-destructive">
          <span>{searchError}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => void runSearch()}>
            重试
          </Button>
        </div>
      )}

      {warnings.length > 0 && (
        <div role="status" className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>
            部分来源暂未响应（{warnings.map(warning => warning.sourceName).join('、')}），其余来源结果已正常展示。
          </span>
        </div>
      )}

      {items && (
        <p className={muted}>
          {items.length ? `共找到 ${items.length} 部在线漫画` : '所选来源未找到匹配漫画，可尝试其他关键词或切换来源。'}
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {items?.map(item => (
          <article key={`${item.sourceId}-${item.mangaId}`} className={cn(panel, 'flex items-center gap-4')}>
            <OnlineCover mangaId={item.mangaId} title={item.title} hasCover={item.hasCover} />
            <div className="min-w-0 flex-1 space-y-2">
              <button
                type="button"
                className="block w-full break-words text-left font-semibold hover:underline"
                onClick={() => void openDetail(item)}
              >
                {item.title}
              </button>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
                  {item.sourceName}
                </span>
                <ShelfBadge inLibrary={item.inLibrary} categories={item.categories} />
              </div>
              <Button type="button" variant="outline" size="sm" onClick={() => void openDetail(item)}>
                查看章节与画质
              </Button>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
