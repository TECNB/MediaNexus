import { X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import * as api from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { Preview, Sidecar, Video, Work } from '@/types/local-subtitles'
import { validSelection, keyOf, originalCount } from './local-selection'
import { episodeCode, label, languages, size } from './presentation'

export type Action =
  | { kind: '详情' | '替换' | '删除'; video: Video; file: Sidecar }
  | { kind: '补充字幕' | '整季补充字幕'; video: Video; file?: undefined }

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
  const season = kind === '整季补充字幕'
  const scope =
    work.library === 'movies'
      ? video.name
      : season
        ? '第 ' + video.season + ' 季'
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
        kind === '删除'
          ? await api.remove(work, video.id, file.id)
          : await api.commit(plan!.id, picked)
      const message = kind === '删除' ? '已删除所选字幕'
        : result.completed === picked.length
          ? '已写入 ' + originalCount(plan!.files.filter((row) => picked.includes(row.index))) + ' 份字幕'
          : '已确认 ' + result.completed + ' 项字幕关联'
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
    setPicked(
      replacement ? [row.index] : picked.includes(row.index) ? other : [...other, row.index],
    )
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
                <time className="text-xs text-slate-500">
                  {new Date(event.time).toLocaleString()}
                </time>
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
          {!plan && (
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
                  已选 {originalCount(plan.files.filter((row) => picked.includes(row.index)))} 份原件 · {picked.length} 项关联
                </strong>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy}
                  onClick={() => setPlan(undefined)}
                >
                  重新选择
                </Button>
              </div>
              <div className="max-h-64 divide-y overflow-auto rounded-xl border border-slate-200">
                {plan.files.map((row) => (
                  <label
                    key={row.index}
                    className="flex items-center gap-3 p-2.5 hover:bg-slate-50"
                  >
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
                <p className="text-xs text-slate-500">
                  未匹配 {missing.map(episodeCode).join('、')}
                </p>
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
            <Button
              className="bg-rose-600 text-white hover:bg-rose-700"
              disabled={busy}
              onClick={save}
            >
              {busy ? '删除中…' : '删除文件'}
            </Button>
          ) : plan ? (
            <Button disabled={busy || !validSelection(plan, picked, replacement)} onClick={save}>
              {busy ? '写入中…' : replacement ? '确认替换' : '确认补充'}
            </Button>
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
