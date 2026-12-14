import { useState } from 'react'
import { ChevronDown, ChevronRight, ShieldCheck } from 'lucide-react'

import { sanitizeLogText } from '@/lib/task-log'
import { cn } from '@/lib/utils'
import type { TaskExecution, TaskExecutionFile } from '@/types/task-center'

export type CheckKey = TaskExecution['checks'][number]['key']
export type FileKind = TaskExecutionFile['kind']
export type EvidenceTarget = CheckKey | FileKind | 'mount' | 'strm' | 'emby'

import { deliveryLanes, lanes, motionScenes } from './organization-motion'
import { OrganizationMotion } from './organization-motion-view'
import { duration, elapsed, episodeLabel, tones, type Tone } from './execution-format'

export function Badge({ tone, text }: { tone: Tone; text: string }) {
  return <span className={cn('inline-flex shrink-0 rounded-md px-1.5 py-0.5 text-xs font-semibold', tones[tone])}>{text}</span>
}

const verdicts = { PASS: '通过', WARN: '需注意', CONFLICT: '冲突' }
export function Checks({ checks, target, navigate }: {
  checks: TaskExecution['checks']
  target: CheckKey
  navigate: (target: FileKind) => void
}) {
  const [open, setOpen] = useState<number | null>(null)
  const match = checks.findIndex(check => check.key === target && check.result !== 'PASS')
  const selected = open ?? (match >= 0 ? match : Math.max(0, checks.findIndex(check => check.key === target)))
  return <div className="space-y-3 p-3 sm:p-4">
    <h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-4 w-4" />为什么这样整理？</h2>
    {!checks.length && <p className="text-slate-600">暂无核验依据。</p>}
    {checks.map((check, index) => {
      const expanded = index === selected
      return <div key={`${check.key}-${index}`} className={cn('rounded-xl border', expanded ? 'border-blue-200 bg-blue-50/40' : 'border-slate-200')}>
        <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? -1 : index)} className="flex min-h-12 w-full items-center gap-2 p-3 text-left">
          <b className="min-w-0 flex-1">{sanitizeLogText(check.label)}</b>
          <Badge text={verdicts[check.result] ?? '未知'} tone={check.result === 'CONFLICT' ? 'bad' : check.result === 'PASS' ? 'ok' : 'warn'} />
          <ChevronDown className={cn('h-4 w-4 shrink-0', expanded && 'rotate-180')} />
        </button>
        {expanded && <div className="px-3 pb-3 leading-6 text-slate-700">
          <p className="whitespace-pre-wrap">{sanitizeLogText(check.reason || '未记录依据')}</p>
          <button type="button" className="inline-flex min-h-11 items-center text-sm font-medium text-blue-700" onClick={() => navigate(check.key === 'extra' ? 'DISCARD' : 'VIDEO')}>关联文件<ChevronRight className="h-4 w-4" /></button>
        </div>}
      </div>
    })}
  </div>
}

const kinds = { VIDEO: '正片', SUBTITLE: '字幕', RETAIN: '暂存保留', DISCARD: '待清理', UNKNOWN: '未识别' }
function result(lane: Pick<typeof lanes[number], 'verified' | 'failed' | 'pending'>, status: TaskExecutionFile['mount']): { text: string; tone: Tone } {
  if (status === 'VERIFIED') return { text: lane.verified, tone: 'ok' }
  if (status === 'FAILED') return { text: lane.failed, tone: 'bad' }
  if (status === 'PENDING') return { text: lane.pending, tone: 'active' }
  return { text: '未知', tone: 'neutral' }
}

function summary(file: TaskExecutionFile) {
  const lane = lanes.find(item => file[item.key] === 'FAILED')
    ?? lanes.find(item => file[item.key] === 'PENDING')
    ?? [...lanes].reverse().find(item => file[item.key] === 'VERIFIED')
  return lane ? result(lane, file[lane.key]) : result(lanes[0], null)
}

function FileDetail({ file, cleaned = false }: { file: TaskExecutionFile; cleaned?: boolean }) {
  return <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <b>{file.episode != null ? `第 ${episodeLabel(file.episode)} 集` : cleaned ? '已清理' : kinds[file.kind]}{file.ordinal != null && ` · #${file.ordinal}`}</b>
      <span className="text-xs">{file.bytes == null ? '大小未知' : `${file.bytes.toLocaleString()} 字节`}</span>
    </div>
    <p>{sanitizeLogText(file.source_path || '原路径未知')}</p>
    {file.target_name && <p className="font-medium text-slate-950">→ {sanitizeLogText(file.target_name)}</p>}
    {cleaned ? <p className="text-xs leading-5">已从暂存区清理，云端清单已确认</p>
      : file.reason && <p className="text-xs leading-5">{sanitizeLogText(file.reason)}</p>}
    {file.kind === 'VIDEO' && deliveryLanes([file]).map(lane => <div className="flex items-center justify-between border-t border-slate-200 pt-2" key={lane.key}>
      {lane.label}<Badge {...result(lane, file[lane.key])} />
    </div>)}
  </div>
}

export function Files({ execution, target, entering }: { entering?: boolean; execution?: TaskExecution | null; target: EvidenceTarget }) {
  const files = execution?.files ?? []
  const discarded = files.filter(file => file.kind === 'DISCARD')
  const removed = new Set(execution?.batches?.filter(batch => batch.operation === 'discard' && batch.confirmed != null && !batch.blocked)
    .flatMap(batch => batch.sources).filter(Boolean))
  const cleaned = new Set(discarded.filter(file => {
    let path = file.source_path
    while (path) {
      if (removed.has(path)) return true
      const slash = path.lastIndexOf('/')
      if (slash <= 0) break
      path = path.slice(0, slash)
    }
    return false
  }))
  const cleanupLabel = cleaned.size === 0 ? kinds.DISCARD : cleaned.size === discarded.length ? '已清理' : '附件清理'
  const missing = execution?.missing_episodes ?? []
  const available = (Object.keys(kinds) as FileKind[]).filter(kind => files.some(file => file.kind === kind) || (kind === 'VIDEO' && missing.length))
  const [filter, setFilter] = useState<FileKind | null>(null)
  const [selected, setSelected] = useState<number | null>(null)
  const motion = execution && motionScenes(execution).length > 0 && (!missing.length || !!execution.batches?.length || !!execution.milestones.T4)
  if (motion && !available.includes('VIDEO')) available.unshift('VIDEO')
  if (!available.length) return <p className="p-4 text-slate-600">暂无文件清单。</p>
  const kind = filter && available.includes(filter) ? filter : available.find(item => item === target) ?? (target === 'DISCARD' && available.includes('RETAIN') ? 'RETAIN' : available[0])
  const group = files.filter(file => file.kind === kind)
  const lane = lanes.find(item => item.key === target)
  const issue = lane && (group.find(file => file[lane.key] === 'FAILED') ?? group.find(file => file[lane.key] === 'PENDING'))
  const focus = issue ?? group.find(file => summary(file).tone === 'bad') ?? group.find(file => summary(file).tone === 'active')
  const rows = [
    ...group.map(file => ({ file, episode: file.episode, ...summary(file) })),
    ...missing.map(episode => ({ file: null, episode, text: '将缺失', tone: 'warn' as const })),
  ].sort((a, b) => (a.episode ?? Infinity) - (b.episode ?? Infinity))
  const row = (selected != null && rows[selected]) || rows.find(item => missing.length ? !item.file : item.file === focus) || rows[0]
  const legend = new Map<string, { count: number; tone: Tone }>()
  for (const item of rows) legend.set(item.text, { tone: item.tone, count: (legend.get(item.text)?.count ?? 0) + 1 })
  return <div className="space-y-4 p-3 sm:p-4">
    <div className="flex flex-wrap gap-1">
      {available.map(item => <button type="button" key={item} aria-pressed={item === kind} onClick={() => { setFilter(item); setSelected(null) }} className="min-h-11 rounded-lg px-2 text-xs font-medium text-slate-600 aria-pressed:bg-blue-50 aria-pressed:text-blue-900 sm:text-sm">
        {item === 'DISCARD' ? cleanupLabel : kinds[item]} {files.filter(file => file.kind === item).length}
      </button>)}
    </div>
    {kind !== 'VIDEO' ? group.map((file, index) => <FileDetail key={index} file={file} cleaned={cleaned.has(file)} />) : <>
      {motion ? <OrganizationMotion entering={entering} execution={execution} target={lane?.key} detail={file => <FileDetail file={file} />} /> : <>
      <div className="flex items-center justify-between"><h2 className="font-semibold">{rows.some(item => item.episode != null) ? '逐集核对' : '逐文件核对'}</h2>{execution?.season != null && <span>第 {execution.season} 季</span>}</div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(44px,1fr))] gap-2">
        {rows.map((item, index) => {
          const label = item.episode != null ? episodeLabel(item.episode) : `#${item.file?.ordinal ?? index + 1}`
          return <button type="button" key={index} aria-pressed={item === row} aria-label={`${item.episode != null ? `第 ${label} 集` : `文件 ${label}`} ${item.text}`} onClick={() => setSelected(index)} className={cn('min-h-11 rounded-lg border text-sm font-semibold aria-pressed:ring-2 aria-pressed:ring-slate-600 aria-pressed:ring-offset-1 sm:min-h-9', tones[item.tone])}>{label}</button>
        })}
      </div>
      <div className="flex flex-wrap gap-2">{Array.from(legend, ([text, item]) => <Badge key={text} text={`${text} ${item.count}`} tone={item.tone} />)}</div>
      {row.file ? <FileDetail file={row.file} /> : <p className="rounded-xl bg-amber-50 p-3 text-amber-900">原有第 {row.episode} 集，新包中没有对应视频。</p>}
      </>}
      {motion && !!missing.length && <p className="text-amber-800">新包缺少第 {missing.join('、')} 集</p>}
      <h3 className="font-semibold">本次任务交付耗时</h3>
      <dl className="grid grid-cols-3 gap-1 text-xs text-slate-600">
        {deliveryLanes(files).map(item => <div key={item.key}><dt>{item.label}</dt><dd className="mt-1 font-semibold text-slate-900">{duration(elapsed(execution?.milestones, item.from, item.to))}</dd></div>)}
      </dl>
    </>}
  </div>
}
