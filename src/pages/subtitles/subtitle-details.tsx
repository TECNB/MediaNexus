import {
  LoaderCircle,
  Captions,
  LockKeyhole,
  Search,
  Upload,
  RefreshCw,
  Trash2,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { videos, verify } from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { Video, Work } from '@/types/local-subtitles'
import { card, categories, episodeCode, label, size } from './presentation'
import { POLL_SECONDS, pollPending } from './subtitle-poll'
import { BatchDelete, TargetedDialog } from './batch-dialogs'
import { SubtitleDialog, type Action } from './subtitle-dialog'

type Props = { initialSeason?: string; work: Work; cover: ReactNode; canEdit: boolean }
const tabs = ['外挂字幕', '内封字幕', '操作记录']
const command = 'rounded-lg px-2 py-1.5 text-xs font-medium hover:bg-slate-100 disabled:opacity-50'

export function SubtitleDetails({ work, cover, canEdit, initialSeason = '' }: Props) {
  const [items, setItems] = useState<Video[]>([])
  const [choice, setChoice] = useState(initialSeason)
  const [tab, setTab] = useState(0)
  const [missingOnly, setMissingOnly] = useState(false)
  const [action, setAction] = useState<
    Action | { kind: '定向补充'; video: Video } | { kind: '批量删除'; video: Video }
  >()
  const [loading, setLoading] = useState(true)
  const [pollError, setPollError] = useState('')
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')
  const active = useRef<AbortController>()
  const series = work.library !== 'movies'
  const groupId = (v: Video) => (series ? String(v.season) : v.id)
  const choices = items.filter(
    (v, i) => items.findIndex((other) => groupId(other) === groupId(v)) === i,
  )
  const current = choices.find((v) => groupId(v) === choice) ?? choices[0]
  const group = current ? items.filter((v) => groupId(v) === groupId(current)) : []
  const missing = group.filter((v) => !v.files.length)
  const history = group.flatMap((v) => v.history).sort((a, b) => b.time.localeCompare(a.time))
  const total = group.reduce((n, v) => n + v.files.length, 0)
  const readable = group.filter((v) => v.files.some((f) => f.readable)).length

  const load = useCallback(
    async (checkId?: string) => {
      active.current?.abort()
      const controller = new AbortController()
      active.current = controller
      setLoading(true)
      setPollError('')
      setError('')
      try {
        const next = checkId
          ? await verify(work, checkId, controller.signal)
          : await videos(work, controller.signal)
        if (controller.signal.aborted) return
        setItems(next)
      } catch (err) {
        if (!controller.signal.aborted) setError(getJavaErrorMessage(err) || '字幕读取失败')
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    },
    [work],
  )

  useEffect(() => {
    void load()
    return () => active.current?.abort()
  }, [load])

  const pollId =
    !loading && !action && group.some((v) => v.files.some((f) => !f.readable))
      ? current?.id
      : undefined
  useEffect(() => {
    setPollError('')
    if (!pollId) return
    return pollPending(
      (signal) => verify(work, pollId, signal, true),
      (next) => {
        setPollError('')
        setError('')
        setItems(next)
      },
      (err) => setPollError(getJavaErrorMessage(err) || '自动核验失败'),
    )
  }, [pollId, work])

  function done(text: string) {
    setAction(undefined)
    setNotice(text)
    setMissingOnly(false)
    setTab(0)
    setItems([])
    void load()
  }

  return (
    <div className="min-w-0 space-y-4">
      <section className={cn(card, 'flex items-center gap-4 p-4 xl:gap-6 xl:p-5')}>
        {cover}
        <div className="min-w-0 flex-1">
          <h2 className="break-words text-xl font-semibold leading-tight text-slate-950 xl:text-2xl">
            {work.title}
          </h2>
          {work.original && work.original !== work.title && (
            <p className="mt-1 truncate text-sm text-slate-500">{work.original}</p>
          )}
          <p className="my-2.5 text-xs text-slate-500">
            {[
              work.year,
              categories[work.library],
              work.source,
              series && current && '本季 ' + group.length + ' 集',
            ]
              .filter(Boolean)
              .join('　/　')}
          </p>
          {current && (
            <div className="flex flex-wrap items-center gap-2">
              <SelectControl
                native
                aria-label={series ? '选择季度' : '选择版本'}
                value={groupId(current)}
                title={series ? '第 ' + current.season + ' 季' : current.name}
                disabled={loading}
                className={cn(
                  'h-9 max-w-full truncate rounded-lg pr-3 text-xs',
                  series ? 'w-24' : 'w-60',
                )}
                onChange={(e) => {
                  setChoice(e.target.value)
                  setMissingOnly(false)
                  setNotice('')
                  setTab(0)
                }}
              >
                {choices.map((v) => (
                  <option key={v.id} value={groupId(v)}>
                    {series
                      ? '第 ' + v.season + ' 季'
                      : v.name.replace(/\.strm$/i, '').replace(/^.*?\(\d{4}\)\s+(?=.+)/, '')}
                  </option>
                ))}
              </SelectControl>
              <Button
                size="sm"
                disabled={loading}
                onClick={() => setAction({ kind: '定向补充', video: current })}
              >
                <Search className="size-4" />
                定向补充
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() =>
                  setAction({ kind: series ? '整季补充字幕' : '补充字幕', video: current })
                }
              >
                <Upload className="size-4" />
                本地上传
              </Button>
              {canEdit && total > 0 && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-rose-700"
                  disabled={loading}
                  onClick={() => setAction({ kind: '批量删除', video: current })}
                >
                  <Trash2 className="size-4" />
                  批量删除
                </Button>
              )}
            </div>
          )}
        </div>
      </section>
      {notice && (
        <p role="status" className="break-all rounded-xl bg-slate-100 p-3 text-sm text-slate-700">
          {notice}
        </p>
      )}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 p-3 text-sm text-rose-700"
        >
          {error}
          <Button variant="outline" size="sm" onClick={() => load()}>
            重试
          </Button>
        </div>
      )}
      {!current && !error && (
        <p className={cn(card, 'p-8 text-center text-sm text-slate-500')}>
          {loading ? '正在读取字幕…' : '没有可用的视频'}
        </p>
      )}
      {current && (
        <section className={cn(card, 'overflow-hidden')}>
          <nav className="flex gap-4 border-b border-slate-200 px-4 sm:gap-6" aria-label="字幕信息">
            {tabs.map((name, i) => (
              <button
                key={name}
                aria-pressed={tab === i}
                onClick={() => setTab(i)}
                className={cn(
                  'flex items-center gap-1.5 border-b-2 py-3.5 text-xs font-semibold sm:text-sm',
                  tab === i
                    ? 'border-slate-900 text-slate-950'
                    : 'border-transparent text-slate-500',
                )}
              >
                {name}
                {!i && <span className="rounded bg-slate-100 px-1.5 text-xs">{total}</span>}
              </button>
            ))}
          </nav>
          {series && !tab && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              <span>
                {group.length - missing.length} / {group.length} 集已有外挂
              </span>
              <div>
                {['全部', '无外挂 ' + missing.length].map((name, i) => (
                  <button
                    key={i}
                    aria-pressed={missingOnly === !!i}
                    onClick={() => setMissingOnly(!!i)}
                    className={cn(
                      command,
                      missingOnly === !!i &&
                        'bg-white text-slate-950 shadow-sm ring-1 ring-slate-200',
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div
            key={groupId(current) + tab + String(missingOnly)}
            className="max-h-[480px] divide-y divide-slate-200 overflow-auto"
          >
            {tab === 2 ? (
              history.length ? (
                history.map((event, i) => (
                  <div className="p-4 text-sm" key={i}>
                    <p className="break-all">{event.text}</p>
                    <time className="text-xs text-slate-500">
                      {new Date(event.time).toLocaleString()}
                    </time>
                  </div>
                ))
              ) : (
                <p className="p-6 text-center text-sm text-slate-500">暂无操作记录</p>
              )
            ) : (
              (tab === 0 && missingOnly ? missing : group).map((video) => (
                <article className="flex items-start gap-3 px-4 py-3" key={video.id}>
                  {series && (
                    <span
                      title={video.name}
                      className="shrink-0 font-mono text-xs font-semibold leading-8 text-slate-500"
                    >
                      {episodeCode(video)}
                    </span>
                  )}
                  <div className="min-w-0 flex-1 divide-y divide-dashed divide-slate-200">
                    {series &&
                      group.some(
                        (other) => other.id !== video.id && other.episode === video.episode,
                      ) && <p className="break-all text-xs text-slate-500">{video.name}</p>}
                    {tab === 1 ? (
                      video.internal.length ? (
                        video.internal.map((track, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between gap-2 py-2 text-xs"
                          >
                            <span>{track}</span>
                            <span className="flex shrink-0 items-center gap-1 text-slate-500">
                              <LockKeyhole className="size-3" />
                              只读
                            </span>
                          </div>
                        ))
                      ) : (
                        <p className="text-sm leading-8 text-slate-500">未发现内封字幕</p>
                      )
                    ) : (
                      <>
                        {!video.files.length && (
                          <p className="text-sm leading-8 text-slate-500">暂无本地外挂字幕</p>
                        )}
                        {video.files.map((file) => (
                          <div
                            key={file.id}
                            className="flex flex-wrap items-center justify-between gap-x-1 gap-y-1 py-1"
                          >
                            <div className="min-w-0 flex-1 basis-44">
                              <div className="flex flex-wrap items-center gap-2 text-xs">
                                <strong className="font-semibold sm:text-sm">{label(file)}</strong>
                                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-600">
                                  {file.format.toUpperCase()}
                                </span>
                                <span
                                  className={cn(
                                    'flex items-center gap-1',
                                    file.readable ? 'text-emerald-700' : 'text-amber-700',
                                  )}
                                >
                                  {!file.readable && pollId ? (
                                    <LoaderCircle
                                      aria-hidden="true"
                                      className="size-3.5 motion-safe:animate-spin"
                                    />
                                  ) : (
                                    <span className="size-1.5 rounded-full bg-current" />
                                  )}
                                  {file.readable
                                    ? 'Emby 可读'
                                    : file.events.length
                                      ? '待识别'
                                      : '待核验'}
                                </span>
                              </div>
                              {!series && (
                                <p className="mt-1 break-all text-xs text-slate-500">
                                  {file.path.split('/').pop()} · {size(file)}
                                </p>
                              )}
                            </div>
                            <div className="flex items-center">
                              <button
                                className={command}
                                onClick={() => setAction({ kind: '详情', video, file })}
                              >
                                详情
                              </button>
                              {canEdit && (
                                <>
                                  <button
                                    className={command}
                                    disabled={loading}
                                    onClick={() => setAction({ kind: '替换', video, file })}
                                  >
                                    替换
                                  </button>
                                  <button
                                    className={cn(
                                      command,
                                      'flex items-center gap-1 text-rose-700 hover:bg-rose-50',
                                    )}
                                    disabled={loading}
                                    onClick={() => setAction({ kind: '删除', video, file })}
                                  >
                                    <Trash2 className="size-3.5" />
                                    删除
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                        ))}
                        {video.other.map((track, i) => (
                          <p key={i} className="py-1 text-xs text-slate-500">
                            {track} · 仅 Emby 记录
                          </p>
                        ))}
                      </>
                    )}
                  </div>
                </article>
              ))
            )}
            {!tab && series && missingOnly && !missing.length && (
              <p className="p-5 text-center text-sm text-slate-500">本季每集都有外挂字幕</p>
            )}
          </div>
          {!tab && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-4 py-2 text-xs text-slate-500">
              <span className="flex items-center gap-2">
                <Captions className="size-4" />
                {series
                  ? '第 ' + current.season + ' 季 · ' + readable + ' 集可读'
                  : current.files.filter((f) => f.readable).length + ' 份可读'}
              </span>
              {pollId && (
                <span role="status" className={pollError ? 'text-amber-700' : ''}>
                  {pollError ? pollError + '，将自动重试' : `每 ${POLL_SECONDS} 秒自动核验`}
                </span>
              )}
              <button
                className={cn(command, 'flex items-center gap-1.5 text-slate-700')}
                disabled={loading}
                onClick={() => {
                  setNotice('')
                  void load(current.id)
                }}
              >
                <RefreshCw className={cn('size-3.5', loading && 'animate-spin')} />
                {loading ? '核验中…' : '重新核验'}
              </button>
            </div>
          )}
        </section>
      )}
      {action?.kind === '定向补充' ? (
        <TargetedDialog
          work={work}
          video={action.video}
          group={group}
          close={() => setAction(undefined)}
          done={done}
          canEdit={canEdit}
        />
      ) : action?.kind === '批量删除' ? (
        <BatchDelete
          work={work}
          video={action.video}
          group={group}
          close={() => setAction(undefined)}
          done={done}
        />
      ) : (
        action && (
          <SubtitleDialog
            action={action}
            work={work}
            group={group}
            close={() => setAction(undefined)}
            done={done}
          />
        )
      )}
    </div>
  )
}
