import axios from 'axios'
import { LoaderCircle, X } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import * as api from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { Preview, Sidecar, Video, Work } from '@/types/local-subtitles'
import { validSelection, keyOf, suggestedSubhd } from './local-selection'
import { episodeCode, label, languages, size } from './presentation'

export type Action =
  | { kind: '详情' | '替换' | '删除'; video: Video; file: Sidecar }
  | { kind: '补充字幕' | '整季补充字幕' | '定向补充'; video: Video; file?: undefined }

type Props = {
  work: Work
  action: Action
  group: Video[]
  close: () => void
  done: (text: string) => void
}

export function SubtitleDialog({ action, group, work, close, done }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const request = useRef<AbortController>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [plan, setPlan] = useState<Preview>()
  const [picked, setPicked] = useState<number[]>([])
  const [language, setLanguage] = useState('und')
  const { video, file, kind } = action
  const uploading = kind !== '详情' && kind !== '删除'
  const replacement = kind === '替换'
  const targeted = kind === '定向补充'
  const season = kind === '整季补充字幕' || (targeted && work.library !== 'movies')
  const [provider, setProvider] = useState<api.Provider>('assrt')
  const [sources, setSources] = useState<api.SubtitleSource[]>([])
  const [source, setSource] = useState<api.SubtitleSource>()
  const [fallbackReason, setFallbackReason] = useState('')
  const [progress, setProgress] = useState('')
  const [skippedFormats, setSkippedFormats] = useState<string[]>([])
  const scope =
    work.library === 'movies'
      ? video.name
      : season
        ? '第 ' + video.season + ' 季 · ' + group.length + ' 集'
        : episodeCode(video)

  useEffect(() => {
    const element = dialog.current!
    element.showModal()
    return () => {
      element.close()
      request.current?.abort()
    }
  }, [])
  useEffect(() => {
    if (plan)
      return () => {
        void api.discard(plan.id).catch(() => undefined)
      }
  }, [plan])

  const fetchSource = useCallback(
    async (selected?: api.Provider, chosen?: api.SubtitleSource) => {
      request.current?.abort()
      const controller = new AbortController()
      request.current = controller
      const { signal } = controller
      setPlan(undefined)
      setPicked([])
      setError('')
      setFallbackReason('')
      const providers: api.Provider[] = selected ? [selected] : ['assrt', 'subhd']
      try {
        for (const site of providers) {
          const label = site === 'assrt' ? '伪射手' : 'SubHD'
          const canFallback = !selected && site === 'assrt'
          setProvider(site)
          setSource(chosen)
          setSkippedFormats([])
          try {
            let candidates: api.SubtitleSource[]
            if (chosen) candidates = [chosen]
            else {
              setSources([])
              setProgress(`正在搜索${label}字幕…`)
              const matches = await api.searchSources(work, video.id, site, signal)
              if (signal.aborted) return
              setSources(matches)
              candidates = matches.slice(0, site === 'assrt' ? 2 : 5)
              if (!candidates.length) {
                if (canFallback) {
                  setFallbackReason('伪射手暂无匹配的中文字幕')
                  continue
                }
                setError(`${label} 暂无匹配的中文字幕。可切换来源或使用本地上传。`)
                return
              }
            }
            for (const [index, next] of candidates.entries()) {
              setSource(next)
              setProgress(`正在获取并匹配${label}字幕…`)
              try {
                const preview = await api.previewSource(
                  work,
                  video.id,
                  site,
                  next.id,
                  !chosen,
                  signal,
                )
                if (signal.aborted) {
                  void api.discard(preview.id).catch(() => undefined)
                  return
                }
                if (canFallback && !preview.files.some((row) => row.video)) {
                  void api.discard(preview.id).catch(() => undefined)
                  setFallbackReason('伪射手首选包未匹配到本季视频')
                  break
                }
                setPicked(suggestedSubhd(preview))
                setPlan(preview)
                return
              } catch (err) {
                if (signal.aborted) return
                if (
                  !axios.isAxiosError(err) ||
                  err.response?.status !== 415 ||
                  index + 1 === candidates.length
                )
                  throw err
                const reason = getJavaErrorMessage(err) || '格式不支持'
                setSkippedFormats((previous) => [...previous, reason])
              }
            }
          } catch (err) {
            if (signal.aborted) return
            if (
              !canFallback ||
              !axios.isAxiosError(err) ||
              ![415, 429, 502].includes(err.response?.status ?? 0)
            )
              throw err
            setFallbackReason(getJavaErrorMessage(err) || '伪射手暂不可用')
          }
        }
      } catch (err) {
        if (!signal.aborted) setError(getJavaErrorMessage(err) || '无法取得字幕，请稍后重试')
      } finally {
        if (!signal.aborted) setProgress('')
      }
    },
    [work, video.id],
  )

  useEffect(() => {
    if (!targeted) return
    const timer = window.setTimeout(() => void fetchSource(), 0)
    return () => {
      window.clearTimeout(timer)
      request.current?.abort()
    }
  }, [targeted, fetchSource])

  async function prepare() {
    const files = Array.from(fileInput.current?.files ?? [])
    if (!files.length) {
      setError('请先选择字幕文件或压缩包')
      return
    }
    setBusy(true)
    setError('')
    const controller = new AbortController()
    request.current = controller
    try {
      const preview = await api.preview(
        work,
        video.id,
        files,
        language,
        file?.id ?? '',
        controller.signal,
      )
      if (controller.signal.aborted) return
      const eligible = preview.files.filter((f) => !f.reason)
      const defaults = eligible.filter(
        (f) => eligible.filter((other) => keyOf(other) === keyOf(f)).length === 1,
      )
      setPicked(replacement && eligible.length > 1 ? [] : defaults.map((f) => f.index))
      setPlan(preview)
    } catch (e) {
      if (!controller.signal.aborted) setError(getJavaErrorMessage(e) || '预览失败')
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (busy || (kind !== '删除' && (!plan || !validSelection(plan, picked, replacement)))) return
    setBusy(true)
    setError('')
    try {
      const result =
        kind === '删除' ? await api.remove(work, video.id, file.id) : await api.commit(plan!.id, picked)
      const message = kind === '删除' ? '已删除所选字幕' : '已写入 ' + result.completed + ' 份字幕'
      done([message, ...result.warnings].join('。'))
    } catch (e) {
      setError((getJavaErrorMessage(e) || '操作结果未确认') + '。请核对文件后再试。')
      setPlan(undefined)
    } finally {
      setBusy(false)
    }
  }

  function toggle(row: Preview['files'][number]) {
    const other = plan!.files
      .filter((f) => picked.includes(f.index) && keyOf(f) !== keyOf(row))
      .map((f) => f.index)
    setPicked(replacement ? [row.index] : picked.includes(row.index) ? other : [...other, row.index])
  }

  const missing =
    plan && season ? group.filter((v) => !plan.files.some((row) => row.video === v.id)) : []
  return (
    <dialog
      ref={dialog}
      aria-labelledby="subtitle-dialog-title"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
      className="fixed inset-0 m-auto max-h-[88dvh] w-[min(520px,94%)] overflow-auto rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-900 shadow-xl backdrop:bg-slate-900/40"
    >
      <div className="mb-3 flex items-center justify-between">
        <h3 id="subtitle-dialog-title" className="text-lg font-semibold">
          {kind === '删除'
            ? '删除这份字幕？'
            : kind === '详情'
              ? '字幕详情'
              : replacement
                ? '替换字幕'
                : kind}
        </h3>
        <button
          aria-label="关闭"
          className="rounded-lg p-2 hover:bg-slate-100"
          disabled={busy}
          onClick={close}
        >
          <X className="size-4" />
        </button>
      </div>
      {file && (
        <>
          <p className="mb-3 flex flex-wrap gap-2 font-medium">
            <span>{label(file)}</span>
            <span>{file.format.toUpperCase()}</span>
            <span className="font-normal text-slate-500">{size(file)}</span>
          </p>
          <p className="select-all break-all rounded-xl bg-slate-50 p-3 font-mono text-xs leading-5">
            {file.path}
          </p>
        </>
      )}
      {kind === '详情' && (
        <details className="mt-4 border-t border-slate-200 pt-3">
          <summary className="cursor-pointer font-medium">状态日志</summary>
          <ol className="ml-2 mt-3 border-l border-slate-200">
            {file.events.length === 0 && (
              <li className="pl-4 text-slate-500">本地文件已存在，尚未核验</li>
            )}
            {file.events.map((event, i) => (
              <li key={i} className="relative flex justify-between gap-3 py-1.5 pl-4">
                <span className="absolute -left-1 top-3 size-2 rounded-full bg-slate-400" />
                {event.text}
                <time className="text-xs text-slate-500">{new Date(event.time).toLocaleString()}</time>
              </li>
            ))}
          </ol>
        </details>
      )}
      {uploading && (
        <div className="mt-3 space-y-3">
          <p className="break-all text-xs text-slate-500">
            {[work.title, work.source, scope].filter(Boolean).join(' · ')}
          </p>
          {targeted && (
            <div className="space-y-2">
              <div className="flex items-center gap-2" role="group" aria-label="字幕来源">
                {(['assrt', 'subhd'] as const).map((site) => (
                  <Button
                    key={site}
                    className="h-11 sm:h-9 disabled:opacity-100"
                    variant={provider === site ? 'default' : 'outline'}
                    aria-pressed={provider === site}
                    disabled={busy || provider === site}
                    onClick={() => void fetchSource(site)}
                  >
                    {site === 'assrt' ? '伪射手' : 'SubHD'}
                  </Button>
                ))}
              </div>
              {provider === 'assrt' && (
                <p className="text-xs text-slate-500">
                  字幕服务由{' '}
                  <a
                    href="https://assrt.net/"
                    target="_blank"
                    rel="noreferrer"
                    className="underline"
                  >
                    ASSRT 射手网（伪）
                  </a>{' '}
                  提供
                </p>
              )}
              {fallbackReason && (
                <p role="status" className="text-xs text-amber-800">
                  {fallbackReason}，已切换到 SubHD。
                </p>
              )}
            </div>
          )}
          {targeted && source && (
            <div className="space-y-2">
              <label className="block font-medium">
                {provider === 'assrt' ? '伪射手' : 'SubHD'} 候选 · {sources.length} 份
                <SelectControl
                  native
                  className="mt-1.5 w-full max-w-full truncate"
                  disabled={busy || !!progress}
                  value={source.id}
                  onChange={(e) =>
                    void fetchSource(
                      provider,
                      sources.find((s) => s.id === e.target.value),
                    )
                  }
                >
                  {sources.map((s, i) => (
                    <option key={s.id} value={s.id}>
                      {i + 1}. {s.title}
                    </option>
                  ))}
                </SelectControl>
              </label>
              <p className="break-all text-xs leading-5 text-slate-600">{source.title}</p>
              <p className="text-xs font-medium text-blue-700">{source.summary}</p>
            </div>
          )}
          {!!skippedFormats.length && (
            <p className="text-xs text-amber-800">
              已跳过 {skippedFormats.length} 个来源，{[...new Set(skippedFormats)].join('、')}。
            </p>
          )}
          {progress && (
            <p role="status" className="flex items-center gap-2 py-3 text-slate-600">
              <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />
              {progress}
            </p>
          )}
          {!plan && !targeted && (
            <>
              <label className="block font-medium">
                选择字幕文件或压缩包
                <input
                  type="file"
                  ref={fileInput}
                  disabled={busy}
                  multiple={season}
                  accept=".srt,.ass,.ssa,.sup,.vtt,.zip,.rar,.7z"
                  className="mt-2 block w-full rounded-lg border border-slate-200 p-2 text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-3 file:py-2"
                />
              </label>
              {season && (
                <p className="text-xs text-slate-500">
                  可多选，按 S01E01、E01 或 01 等集数标记匹配本季。
                </p>
              )}
              {!replacement && (
                <label className="block">
                  未识别语言时使用
                  <SelectControl
                    native
                    className="mt-2"
                    value={language}
                    disabled={busy}
                    onChange={(e) => setLanguage(e.target.value)}
                  >
                    {Object.entries(languages).map(([value, text]) => (
                      <option value={value} key={value}>
                        {text}
                      </option>
                    ))}
                  </SelectControl>
                </label>
              )}
            </>
          )}
          {plan && (
            <>
              <div className="flex items-center justify-between">
                <strong>
                  已选 {picked.length} / {plan.files.length} 份
                </strong>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => (targeted ? void fetchSource(provider) : setPlan(undefined))}
                >
                  {targeted ? '重新搜索' : '重新选择'}
                </Button>
              </div>
              <div className="max-h-64 divide-y overflow-auto rounded-xl border border-slate-200">
                {plan.files.map((row) => (
                  <label key={row.index} className="flex items-center gap-3 p-2.5 hover:bg-slate-50">
                    <input
                      type={replacement ? 'radio' : 'checkbox'}
                      name="subtitle"
                      checked={picked.includes(row.index)}
                      disabled={busy || !!row.reason}
                      onChange={() => toggle(row)}
                      className="size-4 shrink-0 accent-slate-900"
                    />
                    <span className="min-w-0 break-all text-xs leading-5">
                      {row.original}
                      {row.target && <span className="block text-slate-500">→ {row.target}</span>}
                      {row.reason && <span className="block text-amber-700">{row.reason}</span>}
                    </span>
                  </label>
                ))}
              </div>
              {missing.length > 0 && (
                <p className="text-xs text-slate-500">未匹配 {missing.map(episodeCode).join('、')}</p>
              )}
              {!!plan.skipped.length && (
                <details className="text-xs text-slate-500">
                  <summary>已忽略 {plan.skipped.length} 个附件</summary>
                  <p className="break-all">{plan.skipped.join('、')}</p>
                </details>
              )}
            </>
          )}
        </div>
      )}
      {error && (
        <p role="alert" className="mt-3 break-words text-rose-700">
          {error}
        </p>
      )}
      {kind !== '详情' && (
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="outline" disabled={busy} onClick={close}>
            取消
          </Button>
          {kind === '删除' ? (
            <Button className="bg-rose-600 text-white hover:bg-rose-700" disabled={busy} onClick={save}>
              {busy ? '删除中…' : '删除文件'}
            </Button>
          ) : plan ? (
            <Button disabled={busy || !validSelection(plan, picked, replacement)} onClick={save}>
              {busy ? '写入中…' : replacement ? '确认替换' : '确认补充'}
            </Button>
          ) : targeted ? (
            !progress && (
              <>
                <Button
                  variant={source ? 'outline' : 'default'}
                  onClick={() => void fetchSource(provider)}
                >
                  重新搜索
                </Button>
                {source && (
                  <Button onClick={() => void fetchSource(provider, source)}>重试下载</Button>
                )}
              </>
            )
          ) : (
            <Button disabled={busy} onClick={prepare}>
              {busy ? '解析中…' : '预览匹配'}
            </Button>
          )}
        </div>
      )}
    </dialog>
  )
}
