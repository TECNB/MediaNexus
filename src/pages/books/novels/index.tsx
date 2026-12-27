import { BookOpen, CloudDownload, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { SearchBar } from '@/components/resources/search-bar'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { booksBrowserSources } from '@/lib/api/books'
import { novelCover, searchNovels } from '@/lib/api/books-novels'
import { cn } from '@/lib/utils'
import type { BooksSourceProps } from '@/types/books'
import type { NovelBook, NovelCatalog, NovelEdition, NovelSource } from '@/types/books-novels'

const panel = 'min-w-0 space-y-4 rounded-[22px] border border-slate-200/70 bg-white p-4 shadow-shell sm:p-5'
const hint = 'text-xs leading-5 text-slate-500'
const sources = { ZLIBRARY: 'Z-Library', LIGHT_NOVEL: '轻小说' } as const

function Cover({ edition, small }: { edition: NovelEdition; small?: boolean }) {
  const [image, setImage] = useState<string | null>(null)
  useEffect(() => {
    if (!edition.hasCover) return
    const controller = new AbortController()
    novelCover(edition.itemId, controller.signal).then(value => {
      if (!controller.signal.aborted) setImage(value)
    }).catch(() => {})
    return () => controller.abort()
  }, [edition])
  const style = cn('aspect-[2/3] shrink-0 bg-slate-100 object-contain', small ? 'w-10 rounded-md' : 'w-[104px] rounded-[15px] sm:w-[142px]')
  return image ? <img className={style} src={image} alt={`${edition.label} 原封面`} onError={() => setImage(null)} /> : (
    <div className={cn(style, 'flex flex-col items-center justify-center gap-2 text-xs text-slate-500')}>
      <BookOpen aria-hidden size={small ? 16 : 24} />{!small && '暂无封面'}
    </div>
  )
}

interface CardProps extends BooksSourceProps {
  book: NovelBook
  source: NovelSource
  busy: boolean
}

function BookCard({ book, source, busy, onSubmit }: CardProps) {
  const series = source === 'LIGHT_NOVEL'
  const [editionId, setEditionId] = useState(book.editions[0].itemId)
  const [volumes, setVolumes] = useState<string[]>([])
  const [replace, setReplace] = useState(false)
  const edition = book.editions.find(row => row.itemId === editionId) ?? book.editions[0]
  const choice = series ? book.editions.filter(row => volumes.includes(row.itemId)) : [edition]
  const cover = choice[0] ?? edition
  const recommendation = book.editions.find(row => row.recommended)
  return (
    <section className={panel}>
      <div className="flex items-start gap-4">
        <Cover key={cover.itemId} edition={cover} />
        <div className="min-w-0 space-y-2 break-words">
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">{series ? '分卷' : '单本'}</span>
          <h2 className="text-xl font-semibold">{book.title}</h2>
          <p className="text-sm">{book.author || '作者未提供'}</p>
          <p className={hint}>{series ? `共 ${book.editions.length} 卷 · 库存未核实` : edition.language || '语种未标注'} · EPUB</p>
        </div>
      </div>
      {series ? (
        <fieldset disabled={busy} className="max-h-80 space-y-2 overflow-auto">
          <legend className={hint}>请选择要获取的卷</legend>
          {book.editions.map(row => (
            <label key={row.itemId} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-2 text-sm transition-colors hover:bg-slate-50">
              <input type="checkbox" checked={volumes.includes(row.itemId)} onChange={event => {
                setVolumes(event.target.checked ? [...volumes, row.itemId] : volumes.filter(id => id !== row.itemId))
                setReplace(false)
              }} />
              <Cover small edition={row} />{row.label}
            </label>
          ))}
        </fieldset>
      ) : (
        <div className="space-y-2">
          <SelectControl native aria-label="选择一个版本" disabled={busy} value={editionId} onChange={event => {
            setEditionId(event.target.value)
            setReplace(false)
          }}>
            {book.editions.map((row, index) => (
              <option key={row.itemId} value={row.itemId}>{index + 1}. {[row.label, row.language, row.size, row.recommended && '推荐'].filter(Boolean).join(' · ')}</option>
            ))}
          </SelectControl>
          <p className={hint}>{recommendation ? `推荐第 1 版：站点标注${recommendation.claims.join('、')}。` : '站点信息不足以区分优劣，请自行选择。'}优先完本、精校、排版，同等条件优先插画和设定。</p>
          <p className={hint}>当前版本：{edition.label} · {edition.claims.join('、') || '未标注质量'}</p>
        </div>
      )}
      <p className={hint}>以上为站点信息，文件尚未实测。获取后再检查目录和内容，重号不等于缺章。</p>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" disabled={busy || !choice.length} checked={replace} onChange={event => setReplace(event.target.checked)} />
        尝试升级已有版本
      </label>
      <p className={hint}>{replace ? '无法保护进度、书签或批注时停止替换。' : '保留已有版本。'}{series ? `已选 ${choice.length} 卷` : '已选 1 本'} · {series || !edition.size ? '预计大小未知' : `站点标注 ${edition.size}`} · 加入小说书架</p>
      <Button className="h-11 w-full" disabled={busy || !choice.length} onClick={() => void onSubmit({
        source, itemIds: choice.map(row => row.itemId), replaceExisting: replace,
      })}>
        <CloudDownload size={16} />获取{series ? ` ${choice.length} 卷` : '此版本'}
      </Button>
    </section>
  )
}

function PublicBook({ book, source }: { book: NovelBook; source: NovelSource }) {
  return (
    <section className={panel}>
      <div className="flex items-start gap-3">
        <BookOpen aria-hidden className="mt-1 shrink-0 text-slate-400" />
        <div className="min-w-0 space-y-1 break-words">
          <h2 className="text-xl font-semibold">{book.title}</h2>
          <p className={hint}>{book.author || '作者未提供'} · {source === 'ZLIBRARY' ? `${book.editions.length} 个 EPUB 版本` : `书目列出 ${book.editions.length} 卷`}</p>
        </div>
      </div>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 px-3 text-sm">
        {book.editions.map(row => <li key={row.itemId} className="break-words py-3">{row.label}
          {source === 'ZLIBRARY' && <p className={hint}>{[row.language, row.size, ...row.claims].filter(Boolean).join(' · ')}</p>}
        </li>)}
      </ul>
    </section>
  )
}

export default function Novels({ onSubmit, readOnly, zlibrary }: BooksSourceProps & { readOnly: boolean; zlibrary: boolean }) {
  const [source, setSource] = useState<NovelSource>(readOnly ? 'LIGHT_NOVEL' : 'ZLIBRARY')
  const [query, setQuery] = useState('')
  const [catalog, setCatalog] = useState<NovelCatalog>()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [enabled, setEnabled] = useState(zlibrary)
  const [checking, setChecking] = useState(false)
  const [notice, setNotice] = useState('')
  const availability = useRef<AbortController | null>(null)
  const request = useRef<AbortController | null>(null)
  const submitting = useRef(false)
  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    setEnabled(zlibrary)
    setChecking(false)
    setNotice('')
    return () => availability.current?.abort()
  }, [zlibrary, readOnly])

  const blocked = readOnly && !enabled
  useEffect(() => {
    if (blocked && source === 'ZLIBRARY') {
      reset('')
      setSource('LIGHT_NOVEL')
    }
  }, [blocked, source])

  async function checkAccess() {
    if (checking) return
    const controller = new AbortController()
    availability.current?.abort()
    availability.current = controller
    setChecking(true)
    setNotice('')
    try {
      const list = await booksBrowserSources(controller.signal)
      if (controller.signal.aborted) return
      const open = list.includes('ZLIBRARY')
      setEnabled(open)
      setNotice(open ? 'Z-Library 检索入口已开放，实际可用性以检索结果为准。' : 'Z-Library 检索入口尚未开放。')
    } catch {
      if (!controller.signal.aborted) setNotice('未能确认 Z-Library 开放状态，请稍后再检查。')
    } finally {
      if (!controller.signal.aborted) setChecking(false)
    }
  }

  function reset(value: string) {
    request.current?.abort()
    setLoading(false)
    setCatalog(undefined)
    setQuery(value)
  }

  async function search() {
    if (source === 'ZLIBRARY' && (blocked || checking)) return
    setNotice('')
    const controller = new AbortController()
    request.current?.abort()
    request.current = controller
    setCatalog(undefined)
    setLoading(true)
    try {
      const result = await searchNovels(source, query.trim(), controller.signal)
      if (!controller.signal.aborted) setCatalog(result)
    } catch {
      if (!controller.signal.aborted) setCatalog({ available: false, books: [], message: '本次检索未完成，请稍后再试。' })
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const submit: BooksSourceProps['onSubmit'] = async selection => {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    try {
      await onSubmit(selection)
    } catch {
      return
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <fieldset disabled={busy} className={panel}>
        <div className="flex gap-1 rounded-xl bg-slate-100 p-1">
          {(Object.keys(sources) as NovelSource[]).map(key => (
            <button type="button" key={key} disabled={key === 'ZLIBRARY' && blocked} aria-pressed={source === key} onClick={() => {
              if (source !== key) { reset(''); setNotice(''); setSource(key) }
            }} className={cn('flex-1 rounded-[10px] px-2 py-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60', source === key ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500')}>
              {sources[key]}{key === 'ZLIBRARY' && blocked && '（暂不可用）'}
            </button>
          ))}
        </div>
        {readOnly && (blocked || (source === 'ZLIBRARY' && catalog?.available === false)) && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className={hint}>轻小说可独立查询。查看状态不会启动或重连服务，也不会发起搜索。</p>
            <Button type="button" variant="outline" size="sm" disabled={checking} onClick={checkAccess}>
              {checking ? '正在查询…' : '查看 Z-Library 开放状态'}
            </Button>
          </div>
        )}
        {notice && <p role="status" className={hint}>{notice}</p>}
        <SearchBar value={query} onChange={reset} onSubmit={search} isSubmitting={loading}
          submitDisabled={loading || busy || (source === 'ZLIBRARY' && (blocked || checking)) || !query.trim() || query.trim().length > 100}
          placeholder={source === 'LIGHT_NOVEL' ? '书名、作者或书目编号' : '输入小说名或作者'} />
        {readOnly && source === 'LIGHT_NOVEL' && <p className={hint}>仅浏览公开书目和分卷。书名、作者只查周访问榜、月访问榜和周票榜，不是全站搜索。输入书目编号可直接查询，不依赖榜单。</p>}
        {readOnly && source === 'ZLIBRARY' && <p className={hint}>使用专属浏览器检索 EPUB 版本，不开放下载。</p>}
        {!readOnly && source === 'LIGHT_NOVEL' && !catalog?.available && <p className={hint}>查本站已核实书目、周访问榜、月访问榜和周票榜，不含全站。榜外作品可输入书目编号直查。</p>}
        {query.trim().length > 100 && <p className={hint}>搜索词最多 100 个字符。</p>}
        {catalog?.available && <p role="status" className={hint}>{catalog.message}</p>}
      </fieldset>
      {loading && <p role="status" className={panel}>正在查找书目…</p>}
      {catalog && !catalog.available && <section role="alert" className={panel}>
        <WifiOff size={22} /><h2 className="text-lg font-semibold">{sources[source]} 检索未完成</h2>
        <p className="text-sm text-slate-600">{catalog.message}</p>
        <Button variant="outline" disabled={source === 'ZLIBRARY' && (blocked || checking)} onClick={search}>重新搜索</Button>
      </section>}
      {catalog?.available && !catalog.books.length && <p role="status" className={panel}>当前范围内没有匹配的书目。{source === 'LIGHT_NOVEL' ? '可试其他译名，或输入书目编号直查。' : '请换个关键词试试。'}</p>}
      <div className="grid items-start gap-3.5 lg:grid-cols-2">
        {catalog?.available && catalog.books.map(book => readOnly
          ? <PublicBook key={book.editions[0].itemId} book={book} source={source} />
          : <BookCard key={book.editions[0].itemId} book={book} source={source} busy={busy} onSubmit={submit} />)}
      </div>
    </div>
  )
}
