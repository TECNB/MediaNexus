import { BookOpen, CloudDownload, WifiOff } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { SearchBar } from '@/components/resources/search-bar'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { novelCover, searchNovels } from '@/lib/api/books-novels'
import { cn } from '@/lib/utils'
import type { BooksSourceProps } from '@/types/books'
import type { NovelBook, NovelCatalog, NovelEdition, NovelSource } from '@/types/books-novels'

import { singleNovel } from './permission'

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

function BookCard({ book, busy, onSubmit }: { book: NovelBook; busy: boolean; onSubmit: BooksSourceProps['onSubmit'] }) {
  const [editionId, setEditionId] = useState(book.editions[0].itemId)
  const [replaceExisting, setReplaceExisting] = useState(false)
  const edition = book.editions.find(row => row.itemId === editionId) ?? book.editions[0]
  const recommendation = book.editions.find(row => row.recommended)
  const selection = { source: 'ZLIBRARY' as const, itemIds: [edition.itemId], replaceExisting }
  const canSubmit = singleNovel(selection, true)
  return (
    <section className={panel}>
      <div className="flex items-start gap-4">
        <Cover key={edition.itemId} edition={edition} />
        <div className="min-w-0 space-y-2 break-words">
          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">单本</span>
          <h2 className="text-xl font-semibold">{book.title}</h2>
          <p className="text-sm">{book.author || '作者未提供'}</p>
          <p className={hint}>{edition.language || '语种未标注'} · EPUB</p>
        </div>
      </div>
      <div className="space-y-2">
        <SelectControl native aria-label="选择一个版本" disabled={busy} value={editionId} onChange={event => {
          setEditionId(event.target.value)
          setReplaceExisting(false)
        }}>
          {book.editions.map((row, index) => (
            <option key={row.itemId} value={row.itemId}>{index + 1}. {[row.label, row.language, row.size, row.recommended && '推荐'].filter(Boolean).join(' · ')}</option>
          ))}
        </SelectControl>
        <p className={hint}>{recommendation ? `推荐第 1 版：站点标注${recommendation.claims.join('、')}。` : '站点信息不足以区分优劣，请自行选择。'}优先完本、精校、排版，同等条件优先插画和设定。</p>
        <p className={hint}>当前版本：{edition.label} · {edition.claims.join('、') || '未标注质量'}</p>
      </div>
      <p className={hint}>以上为站点信息，文件尚未实测。获取后检查并发布到 Grimmory 小说书架。</p>
      <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-slate-200/80 bg-slate-50/70 px-3 py-2.5 text-xs leading-5 text-slate-700">
        <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-slate-900" disabled={busy}
          checked={replaceExisting} onChange={event => setReplaceExisting(event.target.checked)} />
        <span>
          <strong className="font-medium text-slate-900">允许替换已有版本或忽略旧任务重下</strong>
          <span className="block text-slate-500">
            {replaceExisting
              ? '已开启：将忽略历史失败/已完成任务记录；若书架已有同书将原子替换为新版本，可能再次消耗 Z-Library 下载额度。'
              : '默认关闭：保留已有版本并拦截重复提交；如遇「已有任务」提示，可勾选此处重新提交或到任务页重下。'}
          </span>
        </span>
      </label>
      <p className={hint}>已选 1 本 · {!edition.size ? '预计大小未知' : `站点标注 ${edition.size}`} · 加入小说书架</p>
      <Button className="h-11 w-full" disabled={busy || !canSubmit} onClick={() => void onSubmit(selection)}>
        <CloudDownload size={16} />{replaceExisting ? '确认替换 / 重新获取此版本' : '获取此版本'}
      </Button>
    </section>
  )
}

function PublicBook({ book }: { book: NovelBook }) {
  return (
    <section className={panel}>
      <div className="flex items-start gap-3">
        <BookOpen aria-hidden className="mt-1 shrink-0 text-slate-400" />
        <div className="min-w-0 space-y-1 break-words">
          <h2 className="text-xl font-semibold">{book.title}</h2>
          <p className={hint}>{book.author || '作者未提供'} · 书目列出 {book.editions.length} 卷</p>
        </div>
      </div>
      <ul className="max-h-80 divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-200 px-3 text-sm">
        {book.editions.map(row => <li key={row.itemId} className="break-words py-3">{row.label}</li>)}
      </ul>
    </section>
  )
}

export default function Novels({ onSubmit, zlibrary, lightNovel }: BooksSourceProps & { zlibrary: boolean; lightNovel: boolean }) {
  const [source, setSource] = useState<NovelSource>(zlibrary ? 'ZLIBRARY' : 'LIGHT_NOVEL')
  const [query, setQuery] = useState('')
  const [catalog, setCatalog] = useState<NovelCatalog>()
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const request = useRef<AbortController | null>(null)
  const submitting = useRef(false)
  useEffect(() => () => request.current?.abort(), [])

  const sourceEnabled = source === 'ZLIBRARY' ? zlibrary : lightNovel

  function reset(value: string) {
    request.current?.abort()
    setLoading(false)
    setCatalog(undefined)
    setQuery(value)
  }

  async function search() {
    if (!sourceEnabled) return
    const controller = new AbortController()
    request.current?.abort()
    request.current = controller
    setCatalog(undefined)
    setLoading(true)
    try {
      const result = await searchNovels(source, query.trim(), controller.signal)
      if (!controller.signal.aborted) setCatalog(result)
    } catch {
      if (!controller.signal.aborted) setCatalog({ available: false, books: [], message: '本次检索未完成，请检查来源登录状态或稍后再试。' })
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
          {(Object.keys(sources) as NovelSource[]).map(key => {
            const enabled = key === 'ZLIBRARY' ? zlibrary : lightNovel
            return (
              <button type="button" key={key} disabled={!enabled} aria-pressed={source === key} onClick={() => {
                if (source !== key) { reset(''); setSource(key) }
              }} className={cn('flex-1 rounded-[10px] px-2 py-2 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-60', source === key ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500')}>
                {sources[key]}{!enabled && '（未启用）'}
              </button>
            )
          })}
        </div>
        <SearchBar value={query} onChange={reset} onSubmit={search} isSubmitting={loading}
          submitDisabled={loading || busy || !sourceEnabled || !query.trim() || query.trim().length > 100}
          placeholder={source === 'LIGHT_NOVEL' ? '书名、作者或书目编号' : '输入小说名或作者'} />
        {source === 'LIGHT_NOVEL' && <p className={hint}>仅浏览公开书目和分卷（周访问榜、月访问榜、周票榜），榜外作品可输入书目编号直查。</p>}
        {source === 'ZLIBRARY' && <p className={hint}>请核对作者、书名和版本。一次获取一个 EPUB 版本，可能消耗来源额度；若提示未登录请通过 SSH 转发 noVNC（127.0.0.1:16087）登录。</p>}
        {query.trim().length > 100 && <p className={hint}>搜索词最多 100 个字符。</p>}
        {catalog?.available && <p role="status" className={hint}>{catalog.message}</p>}
      </fieldset>
      {loading && <p role="status" className={panel}>正在查找书目…</p>}
      {catalog && !catalog.available && <section role="alert" className={panel}>
        <WifiOff size={22} /><h2 className="text-lg font-semibold">{sources[source]} 检索未完成</h2>
        <p className="text-sm text-slate-600">{catalog.message}</p>
        <Button variant="outline" disabled={!sourceEnabled} onClick={search}>重新搜索</Button>
      </section>}
      {catalog?.available && !catalog.books.length && <p role="status" className={panel}>当前范围内没有匹配的书目。{source === 'LIGHT_NOVEL' ? '可试其他译名，或输入书目编号直查。' : '请换个关键词试试。'}</p>}
      <div className="grid items-start gap-3.5 lg:grid-cols-2">
        {catalog?.available && catalog.books.map(book => source === 'LIGHT_NOVEL'
          ? <PublicBook key={book.editions[0].itemId} book={book} />
          : <BookCard key={book.editions[0].itemId} book={book} busy={busy} onSubmit={submit} />)}
      </div>
    </div>
  )
}
