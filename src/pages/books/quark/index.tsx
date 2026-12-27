import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronRight, CloudDownload, CloudOff, Folder } from 'lucide-react'

import { SearchBar } from '@/components/resources/search-bar'
import { Button } from '@/components/ui/button'
import { browseQuark } from '@/lib/api/books-quark'
import { isJavaRequestCanceledError } from '@/lib/java-api'
import type { BooksSourceProps } from '@/types/books'
import type { QuarkBook, QuarkFolder, QuarkListing } from '@/types/books-quark'

const panel = 'space-y-3 rounded-[20px] border border-slate-200/80 bg-white p-3.5 shadow-shell sm:p-5'
const muted = 'text-xs leading-5 text-slate-500'
const shelfLabel = { PRESENT: '书架已有', MISSING: '书架缺少', UNKNOWN: '书架待核实' }
const order = new Intl.Collator('zh', { numeric: true })

function formatSize(files: QuarkBook[]) {
  if (files.some(file => file.sizeBytes == null)) return '大小未知'
  const bytes = files.reduce((sum, file) => sum + (file.sizeBytes ?? 0), 0)
  return bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${+(bytes / 1048576).toFixed(2)} MB`
}

function series(files: QuarkBook[]) {
  const groups = new Map<string, QuarkBook[]>()
  for (const file of files) {
    const group = groups.get(file.groupId) ?? []
    group.push(file)
    groups.set(file.groupId, group)
  }
  const rank = (part: string) => ['上卷', '中卷', '下卷'].indexOf(part)
  return Array.from(groups.values(), group => group.sort((left, right) =>
    rank(left.part) - rank(right.part) || order.compare(left.part, right.part)))
}

function BookCard({ files, busy, submit, readOnly }: {
  readOnly: boolean
  files: QuarkBook[]
  busy: boolean
  submit: (ids: string[]) => void
}) {
  const [checked, setChecked] = useState(() => files.filter(file => file.shelf === 'MISSING').map(file => file.id))
  const single = files.length === 1 && files[0].part === '单本'
  const selected = files.filter(file => checked.includes(file.id))
  const present = files.every(file => file.shelf === 'PRESENT')
  return (
    <article className={panel}>
      <h3 className="break-all text-lg font-semibold">{files[0].title}</h3>
      <div className="divide-y border-y">
        {files.map(file => (
          <label key={file.id} className="flex items-center gap-3 py-3">
            {!readOnly && <input type="checkbox" className="h-4 w-4 shrink-0 accent-slate-950"
              checked={checked.includes(file.id)} disabled={busy || file.shelf === 'PRESENT'}
              onChange={event => setChecked(event.target.checked ? [...checked, file.id] : checked.filter(id => id !== file.id))} />}
            <span className="grid h-14 w-10 shrink-0 place-items-center rounded-md bg-slate-100 text-slate-400">
              <BookOpen size={18} aria-label="暂无封面" />
            </span>
            <span className="min-w-0 flex-1 break-all text-sm">
              <b>{file.part} · {formatSize([file])}</b><br />
              <span className={muted}>{file.name}</span>
              {file.shelf === 'UNKNOWN' && <span className="block text-xs leading-5 text-amber-800">{file.shelfReason}</span>}
            </span>
            <span className={muted}>{shelfLabel[file.shelf]}</span>
          </label>
        ))}
      </div>
      {!readOnly && <><p className={muted}>{present ? '已跳过已有文件。' : selected.length
        ? `已选 ${selected.length} 本 · ${formatSize(selected)} · 检查通过后加入书架，不覆盖已有版本。`
        : single ? '勾选文件后提交检查。' : '勾选要导入的卷。只预选已确认缺少的卷。'}</p>
      <Button className="w-full" disabled={busy || !selected.length} onClick={() => submit(selected.map(file => file.id))}>
        <CloudDownload size={16} />{present ? '已在书架' : single ? (selected.length ? '导入' : '请选择文件') : selected.length ? `导入 ${selected.length} 卷` : '请选择卷次'}
      </Button></>}
    </article>
  )
}

export default function QuarkDrive({ onSubmit, readOnly = false }: BooksSourceProps & { readOnly?: boolean }) {
  const [location, setLocation] = useState<{ trail: QuarkFolder[]; query: string }>({ trail: [], query: '' })
  const { trail, query } = location
  const [input, setInput] = useState('')
  const [listing, setListing] = useState<QuarkListing | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const invalid = input.length > 120 || /[/\\:]|pan\.quark\.cn|\.\./i.test(input)

  function navigate(next: QuarkFolder[], search = '') {
    setInput(search)
    setListing(null)
    setFailed(false)
    setLocation({ trail: next, query: search })
  }

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    browseQuark(trail[trail.length - 1]?.id, query, signal).then(value => {
      if (!signal.aborted) setListing(value)
    }).catch(error => {
      if (!signal.aborted && !isJavaRequestCanceledError(error)) setFailed(true)
    })
    return () => controller.abort()
  }, [location, trail, query])

  async function submit(itemIds: string[]) {
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    try {
      await onSubmit({ source: 'QUARK', itemIds })
    } catch {
      return
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  return (
    <div className="space-y-3">
      <section className={panel}>
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-semibold">我的夸克网盘</h2>
          {listing && <span className="text-xs text-emerald-700">已连接</span>}
        </div>
        <SearchBar value={input} onChange={value => {
          setInput(value)
          if (!value && query) navigate(trail)
        }} onSubmit={() => navigate(trail, input.trim())} submitDisabled={invalid || busy}
          placeholder="在当前目录搜索书名或文件名" />
        {invalid && <p role="alert" className={muted}>只搜索自有文件，请输入书名或文件名，不要粘贴分享链接或路径（最多 120 字）。</p>}
        <nav aria-label="网盘目录" className="flex flex-wrap items-center gap-2 break-all text-sm">
          <button onClick={() => navigate([])}>全部文件</button>
          {trail.map((folder, index) => <button key={folder.id} className="flex min-w-0 items-center gap-1 text-left"
            onClick={() => navigate(trail.slice(0, index + 1))}><ChevronRight size={14} />{folder.name}</button>)}
          {query && <Button variant="ghost" size="sm" onClick={() => navigate(trail)}>清空搜索</Button>}
        </nav>
        {listing && <div className="grid gap-2 sm:grid-cols-2">
          {listing.folders.map(folder => <button key={folder.id} onClick={() => navigate([...trail, folder])}
            className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm transition-colors hover:bg-slate-100">
            <Folder size={18} /><span className="min-w-0 flex-1 break-all text-left font-medium">{folder.name}</span><ChevronRight size={15} />
          </button>)}
        </div>}
      </section>
      {failed ? <section className={panel} role="alert"><CloudOff />
        <p>无法读取网盘，请检查权限和连接，或从全部文件重新进入。</p>
        <Button variant="outline" onClick={() => navigate(trail, query)}>重新检查连接</Button>
      </section> : !listing ? <p role="status">{query ? '正在搜索…' : '正在读取网盘…'}</p> : <>
        <p className={muted}>仅搜索当前目录的 EPUB 文件和文件夹。卷次按文件名识别，书架状态按本地书库核对。</p>
        {listing.partial ? <p role="status">仅搜索了部分目录，请进入具体文件夹继续搜索。</p>
          : !listing.files.length && !listing.folders.length && <p role="status">{query ? '没找到文件，试试更短的书名。' : '此目录没有文件夹或 EPUB 文件。'}</p>}
        <div className="grid items-start gap-3.5 lg:grid-cols-2">
          {series(listing.files).map(files => <BookCard key={files[0].groupId} files={files} busy={busy} readOnly={readOnly} submit={submit} />)}
        </div>
      </>}
    </div>
  )
}
