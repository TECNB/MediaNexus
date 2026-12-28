import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'

import { PageContainer } from '@/components/layout/page-container'
import { booksBrowserSources, booksReadOnly, manualMangaEnabled, submitBooks } from '@/lib/api/books'
import { getJavaErrorMessage } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { BooksSelection } from '@/types/books'

import Manga from './manga'
import Novels from './novels'
import Quark from './quark'
import Sources from './sources'
import Tasks from './tasks'

const tabs = { manga: '漫画', novels: '小说', quark: '夸克', tasks: '任务', sources: '来源' }

export function BooksPage() {
  const { section, taskId } = useParams()
  const [readOnly, setReadOnly] = useState<boolean>()
  const [browsers, setBrowsers] = useState<string[]>([])
  const [manualManga, setManualManga] = useState(false)
  const active = taskId ? 'tasks' : section ?? (readOnly ? 'quark' : 'manga')
  const navigate = useNavigate()
  const request = useRef<AbortController>()
  const last = useRef<{ fingerprint: string; key: string }>()
  const [error, setError] = useState('')
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    booksReadOnly(controller.signal).then(value => {
      if (!controller.signal.aborted) setReadOnly(value)
      if (value && !controller.signal.aborted) {
        void booksBrowserSources(controller.signal).then(sources => {
          if (controller.signal.aborted) return
          setBrowsers(sources)
          if (sources.includes('KXO')) return manualMangaEnabled(controller.signal).then(enabled => {
            if (!controller.signal.aborted) setManualManga(enabled)
          })
        }).catch(() => undefined)
      }
    }).catch(() => {
      if (!controller.signal.aborted) setReadOnly(true)
    })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    setError('')
    setPending(false)
    return () => {
      request.current?.abort()
      request.current = undefined
    }
  }, [active, taskId])

  async function submit(selection: BooksSelection) {
    if (readOnly !== false && !(manualManga && selection.source === 'KXO' && !selection.replaceExisting)) throw new Error('书库当前只读')
    if (request.current) throw new Error('正在提交，请稍候')
    const controller = new AbortController()
    request.current = controller
    setPending(true)
    setError('')
    try {
      const fingerprint = JSON.stringify([selection.source, selection.itemIds, !!selection.replaceExisting])
      if (last.current?.fingerprint !== fingerprint) last.current = { fingerprint, key: crypto.randomUUID() }
      const task = await submitBooks(selection, last.current.key, controller.signal)
      if (!controller.signal.aborted) {
        last.current = undefined
        navigate(`/books/tasks/${task.taskId}`)
      }
    } catch (failure) {
      const message = getJavaErrorMessage(failure)
      if (!controller.signal.aborted) setError(message && /[\u4e00-\u9fff]/.test(message)
        ? message : '提交结果尚未确认。请先查看任务，或用原选择重试。')
      throw failure
    } finally {
      if (request.current === controller) {
        request.current = undefined
        setPending(false)
      }
    }
  }

  if (!Object.keys(tabs).includes(active)) return <Navigate to="/books" replace />
  if (readOnly === undefined) return <p role="status" className="p-4 text-sm">正在确认书库权限…</p>
  return (
    <PageContainer title={taskId ? '入库任务详情' : '书库管理'}
      description={manualManga ? '仅支持手动下载漫画缺卷。其他来源只读，未开放订阅或替换。'
        : readOnly ? '只读模式 · 可查已接入的书目和自己的夸克网盘。下载、订阅和入库尚未开放。'
        : taskId ? '逐项检查与保存，书架确认可见后才算入库。' : '选择漫画、小说或自己的网盘文件，查看每一本书的入库进度。'}>
      <nav aria-label="书库管理" className="flex gap-1 rounded-xl bg-slate-100 p-1 text-sm">
        {Object.entries(tabs).map(([key, label]) => (
          <Link key={key} to={`/books/${key}`} aria-current={active === key ? 'page' : undefined}
            className={cn('flex-1 whitespace-nowrap rounded-[10px] px-1 py-2.5 text-center text-[13px] font-medium transition-colors',
              active === key ? 'bg-white text-slate-950 shadow-sm' : 'text-slate-500 hover:text-slate-900')}>
            {label}
          </Link>
        ))}
      </nav>
      {error && <div role="alert" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        {error} <Link className="underline" to="/books/tasks">查看任务</Link>
      </div>}
      {pending && <p role="status" className="text-sm text-slate-600">正在核对选择和已有版本…</p>}
      {readOnly && !browsers.includes('KXO') && active === 'manga' && <p className="rounded-xl bg-slate-50 p-4 text-sm">
        专用浏览器尚未接入，当前来源不可用。<Link className="underline" to="/books/sources">查看来源状态</Link>
      </p>}
      {(!readOnly || browsers.includes('KXO')) && active === 'manga' && <Manga readOnly={readOnly} manualManga={manualManga} onSubmit={submit} />}
      {active === 'novels' && <Novels readOnly={readOnly} zlibrary={browsers.includes('ZLIBRARY')} onSubmit={submit} />}
      {active === 'quark' && <Quark readOnly={readOnly} onSubmit={submit} />}
      {active === 'tasks' && <Tasks key={taskId ?? 'recent'} taskId={taskId} readOnly={readOnly} manualManga={manualManga} />}
      {active === 'sources' && <Sources />}
    </PageContainer>
  )
}
