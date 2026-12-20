import { useEffect, useRef, useState, type ReactNode } from 'react'
import { LoaderCircle, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { removeBatch } from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { Video, Work } from '@/types/local-subtitles'
import { cn } from '@/lib/utils'
import { episodeCode, languages, label } from './presentation'
import { useSubtitleSearch } from './use-subtitle-search'
import { TargetPreview } from './target-preview'

type Props = {
  work: Work
  video: Video
  group: Video[]
  close: () => void
  done: (text: string) => void
}

function Shell({
  work,
  video,
  close,
  busy,
  title,
  children,
}: Props & { busy: boolean; title: string; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => element.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="batch-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      className="fixed inset-0 m-auto h-[100dvh] max-h-[100dvh] w-full max-w-full overflow-hidden bg-white p-0 text-sm text-slate-900 shadow-xl backdrop:bg-slate-900/40 md:h-[min(86dvh,780px)] md:w-[min(96vw,1024px)] md:rounded-2xl"
    >
      <div className="flex h-full flex-col">
        <header className="flex items-center justify-between gap-3 border-b p-4">
          <div className="min-w-0">
            <h2 id="batch-title" className="text-lg font-semibold">
              {title}
            </h2>
            <p className="mt-1 break-all text-xs text-slate-500">
              {[
                work.title,
                work.source,
                work.library === 'movies' ? video.name : '第 ' + video.season + ' 季',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          </div>
          <Button variant="ghost" size="icon" aria-label="关闭" disabled={busy} onClick={close}>
            <X className="size-5" />
          </Button>
        </header>
        {children}
      </div>
    </dialog>
  )
}

export function BatchDelete(props: Props) {
  const { work, video, group, done, close } = props
  const [language, setLanguage] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [review, setReview] = useState(false)
  const [busy, setBusy] = useState(false)
  const rows = group.flatMap((v) => v.files.map((file) => ({ v, file })))
  const originals = new Set(rows.filter(({ file }) => picked.includes(file.id)).map(({ file }) => file.path)).size
  const visible = rows.filter(({ file }) =>
    review ? picked.includes(file.id) : !language || file.language === language,
  )
  async function submit() {
    if (!review || busy || !picked.length) return
    setBusy(true)
    try {
      const result = await removeBatch(work, video.id, picked)
      done(['已删除 ' + result.completed + ' 份外挂字幕', ...result.warnings].join('。'))
    } catch (err) {
      done((getJavaErrorMessage(err) || '删除结果未确认') + '。已请求刷新，请核对文件后再操作。')
    }
  }
  return (
    <Shell {...props} busy={busy} title={review ? '确认删除外挂字幕？' : '批量删除外挂字幕'}>
      <div className="space-y-3 p-4">
        {review ? (
          <p role="alert" className="rounded-xl bg-rose-50 p-3 text-rose-800">
            将永久删除以下 {originals} 份外挂字幕，无法撤销。视频和内封字幕不受影响。
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <SelectControl
              native
              className="w-36"
              aria-label="筛选删除语言"
              value={language}
              onChange={(e) => {
                setLanguage(e.target.value)
                setPicked([])
              }}
            >
              <option value="">全部语言</option>
              {[...new Set(rows.map((r) => r.file.language))].map((l) => (
                <option key={l} value={l}>
                  {languages[l] ?? l}
                </option>
              ))}
            </SelectControl>
            <Button
              size="sm"
              variant="outline"
              onClick={() => setPicked(visible.map((r) => r.file.id))}
            >
              全选 {new Set(visible.map(({ file }) => file.path)).size} 份
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPicked([])}>
              清空
            </Button>
          </div>
        )}
      </div>
      <div className="min-h-0 flex-1 divide-y overflow-auto px-4">
        {visible.map(({ v, file }) => (
          <label key={file.id} className="flex items-center gap-3 py-3">
            {!review && (
              <input
                type="checkbox"
                className="size-4 shrink-0"
                checked={picked.includes(file.id)}
                onChange={(e) => {
                  const ids = rows.filter((r) => r.file.path === file.path).map((r) => r.file.id)
                  setPicked(e.target.checked ? [...picked, ...ids] : picked.filter((id) => !ids.includes(id)))
                }}
              />
            )}
            <span className="break-all">
              {rows.some((r) => r.file.id !== file.id && r.file.path === file.path)
                ? '共享 · ' + v.name
                : work.library !== 'movies' && episodeCode(v)} {label(file)} ·{' '}
              {file.format.toUpperCase()}
              <span className="block text-xs text-slate-500">{file.path}</span>
            </span>
          </label>
        ))}
      </div>
      <footer className="flex justify-end gap-2 border-t p-4">
        <Button variant="outline" disabled={busy} onClick={review ? () => setReview(false) : close}>
          {review ? '返回修改' : '取消'}
        </Button>
        <Button
          className="bg-rose-700 hover:bg-rose-800"
          disabled={busy || !picked.length}
          onClick={review ? submit : () => setReview(true)}
        >
          {busy ? '删除中…' : review ? '确认永久删除' : '核对删除范围'} {originals} 份
        </Button>
      </footer>
    </Shell>
  )
}

export function TargetedDialog(props: Props & { canEdit: boolean }) {
  const { work, video } = props
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [activeTitle, setActiveTitle] = useState('')
  const {
    provider,
    sources,
    source,
    fallbackReason,
    progress,
    skippedFormats,
    fetchSource,
    error,
    plan,
    retryable,
  } = useSubtitleSearch(work, video)
  return (
    <Shell {...props} title="定向补充" busy={busy}>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
        {(['assrt', 'subhd'] as const).map((site) => (
          <Button
            key={site}
            size="sm"
            variant={provider === site ? 'default' : 'outline'}
            aria-pressed={provider === site}
            disabled={busy || provider === site}
            onClick={() => {
              setExpanded(false)
              void fetchSource(site)
            }}
          >
            {site === 'assrt' ? '伪射手' : 'SubHD'}
          </Button>
        ))}
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || !!progress}
          onClick={() => {
            setExpanded(false)
            void fetchSource(provider)
          }}
        >
          重新搜索
        </Button>
        {provider === 'assrt' && (
          <a
            className="text-xs text-slate-500 underline"
            href="https://assrt.net/"
            target="_blank"
            rel="noreferrer"
          >
            ASSRT 射手网（伪）提供
          </a>
        )}
        <details className="w-full text-xs">
          <summary className="cursor-pointer py-1">
            {activeTitle ? '当前搜索片名 · ' + activeTitle : '用其他片名搜索'}
          </summary>
          <form
            className="flex items-center gap-2 py-1"
            onSubmit={(event) => {
              event.preventDefault()
              if (busy || progress) return
              setExpanded(false)
              setActiveTitle(keyword.trim())
              void fetchSource(provider, undefined, false, keyword)
            }}
          >
            <input
              className="min-w-0 flex-1 rounded-lg border px-3 py-2 text-sm"
              aria-label="其他片名"
              placeholder="中文别名或原片名，留空恢复自动搜索"
              maxLength={120}
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
            <Button type="submit" size="sm" disabled={busy || !!progress}>
              {keyword.trim() ? '搜索' : '自动搜索'}
            </Button>
          </form>
          <p className="text-slate-500">仅用于本次搜索，确认前请核对作品、年份和季集。</p>
        </details>
        {fallbackReason && (
          <p className="w-full text-xs text-amber-800">{fallbackReason}，已切换到 SubHD。</p>
        )}
      </div>
      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          className={cn(
            'flex min-h-0 flex-col border-b bg-slate-50 md:w-[34%] md:border-b-0 md:border-r',
            expanded ? 'flex-1 md:flex-none' : 'shrink-0',
          )}
        >
          <div className="flex items-center justify-between px-4 py-2 font-medium">
            候选字幕包 · {sources.length}
            <Button
              className="md:hidden"
              size="sm"
              variant="outline"
              disabled={busy || !sources.length}
              onClick={() => setExpanded(!expanded)}
            >
              {expanded ? '返回预览' : '更换字幕包'}
            </Button>
          </div>
          {!expanded && source && (
            <div className="px-4 pb-2 text-xs md:hidden">
              <p className="line-clamp-2 break-all">{source.title}</p>
              <p className="line-clamp-2 break-all text-blue-700">{source.summary}</p>
            </div>
          )}
          <div
            className={cn(
              'min-h-0 space-y-2 overflow-auto px-3 pb-3 md:block',
              !expanded && 'hidden',
            )}
          >
            {sources.map((item, i) => (
              <button
                type="button"
                key={item.id}
                aria-pressed={item.id === source?.id}
                disabled={busy}
                className={cn(
                  'w-full rounded-xl border bg-white p-3 text-left text-xs leading-5',
                  item.id === source?.id
                    ? 'border-blue-400 bg-blue-50'
                    : 'border-slate-200 hover:border-blue-300',
                )}
                onClick={() => {
                  setExpanded(false)
                  if (item.id !== source?.id || error) void fetchSource(provider, item)
                }}
              >
                <span className="block break-all font-medium">
                  {i + 1}. {item.title}
                </span>
                <span className="block break-all text-blue-700">
                  {item.summary || '语言、格式待解析'}
                </span>
                {i === 0 && provider === 'assrt' && (
                  <span className="block text-emerald-700">
                    优先预览 ·{' '}
                    {item.summary.includes('一致')
                      ? '片源标签匹配'
                      : item.summary.includes('预计')
                        ? '有集数清单'
                        : '作品信息匹配'}
                  </span>
                )}
                {work.library !== 'movies' && !item.summary?.includes('预计') && (
                  <span className="text-slate-500">覆盖待解析</span>
                )}
              </button>
            ))}
          </div>
        </aside>
        <section
          className={cn('min-h-0 min-w-0 flex-1 flex-col md:flex', expanded ? 'hidden' : 'flex')}
        >
          {!!skippedFormats.length && (
            <p className="p-2 text-xs text-amber-800">
              已跳过 {skippedFormats.length} 个候选，{[...new Set(skippedFormats)].join('、')}
            </p>
          )}
          {plan ? (
            <TargetPreview
              key={plan.id}
              {...props}
              plan={plan}
              busy={busy}
              setBusy={setBusy}
              refresh={() => void fetchSource(provider)}
            />
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-4 overflow-auto p-5 text-center">
              {progress && (
                <p role="status" className="flex items-center gap-2">
                  <LoaderCircle className="size-4 motion-safe:animate-spin" />
                  {progress}
                </p>
              )}
              {error && (
                <p role="alert" className="break-all text-rose-700">
                  {error}
                </p>
              )}
              {provider === 'subhd' && source && !progress && !error && (
                <>
                  <p className="max-w-full break-all font-medium">{source.title}</p>
                  <p className="text-xs leading-5 text-slate-500">
                    优先复用缓存。未命中缓存时，下载可能消耗一次 SubHD 额度。
                  </p>
                  <Button onClick={() => void fetchSource(provider, source, true)}>
                    下载并预览
                  </Button>
                </>
              )}
              {source && retryable && !progress && (
                <Button onClick={() => void fetchSource(provider, source, true)}>重试当前包</Button>
              )}
              <Button variant="outline" onClick={props.close}>
                取消
              </Button>
            </div>
          )}
        </section>
      </div>
    </Shell>
  )
}
