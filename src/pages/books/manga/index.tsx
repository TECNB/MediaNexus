import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowLeft, BookOpen, CloudDownload, Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { mangaCover, mangaSubscriptions, readManga, saveManga, searchManga } from '@/lib/api/books-manga'
import { cn } from '@/lib/utils'
import type { BooksSourceProps } from '@/types/books'
import type { MangaBook, MangaDetails, MangaVolume } from '@/types/books-manga'
import OnlineManga from './online'
import { quotaWarning } from './quota'

const panel = 'rounded-2xl border bg-card p-4 shadow-sm sm:p-5'
const muted = 'text-sm leading-6 text-muted-foreground'
const groups = { VOLUME: '正卷', CHAPTER: '话包', EXTRA: '番外' }
const stocks = { OWNED: '书架已有', OTHER: '已有其他版本', AMBIGUOUS: '可能重复，待核对', UNKNOWN: '库存不明', MISSING: '书架缺少' }
type Group = MangaVolume['group']

const images = new WeakMap<MangaBook, string>()

function Cover({ book, details, loading }: { book: MangaBook; details?: MangaDetails | null; loading?: boolean }) {
  const container = useRef<HTMLDivElement>(null)
  const [image, setImage] = useState<string | null | undefined>(() => images.get(book))
  const source = book.hasCover ? book : details?.catalog.hasCover ? details.preference.bookId : null
  useEffect(() => {
    if (!source || !container.current || images.has(book)) return
    const controller = new AbortController()
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return
      observer.disconnect()
      mangaCover(source, controller.signal).then(value => {
        if (controller.signal.aborted) return
        if (value) images.set(book, value)
        setImage(value)
      }).catch(() => { if (!controller.signal.aborted) setImage(null) })
    })
    observer.observe(container.current)
    return () => { observer.disconnect(); controller.abort() }
  }, [book, source])
  return <div ref={container} className="grid aspect-[3/4] w-20 shrink-0 place-items-center overflow-hidden rounded-lg bg-muted text-xs text-muted-foreground">
    {image ? <img alt={`${book.title} 原封面`} className="size-full object-contain" src={image}
      onError={() => { images.delete(book); setImage(null) }} />
      : image === undefined && (source || loading) ? <Loader2 aria-label="加载封面" className="animate-spin" />
        : <span><BookOpen aria-hidden className="mx-auto mb-1" />暂无封面</span>}
  </div>
}

function size(volumes: MangaVolume[]) {
  if (!volumes.length) return '—'
  const bytes = volumes.reduce((sum, volume) => sum + (volume.sizeBytes ?? 0), 0)
  if (!bytes) return '暂时未知'
  return `${volumes.some(volume => volume.sizeBytes == null) ? '至少 ' : ''}${(bytes / 1024 ** 2).toFixed(1)} MB`
}

function Subscriptions({ open }: { open: (book: MangaBook) => void }) {
  const [items, setItems] = useState<Awaited<ReturnType<typeof mangaSubscriptions>>>([])
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading')
  const request = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    request.current = controller
    mangaSubscriptions(controller.signal).then(rows => {
      if (!controller.signal.aborted) { setItems(rows); setState('ready') }
    }).catch(() => { if (!controller.signal.aborted) setState('error') })
    return () => request.current?.abort()
  }, [])
  async function stop(bookId: string) {
    const controller = new AbortController()
    request.current = controller
    setState('loading')
    try {
      await saveManga({ bookId, follow: false, autoDownload: false }, controller.signal)
      setItems(items.filter(item => item.bookId !== bookId))
      setState('ready')
    } catch { setState('error') }
  }
  if (state === 'ready' && !items.length) return null
  return <details className={cn(panel, 'text-sm')}>
    <summary className="cursor-pointer font-medium">我的追更与自动下载 · {items.length}</summary>
    {state === 'loading' && <p role="status">正在更新…</p>}
    {state === 'error' && <p role="alert">订阅状态未确认，请刷新后重试。</p>}
    {items.map(item => <div className="mt-3 flex flex-wrap items-center gap-3" key={item.bookId}>
      <Button variant="outline" disabled={state === 'loading'} onClick={() => open({ bookId: item.bookId, title: `KXO · ${item.bookId}` })}>KXO · {item.bookId}</Button>
      <span className="flex-1">{[item.follow && '追更', item.autoDownload && '高清自动下载', item.message].filter(Boolean).join(' · ')}</span>
      <Button variant="ghost" disabled={state === 'loading'} onClick={() => void stop(item.bookId)}>停止订阅</Button>
    </div>)}
  </details>
}

function Picker({ details, onSubmit, onBusy }: BooksSourceProps & {
  details: MangaDetails; onBusy: (value: boolean) => void
}) {
  const { volumes, remainingBytes, automaticEligible } = details.catalog
  const [group, setGroup] = useState<Group>('VOLUME')
  const [selected, setSelected] = useState(() => automaticEligible
    ? volumes.filter(volume => volume.group === 'VOLUME' && volume.stock === 'MISSING').map(volume => volume.itemId) : [])
  const [upgrade, setUpgrade] = useState<MangaVolume | null>(null)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const [preference, setPreference] = useState(details.preference)
  const [message, setMessage] = useState(details.automaticMessage)
  const saving = useRef<AbortController | null>(null)
  useEffect(() => () => saving.current?.abort(), [])
  const visible = volumes.filter(volume => volume.group === group)
  const chosen = upgrade ? [upgrade] : visible.filter(volume => selected.includes(volume.itemId))
  const tooMany = chosen.length > 200
  const warning = quotaWarning(chosen, remainingBytes)

  async function perform(action: (signal: AbortSignal) => Promise<void>, failure: string) {
    if (saving.current) return
    saving.current = new AbortController()
    setPending(true)
    onBusy(true)
    setError('')
    try { await action(saving.current.signal) } catch { setError(failure) } finally {
      saving.current = null
      setPending(false)
      onBusy(false)
    }
  }

  function change(key: 'follow' | 'autoDownload') {
    void perform(async signal => {
      const next = { ...preference, [key]: !preference[key] }
      setPreference(await saveManga(next, signal))
      setMessage('设置已保存，不会补下旧卷。')
    }, '设置未确认，请重新打开作品核对。')
  }

  return <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_19rem]">
    <section className={cn(panel, 'space-y-4')}>
      <div className="flex flex-wrap gap-4 text-sm">
        {(['follow', 'autoDownload'] as const).map(key => <label key={key} className="flex min-h-10 items-center gap-2">
          <input type="checkbox" disabled={pending} checked={preference[key]} onChange={() => change(key)} />
          {key === 'follow' ? '自动追更' : '高清自动下载'}
        </label>)}
      </div>
      <p className={muted} role="status">{message || '只追更不会下载。高清自动下载默认关闭，开启后只补新增正卷。'}</p>
      <div className="flex border-b">{(Object.keys(groups) as Group[]).map(key =>
        <button key={key} type="button" aria-pressed={group === key} disabled={pending}
          onClick={() => { setGroup(key); setUpgrade(null); setError('') }}
          className={cn('flex-1 border-b-2 py-3 text-sm font-medium transition-colors', group === key ? 'border-primary' : 'border-transparent text-muted-foreground')}>{groups[key]}</button>)}</div>
      <p className={muted}>{!automaticEligible ? '书架为空或部分来源未核实，已停止预选和自动下载。请手动勾选可用卷次。'
        : group === 'VOLUME' ? '只预选书架确认缺少的正卷。' : `仅提交本页勾选的${groups[group]}，不包含其他分组。`}</p>
      {visible.some(volume => volume.stock === 'UNKNOWN') && <p role="alert">暂时无法核对库存，未确认的卷不能下载。</p>}
      {!visible.length && <p className={muted}>暂时没有可查看的{groups[group]}。</p>}
      <div className="divide-y">{visible.map(volume => <div key={volume.itemId} className="flex flex-wrap items-center gap-2 py-2 text-sm">
        <label className="flex min-h-11 flex-1 items-center gap-3">
          <input className="size-4" type="checkbox" disabled={pending || !!upgrade || volume.stock !== 'MISSING'}
            checked={chosen.includes(volume)} onChange={event => setSelected(event.target.checked ? [...selected, volume.itemId] : selected.filter(id => id !== volume.itemId))} />
          <span>{volume.label}<span className="block text-xs text-muted-foreground">{stocks[volume.stock]}</span></span>
        </label>
        <span className={muted}>{size([volume])}</span>
        {volume.stock === 'OTHER' && <Button type="button" variant="outline" size="sm" disabled={pending} onClick={() => setUpgrade(upgrade === volume ? null : volume)}>{upgrade === volume ? '取消升级' : '手动升级'}</Button>}
      </div>)}</div>
    </section>
    <aside className={cn(panel, 'space-y-3 text-sm lg:sticky lg:top-20')}>
      <p className="flex justify-between"><strong>已选 {chosen.length} 项</strong>漫画书架</p>
      <p className={muted}>确认后将使用 KXO 下载额度，检查通过后无损 CBZ 入库到 Suwayomi 高清本地书架。</p>
      {warning && <p role="alert">{warning}</p>}
      <p className="flex justify-between">预计大小<span>{size(chosen)}</span></p>
      <p className={muted}>{remainingBytes == null ? '剩余额度未知' : `剩余额度 ${(remainingBytes / 1024 ** 2).toFixed(1)} MB`} · 无损 CBZ</p>
      {upgrade && <p role="alert">仅升级{upgrade.label}。无法保护阅读进度、书签或批注时，将保留原件并停止替换。</p>}
      {tooMany && <p role="alert">每次最多选择 200 项，请分批提交。</p>}
      {error && <p role="alert" className="text-destructive">{error}</p>}
      <Button type="button" className="h-11 w-full" disabled={pending || !chosen.length || tooMany || !!warning}
        onClick={() => void perform(() => onSubmit({ source: 'KXO', itemIds: chosen.map(volume => volume.itemId), replaceExisting: !!upgrade }), '提交未确认，请查看任务记录。')}>
        <CloudDownload size={16} />{upgrade ? '确认升级这一卷' : `下载 ${chosen.length} 项`}
      </Button>
    </aside>
  </div>
}

function KxoManga({ onSubmit }: BooksSourceProps) {
  const [query, setQuery] = useState('')
  const [books, setBooks] = useState<MangaBook[] | null>(null)
  const [active, setActive] = useState<MangaBook | null>(null)
  const [details, setDetails] = useState<MangaDetails | null>(null)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])

  async function load(book: MangaBook | null) {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    setError('')
    setLoading(true)
    setActive(book)
    setDetails(null)
    if (!book) setBooks(null)
    try {
      if (book) {
        const response = await readManga(book, controller.signal)
        if (!controller.signal.aborted) setDetails(response)
      } else {
        const response = await searchManga(query.trim(), controller.signal)
        if (!controller.signal.aborted) setBooks(response.books)
      }
    } catch {
      if (!controller.signal.aborted) setError(book ? '无法确认这部漫画的书号或分卷，请返回找书另选或稍后重试。' : '搜索失败，请检查漫画来源或稍后重试。')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  return <div className="space-y-4">
    {active ? <>
      <Button variant="ghost" disabled={busy} onClick={() => { request.current?.abort(); setActive(null); setError(''); setLoading(false) }}><ArrowLeft size={16} />返回找书</Button>
      <div className="flex items-center gap-4">
        <Cover key={active.bookId ?? active.candidateId} book={active} details={details} loading={loading} />
        <h2 className="text-lg font-semibold">{active.title}</h2>
      </div>
      {details && <Picker details={details} onSubmit={onSubmit} onBusy={setBusy} />}
    </> : <>
      <form className="flex gap-2" onSubmit={event => { event.preventDefault(); if (query.trim() && !loading) void load(null) }}>
        <input type="search" aria-label="漫画名称" placeholder="搜索漫画名或其他译名" className="min-w-0 flex-1 rounded-xl border bg-background px-3 text-sm" maxLength={80} value={query} onChange={event => setQuery(event.target.value)} />
        <Button disabled={!query.trim() || loading}><Search size={16} />搜索</Button>
      </form>
      <Subscriptions open={book => void load(book)} />
      {books && <p className={muted}>{books.length ? `${books.length} 部漫画 · KXO` : '没有找到漫画，试试其他译名。'}</p>}
      <div className="grid gap-3 lg:grid-cols-2">{books?.map(book => <article key={book.bookId ?? book.candidateId} className={cn(panel, 'flex items-center gap-4')}>
        <Cover book={book} />
        <div className="min-w-0 space-y-3"><h3 className="break-words font-semibold">{book.title}</h3>
          <Button variant="outline" size="sm" onClick={() => void load(book)}>查看分卷</Button></div>
      </article>)}</div>
    </>}
    {loading && <p role="status" className={muted}>{active ? '正在核对书架和分卷…' : '正在找书…'}</p>}
    {error && <div role="alert" className="space-x-2 text-sm">{error}<Button variant="outline" size="sm" onClick={() => void load(active)}>重试</Button></div>}
  </div>
}

export default function Manga({ onSubmit, kxoEnabled = true }: BooksSourceProps & { kxoEnabled?: boolean }) {
  const [mode, setMode] = useState<'kxo' | 'online'>(() => (kxoEnabled ? 'kxo' : 'online'))

  return (
    <div className="space-y-4">
      <div role="tablist" aria-label="漫画模式切换" className="inline-flex rounded-xl bg-slate-100 p-1 text-sm">
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'kxo'}
          onClick={() => setMode('kxo')}
          className={cn(
            'rounded-[10px] px-3 py-1.5 text-[13px] font-medium transition-colors',
            mode === 'kxo' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900',
          )}
        >
          高清本地（KXO）
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === 'online'}
          onClick={() => setMode('online')}
          className={cn(
            'rounded-[10px] px-3 py-1.5 text-[13px] font-medium transition-colors',
            mode === 'online' ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900',
          )}
        >
          在线追更（Suwayomi）
        </button>
      </div>

      {mode === 'kxo' ? (
        kxoEnabled ? (
          <KxoManga onSubmit={onSubmit} />
        ) : (
          <p className="rounded-xl bg-slate-50 p-4 text-sm">
            漫画来源（KXO）未启用。<Link className="underline" to="/books/sources">查看来源状态</Link>
          </p>
        )
      ) : (
        <OnlineManga />
      )}
    </div>
  )
}
