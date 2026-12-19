import { useState } from 'react'
import axios from 'axios'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { commit } from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { Preview, Video } from '@/types/local-subtitles'
import { episodeCode, languages } from './presentation'
import { recommended, chooseRow, keyOf, originalCount, type Mode, type Pick } from './local-selection'

type Props = {
  plan: Preview
  group: Video[]
  canEdit: boolean
  busy: boolean
  setBusy: (busy: boolean) => void
  done: (text: string) => void
  close: () => void
  refresh: () => void
}

export function TargetPreview({
  plan,
  group,
  canEdit,
  busy,
  setBusy,
  done,
  close,
  refresh,
}: Props) {
  const [mode, setMode] = useState<Mode>('仅补充缺失')
  const [picked, setPicked] = useState<Pick>(() => recommended(plan, mode))
  const [filter, setFilter] = useState('全部')
  const [error, setError] = useState('')
  const [review, setReview] = useState(false)
  const videos = new Map(group.map((v) => [v.id, v]))
  const files = [...plan.files].sort(
    (a, b) =>
      (videos.get(a.video)?.episode ?? Infinity) - (videos.get(b.video)?.episode ?? Infinity),
  )
  const stale = files.some(
    (row) =>
      row.video &&
      (!videos.has(row.video) ||
        row.replaceIds.some((id) => !videos.get(row.video)?.files.some((f) => f.id === id))),
  )
  const selected = files.filter((row) => row.index in picked)
  const replacements = selected
    .filter((row) => picked[row.index])
    .map((row) => ({ index: row.index, file: picked[row.index] }))
  const originals = originalCount(selected)
  const replaced = originalCount(selected.filter((row) => picked[row.index]))
  const existing = group.flatMap((v) => v.files)
  const preserved = new Set(existing.filter((f) => !replacements.some((r) => r.file === f.id)).map((f) => f.path)).size
  const missing = group.filter((v) => !files.some((row) => row.video === v.id))
  const covered = group.filter(
    (v) =>
      v.files.some((f) => f.language.startsWith('zh')) ||
      selected.some((r) => r.video === v.id && r.language.startsWith('zh')),
  )
  const gaps = group.filter((v) => !covered.includes(v))
  const summary =
    '新增 ' +
    (originals - replaced) +
    ' · 替换 ' +
    replaced +
    ' · 保留 ' +
    preserved
  function chooseMode(next: Mode) {
    setMode(next)
    setPicked(recommended(plan, next))
    setFilter('全部')
  }
  function options(row: Preview['files'][number]) {
    return canEdit && mode !== '仅补充缺失'
      ? (videos.get(row.video)?.files.filter((f) => row.replaceIds.includes(f.id)) ?? [])
      : []
  }
  function available(row: Preview['files'][number]) {
    return !row.reason || options(row).length > 0
  }
  function selectAll() {
    const next: Pick = { ...picked }
    const keys = new Set(selected.map(keyOf))
    for (const row of files) {
      if (!row.reason && !keys.has(keyOf(row))) {
        next[row.index] = ''
        keys.add(keyOf(row))
      }
    }
    setPicked(next)
  }
  async function submit() {
    if (busy || error || !selected.length) return
    if (replacements.length && !review) {
      setReview(true)
      return
    }
    setBusy(true)
    try {
      const result = await commit(
        plan.id,
        selected.map((row) => row.index),
        replacements,
      )
      const message = result.completed === selected.length
        ? '已写入 ' + originals + ' 份字幕，覆盖 ' + new Set(selected.map((row) => row.video)).size + ' 个视频'
        : '已确认 ' + result.completed + ' 项字幕关联'
      done([message, ...result.warnings].join('。'))
    } catch (err) {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        setError(getJavaErrorMessage(err) || '预览已失效，请重新搜索')
        setReview(false)
      } else done((getJavaErrorMessage(err) || '写入结果未确认') + '。请核验文件后再操作。')
    } finally {
      setBusy(false)
    }
  }
  const visible = files.filter((row) =>
    review
      ? row.index in picked
      : filter === '全部' || (filter === '可操作' ? available(row) : !available(row)),
  )
  const title = (v: Video) => {
    if (!v.episode) return v.name
    const duplicate = group.some((other) => other.id !== v.id && other.episode === v.episode)
    return duplicate ? v.name.replace(/\.strm$/i, '') : episodeCode(v)
  }
  if (stale)
    return (
      <p role="alert" className="p-4 text-amber-800">
        本地字幕或视频已变化，请关闭弹窗并刷新作品后再预览。
      </p>
    )
  return (
    <>
      <div className="space-y-2 border-b p-3 text-xs">
        {review ? (
          <p className="font-medium text-amber-800">请核对以下变更，替换后原字幕将被移除。</p>
        ) : (
          <>
            {canEdit && (
              <div className="flex flex-wrap gap-1">
                {(['仅补充缺失', '替换同语言', '手动选择'] as const).map((m) => (
                  <Button
                    size="sm"
                    className="px-2 text-xs"
                    key={m}
                    disabled={busy}
                    aria-pressed={mode === m}
                    variant={mode === m ? 'default' : 'outline'}
                    onClick={() => chooseMode(m)}
                  >
                    {m}
                  </Button>
                ))}
              </div>
            )}
            <p className="text-slate-600">
              {mode === '仅补充缺失'
                ? '保留已有字幕，每个视频优先选择一份中文。'
                : mode === '替换同语言'
                  ? '仅预选语言明确且目标唯一的中文替换项。其余请逐项核对。'
                  : '逐项选择新增或要替换的原文件，未选择的保持不变。'}
            </p>
          </>
        )}
        <p className="font-medium">
          预计外挂中文覆盖 {covered.length}/{group.length} 个视频 · 本包未匹配 {missing.length}
        </p>
        {originals < selected.length && (
          <p className="text-slate-600">同集多版本共享字幕，保存 {originals} 份原件，通过软链接关联各版本。</p>
        )}
        {!review && (
          <div className="flex flex-wrap items-center gap-1">
            {['全部', '可操作', '保留与异常'].map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                className="rounded-lg px-2 py-2 aria-pressed:bg-blue-50 aria-pressed:text-blue-800"
                onClick={() => setFilter(f)}
              >
                {f}
              </button>
            ))}
            <button className="ml-auto p-1 text-blue-700" onClick={selectAll}>
              全选可新增
            </button>
            <button className="p-1 text-slate-600" onClick={() => setPicked({})}>
              清空
            </button>
          </div>
        )}
      </div>
      <div key={String(review) + filter} className="min-h-0 flex-1 divide-y overflow-auto px-3">
        {!review && gaps.length > 0 && (
          <p className="break-all py-2 text-xs text-amber-800">
            仍缺外挂中文 · {gaps.map(title).join('、')}
          </p>
        )}
        {!review && missing.length > 0 && (
          <p className="break-all py-2 text-xs text-slate-600">
            未匹配 · {missing.map(title).join('、')}
          </p>
        )}
        {!visible.length && <p className="py-6 text-center text-slate-500">当前没有对应文件</p>}
        {visible.map((row) => {
          const video = videos.get(row.video)
          const old = options(row)
          const replacement = old.find((f) => f.id === picked[row.index])
          const checked = row.index in picked
          const enabled = available(row)
          const manual =
            old.length > 0 &&
            (!row.autoReplace ||
              old.length !== 1 ||
              mode === '手动选择' ||
              files.filter((r) => keyOf(r) === keyOf(row)).length > 1)
          return (
            <div key={row.index} className="py-2 text-xs">
              <label className="flex min-h-9 items-center gap-2">
                {!review && !manual && (
                  <input
                    type="checkbox"
                    className="size-4 shrink-0"
                    checked={checked}
                    disabled={!enabled || busy}
                    onChange={() =>
                      setPicked(
                        chooseRow(picked, plan, row, checked ? undefined : (old[0]?.id ?? '')),
                      )
                    }
                  />
                )}
                <strong className="min-w-0 break-all">{video ? title(video) : row.original}</strong>
                {video && (
                  <span className="shrink-0 text-slate-600">
                    {languages[row.language] ?? row.language} ·{' '}
                    {row.target.split('.').pop()?.toUpperCase()}
                  </span>
                )}
                <span className="ml-auto shrink-0 font-medium">
                  {replacement
                    ? '替换'
                    : checked
                      ? '新增'
                      : enabled
                        ? '未选'
                        : row.video
                          ? '保留'
                          : '未匹配'}
                </span>
              </label>
              {manual && !review && (
                <SelectControl
                  native
                  className="w-full"
                  aria-label={'选择替换目标 ' + row.original}
                  value={picked[row.index] ?? ''}
                  onChange={(e) =>
                    setPicked(chooseRow(picked, plan, row, e.target.value || undefined))
                  }
                >
                  <option value="">保留原文件</option>
                  {old.map((f) => (
                    <option key={f.id} value={f.id}>
                      替换 {f.path.split('/').pop()}
                    </option>
                  ))}
                </SelectControl>
              )}
              {row.reason && !enabled && <p className="text-amber-800">{row.reason}</p>}
              {replacement && (
                <p className="break-all text-amber-800">
                  {replacement.path.split('/').pop()} → {row.target}
                </p>
              )}
              {video && (
                <details className="break-all text-slate-500">
                  <summary className="cursor-pointer py-1">文件详情</summary>
                  {row.original} → {row.target}
                </details>
              )}
            </div>
          )
        })}
        {!!plan.skipped.length && (
          <details className="break-all py-3 text-xs">
            <summary>已忽略 {plan.skipped.length} 个附件</summary>
            {plan.skipped.join('、')}
          </details>
        )}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t bg-white p-3">
        {error ? (
          <>
            <p role="alert" className="w-full text-rose-700">
              {error}
            </p>
            <Button onClick={refresh}>重新搜索</Button>
          </>
        ) : (
          <>
            <span className="mr-auto text-xs font-medium">{summary}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={review ? () => setReview(false) : close}
            >
              {review ? '返回修改' : '取消'}
            </Button>
            <Button size="sm" disabled={busy || !selected.length} onClick={submit}>
              {busy
                ? '写入中…'
                : review
                  ? '确认写入'
                  : replacements.length
                    ? '核对替换'
                    : '确认补充'}{' '}
              {originals} 份
            </Button>
          </>
        )}
      </footer>
    </>
  )
}
