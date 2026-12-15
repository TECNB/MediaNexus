import { useEffect, useRef, useState, type ReactNode } from 'react'
import { RefreshCw, ArrowDown, Check, ChevronDown, ChevronRight, FileText, FileVideo, Folder, Pause, Play, RotateCcw, ShieldCheck, Trash2, TriangleAlert } from 'lucide-react'
import { useElapsedNow } from '@/lib/use-elapsed-time'
import { sanitizeLogText } from '@/lib/task-log'
import type { TaskExecution, TaskExecutionFile } from '@/types/task-center'
import { episodeLabel } from './execution-format'
import { playbackStart, batchState, confirmedFiles, deliveryProgress, fileKey, labels, motionScenes, sceneDuration, type Lane, type Scene } from './organization-motion'
import './organization-motion.css'

type Execution = { execution: TaskExecution }
const clean = (text?: string | null) => sanitizeLogText(text || '未记录')
const time = (value?: number | null) => value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '未知'
const episode = (file: TaskExecutionFile) => file.episode == null ? '#' + (file.ordinal ?? '—') : 'E' + episodeLabel(file.episode)
const leaf = (path?: string | null) => path?.split('/').pop()
const title = (scene: Scene) => labels[scene.operation] ?? '整理文件'

export function DeliveryMeters({ execution, open }: Execution & { open: (lane: Lane) => void }) {
  const progress = deliveryProgress(execution)
  if (!progress.some(item => item.started)) return null
  return <div className="organization"><div className="meters">
    {progress.map(({ key, label, status, count, total, started, failed }) =>
      <button type="button" key={key} className={'meter ' + (failed ? 'attention' : status === '已确认' ? 'good' : started ? 'now' : '')} onClick={() => open(key)}>
        <b>{label}</b><i><u style={{ width: (total ? count / total * 100 : 0) + '%' }} /></i>
        <small>{status} {started && total > 0 && status !== '未知' && count + '/' + total}</small>
      </button>)}
    <ChevronRight size={15} />
  </div></div>
}

const errors: Record<string, string> = {
  DELIVERY_OUTPUT_AMBIGUOUS: '多个播放入口指向同一正片，无法确认唯一入口。',
  DELIVERY_OUTPUT_CHANGED: '播放入口与已核验路径不一致。',
  DELIVERY_OUTPUT_INCOMPLETE: '尚未找到全部匹配的播放入口。',
  DELIVERY_OUTPUT_PENDING: '等待 STRM 输出，尚未完成核验。',
  DELIVERY_SOURCE_VIEW_PENDING: '生成服务尚未确认源文件清单。',
  DELIVERY_GENERATION_UNKNOWN: '生成请求结果未知，仅核查输出。',
  DELIVERY_GENERATION_NOT_SUBMITTED: '生成请求尚未提交。',
  DELIVERY_EMBY_PENDING: '按精确路径查询，仍有正片未收录。',
  DELIVERY_EMBY_UNAVAILABLE: '暂时无法核实 Emby 收录。',
  DELIVERY_NOTIFICATION_UNKNOWN: '通知结果未知，等待精确路径核验。',
  DELIVERY_COMPLETION_PENDING: '交付已核验，原任务收尾待确认。',
}

function RecentEvidence({ execution: e, pick }: Execution & { pick: (file: TaskExecutionFile) => void }) {
  const progress = deliveryProgress(e)
  const failed = progress.find(item => item.failed)
  const lane = failed ?? progress.find(item => item.key.toUpperCase() === e.phase) ?? [...progress].reverse().find(item => item.started)
  const file = lane?.failed ?? (lane?.count ? lane.pending : undefined)
  const blocked = e.batches?.find(b => b.blocked && !b.confirmed)
  const review = blocked || e.phase === 'REVIEW' || e.phase === 'STOPPED'
  const error = e.delivery_error
  if (!review && !failed && !error && !(lane?.pending && lane.checked)) return null
  const reason = review ? e.message : lane?.failed?.mount_issue || (error && errors[error]) || (failed ? failed.label + '核验失败' : e.message)
  const suggestion = blocked ? '核对新增对象与原整理计划，保留现场。'
    : lane?.key === 'mount' ? '核对挂载路径、文件类型和大小。'
    : lane?.key === 'strm' ? '核对生成回执、输出目录和指针实际目标。'
    : lane?.key === 'emby' ? '核对媒体库扫描状态与路径映射。' : '对照整理计划与最近执行日志。'
  return <div className="issueBox" role="status">
    <b><TriangleAlert size={16} />最近核查 · {time(review ? e.milestones.CHECKED : lane?.checked)}</b>
    {lane?.key === 'strm' && e.observations?.scan && <p>最近扫描 {time(e.observations.scan)}</p>}
    {file && <button type="button" className="text-left" onClick={() => pick(file)}>
      <code>{episode(file)} · {clean(file.target_name)} {file.pointer_name && clean(file.pointer_name)} ›</code>
    </button>}
    <p>{clean(reason)} {blocked && (blocked.operation === 'cleanup' ? '未删除暂存目录。' : '本批未执行写入。')}</p>
    <p><strong>排查建议　</strong>{suggestion}</p>
  </div>
}

function Comparison({ scene, file, videos }: { scene: Scene; file?: TaskExecutionFile; videos: TaskExecutionFile[] }) {
  const { batch: b, operation: op } = scene
  if (!b) return null
  const deleting = ['discard', 'cleanup', 'cleanupEmpty'].includes(op)
  const directory = ['directory', 'vacate'].includes(op)
  const moving = ['publish', 'publishFiles', 'supplement', 'gather'].includes(op)
  const kind = deleting ? 'delete' : directory ? 'directory' : moving ? 'move' : 'rename'
  const Icon = directory || op === 'publish' || op === 'cleanup' ? Folder : FileVideo
  const index = Math.max(0, b.sources.findIndex((path, i) => path === file?.source_path || (file?.target_name && leaf(b.targets[i]) === file.target_name)))
  const source = b.sources[index]
  const match = videos.find(video => video.source_path === source)
  const from = op === 'createTarget' ? '新建目录' : deleting ? b.sources.map(clean).join('、') : clean(op === 'rename' ? leaf(source) : source)
  const to = deleting ? videos.map(episode).join('、') || '正片清单未知' : clean(op === 'rename' ? leaf(b.targets[index]) : b.targets[index])
  return <>
    <div className={'compare ' + (b.blocked ? 'blocked' : kind)}>
      <div className="fileRow"><i><Icon /></i><div><small>{deleting ? '待清理范围' : directory ? '原目录' : moving ? '从' : '原文件名'} {match && episode(match)}</small><b className="from">{from}</b></div>{deleting && <Trash2 className="bin" />}</div>
      <div className="linkLine">{!deleting && <ArrowDown />}</div>
      <div className="fileRow"><i>{deleting ? <ShieldCheck /> : <Icon />}</i><div><small>{deleting ? '保留正片' : directory ? '新目录' : moving ? '到' : '目标名称'}</small><b className="dest">{to}</b></div></div>
      {moving && !b.blocked && <div className="moving"><Icon size={19} /></div>}
    </div>
    {!b.blocked && !b.confirmed && <div className="sweep"><i /></div>}
    <p className="caption">{op === 'publish' ? '整个目录一次移入，独立核对来源与目标。' : op === 'rename' ? '同批并发改名，核对清单后计数。' : deleting ? '删除前复核范围，清单变化时保留现场。' : '按实际批次核对清单。'}
      {!b.confirmed && !b.blocked && ' 登记 ' + time(b.registered)}
      {b.returned && ' 回执 ' + time(b.returned)} {b.confirmed && ' 核验 ' + time(b.confirmed)}</p>
  </>
}

function Proof({ execution: e, scene, file }: Execution & { scene: Scene; file?: TaskExecutionFile }) {
  const o = e.observations
  const m = e.milestones
  const op = scene.operation
  const name = file?.target_name
  const pointer = file?.pointer_name
  if (op === 'complete') return <div className="cleanup">{deliveryProgress(e).map(item =>
    <div key={item.key} className={item.status === '已确认' ? 'pass' : ''}><i>{item.status === '已确认' ? <Check /> : <ShieldCheck />}</i><b>{item.label} · {item.status}</b><strong>{item.count} / {item.total || '—'}</strong></div>)}</div>
  if (op === 'generate') return <div className="generation">
    <div><FileVideo /><span><small>源文件示例</small><b>{clean(name)}</b></span></div>
    <div className="genLink"><ArrowDown size={16} />生成请求已提交 · {time(m.T6)}</div>
    <div><FileText /><span><small>{pointer ? '最近扫描入口' : '预期入口示例 · 待核验'}</small><b>{pointer ? clean(pointer) : name ? <>{clean(name.replace(/\.[^.]+$/, ''))}<em>.strm</em></> : '未知'}</b></span></div>
  </div>
  const info = op === 'handoff' ? ['下载交接', '核对下载清单', '整理计划', m.T3 ? '清单已核对 · ' + time(m.T3) : e.message || '等待清单稳定']
    : op === 'final' ? ['正式清单', e.target_directory, '暂存与正式目录', m.T4 ? '终验通过 · ' + time(m.T4) : '等待核验']
    : op === 'mount' ? ['核对文件类型与大小', name, '正式发布清单 · 不试读视频', e.target_directory]
    : op === 'strm' ? [o?.existing ? '已有指针匹配 · 跳过生成' : m.T6 ? '生成已提交 · 核对输出' : '预查已有指针', pointer || '等待唯一播放入口', '核对实际指向', name]
    : [o?.indexed ? '已收录 · 跳过通知' : o?.notified ? 'Emby 已受理通知 · ' + time(o.notified) : '预查精确路径', pointer || name, '核对媒体库', m.T8 ? '收录已确认' : o?.notified ? '等待刷新与收录' : '等待收录确认']
  return <div className="proof">
    <div><FileText /><span><small>{info[0]}</small><b>{clean(info[1])}</b></span></div>
    <div className="sweep"><i /></div>
    <div><FileVideo /><span><small>{info[2]}</small><b>{clean(info[3])}</b></span></div>
  </div>
}

function usePlayback(scenes: Scene[], target?: Lane, entering?: boolean) {
  const last = scenes.length - 1
  const [cursor, setCursor] = useState(() => ({ index: playbackStart(scenes, target, entering), replay: 0 }))
  const [paused, pause] = useState(false)
  const index = Math.min(last, Math.max(0, cursor.index))
  const key = scenes[index]?.key + '-' + cursor.replay
  const remaining = useRef(sceneDuration)
  const more = index < last
  useEffect(() => { remaining.current = sceneDuration }, [key])
  useEffect(() => {
    if (paused || !more) return
    const start = performance.now()
    const timer = window.setTimeout(() => {
      setCursor(current => ({ ...current, index: index + 1 }))
    }, remaining.current)
    return () => {
      window.clearTimeout(timer)
      remaining.current = Math.max(0, remaining.current - (performance.now() - start))
    }
  }, [key, index, more, paused])
  function seek(next: number) {
    setCursor(current => ({ index: next, replay: current.replay + 1 }))
    pause(false)
  }
  return { index, key, paused, pause, seek }
}

function LiveVerification({ check }: { check: NonNullable<TaskExecution['verification']> }) {
  const now = useElapsedNow(true)
  const seconds = Math.floor(Math.max(0, now - check.started) / 1000)
  return <div className="my-3 rounded-xl border border-blue-100 bg-blue-50/60 px-3 py-2.5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-1">
      <strong className="flex items-center gap-2 text-blue-900" aria-live="polite">
        <RefreshCw size={15} className="motion-safe:animate-spin" />{clean(check.label)}
      </strong>
      <span className="text-xs text-slate-600">已用 {seconds} 秒{check.timeout_ms != null && <> · 轮询上限 {Math.ceil(check.timeout_ms / 1000)} 秒</>}</span>
    </div>
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs leading-5 text-slate-700">
      {check.total > 0 && <span>本轮已核对 {check.matched}/{check.total} 个文件</span>}
      {check.location && <span>正在读取{clean(check.location)}</span>}
      {check.rounds > 0 && <span>第 {check.rounds} 轮核验</span>}
      <span>已强刷 {check.forced} 次</span>
    </div>
    {check.error && <p className="mt-1 text-xs leading-5 text-amber-800">最近异常 · {clean(check.error)}</p>}
  </div>
}

export function OrganizationMotion({ execution: e, target, detail, entering }: Execution & {
  entering?: boolean
  target?: Lane
  detail: (file: TaskExecutionFile) => ReactNode
}) {
  const scenes = motionScenes(e)
  const { index, key, paused, pause, seek } = usePlayback(scenes, target, entering)
  const [pin, pick] = useState<string | null>(null)
  const videos = e.files.filter(file => file.kind === 'VIDEO').sort((a, b) => (a.episode ?? Infinity) - (b.episode ?? Infinity))
  const selected = videos.find((file, i) => fileKey(file) + i === pin)
  const current = scenes[scenes.length - 1]
  const scene = scenes[index]
  const progress = deliveryProgress(e)
  const failed = progress.find(lane => lane.failed)
  const lane = failed ?? progress.find(item => item.key === scene?.lane)
  const lastChecked = lane ?? [...progress].reverse().find(item => item.started)
  const focus = selected ?? lane?.failed ?? lane?.pending ?? videos[0]
  const totals = confirmedFiles(e)
  const rename = scenes.findIndex(item => item.operation === 'rename' && selected?.source_path && item.batch?.sources.includes(selected.source_path))
  const batches = e.batches ?? []
  const sections = ['discard', 'rename', 'directory', 'publish', 'cleanup', 'mount']
  const section = (op: string) => ['publishFiles', 'supplement', 'gather', 'createTarget'].includes(op) ? 'publish'
    : op === 'vacate' ? 'directory' : ['cleanupEmpty', 'final'].includes(op) ? 'cleanup'
    : ['generate', 'strm', 'emby', 'complete'].includes(op) ? 'mount' : op
  const live = e.phase === 'ORGANIZING' ? e.verification : null
  const following = live && !paused && scene === current
  const latest = failed ? failed.label + '核验失败' : e.phase === 'REVIEW' || e.phase === 'STOPPED' ? '整理待核查'
    : e.phase === 'REJECTED' ? '已停止整理'
    : e.milestones.T8 ? '入库已确认'
    : e.phase === 'STRM' && e.milestones.T6 ? 'STRM 已提交 · 等待输出核验'
    : e.phase === 'EMBY' && e.observations?.notified ? 'Emby 已受理 · 等待收录'
    : e.phase === 'ORGANIZING' && !batches.length && e.milestones.T3 ? '整理计划已形成 · 等待发布核查'
    : e.phase?.endsWith('_CONFIRM') ? '等待确认整理计划' : current?.batch ? title(current) + ' · ' + batchState(current.batch)
    : current ? title(current) : e.message
  return <div className={'organization motion' + (paused ? ' paused' : '')}>
    <RecentEvidence execution={e} pick={file => pick(fileKey(file) + videos.indexOf(file))} />
    {scene && <section className="op">
      <div className="chapters">{sections.map((op, i) => {
        const at = scenes.findIndex(item => section(item.operation) === op)
        return <button type="button" key={op} disabled={at < 0 && !(following && section(live.operation) === op)} onClick={() => seek(at < 0 ? scenes.length - 1 : at)} aria-pressed={section(following ? live.operation : scene.operation) === op}
          className={at >= 0 && at < index ? 'passed' : ''}>{['排除', '改文件名', '改目录名', '移入', '清理', '入库'][i]}</button>
      })}</div>
      {progress.some(item => item.started) && <div className="lanes">{['mount', 'generate', 'strm', 'emby'].map((op, i) => {
        if (op === 'mount' && !progress.some(item => item.key === 'mount')) return null
        const at = scenes.findIndex(item => item.operation === op)
        return <button type="button" key={op} disabled={at < 0} aria-pressed={scene.operation === op} onClick={() => seek(at)}>{['挂载', '生成 STRM', '核验指针', 'Emby'][i]}</button>
      })}</div>}
      {live && <LiveVerification key={live.started} check={live} />}
      {!live && <div className="opTitle"><strong aria-live="polite">{clean(latest)}</strong><span>{paused ? '展示已暂停' : scene !== current ? '历史动作' : '最新记录'}</span></div>}
      <div key={key} style={{ '--len': sceneDuration / 1000 } as React.CSSProperties}>
        <p className="mb-2 text-xs text-slate-600">{live ? paused ? '回放已暂停' : scene === current ? '最近记录' : '历史动作' : '展示'} · {title(scene)} {scene.batch && <> · 第 {batches.indexOf(scene.batch) + 1} 批 · {Math.max(scene.batch.sources.length, scene.batch.targets.length)} 项 · {batchState(scene.batch)}</>}</p>
        {scene.batch ? <Comparison scene={scene} videos={videos} file={focus} /> : <Proof scene={scene} execution={e} file={focus} />}
      </div>
      <div className="opFoot">
        <button type="button" onClick={() => pause(!paused)}>{paused ? <Play /> : <Pause />}{paused ? '继续' : '暂停'}</button>
        <button type="button" onClick={() => seek(index)}><RotateCcw />回放本段</button>
        <button type="button" onClick={() => seek(scene === current ? 0 : scenes.length - 1)}>{scene === current ? '从头回看' : '回到最新'}</button>
        {lastChecked && <span>最近核验 {time(lastChecked.checked)}</span>}
      </div>
    </section>}
    {videos.length > 0 && <>
      <div className="rowHead"><strong>{videos.some(file => file.episode != null) ? '逐集核对' : '逐文件核对'}</strong>
        {lane ? <span>{lane.label} 已确认 <b>{lane.count}/{lane.total}</b></span> : <>
          <span>已改名 <b>{batches.length ? totals.renamed : '—'}/{videos.length}</b></span>
          <span>已移入 <b>{batches.length || e.milestones.T4 ? totals.moved : '—'}/{videos.length}</b></span>
        </>}
      </div>
      <div className="episodeGrid">{videos.map((file, i) => {
        const state = lane && file[lane.key]
        const warn = state === 'FAILED' || (state === 'PENDING' && lane?.checked && lane.count > 0)
        const good = state === 'VERIFIED' || (!lane && totals.moved === videos.length)
        return <button type="button" key={fileKey(file) + i} className={warn ? 'badCell' : good ? 'goodCell' : ''}
          aria-pressed={file === (selected ?? lane?.failed ?? lane?.pending)} onClick={() => pick(file === selected ? null : fileKey(file) + i)}>
          {warn ? '! ' : good && <Check />}{file.episode == null && file.ordinal == null ? '#' + (i + 1) : episode(file)}
        </button>
      })}</div>
      {selected ? <><div className="selection"><button type="button" onClick={() => pick(null)}>收起详情</button>
        {rename >= 0 && <button type="button" onClick={() => seek(rename)}>查看这一集改名</button>}</div>{detail(selected)}</>
        : <p className="hint">点选文件查看路径、大小和交付状态。</p>}
    </>}
    {!!batches.length && <details className="history"><summary>整理记录 <ChevronDown /></summary>
      {batches.map((batch, i) => <button type="button" key={batch.key} onClick={() => seek(scenes.findIndex(item => item.key === batch.key))}>
        <span>第 {i + 1} 批 · {labels[batch.operation]} · {clean(batch.sources.map(leaf).join('、') || batch.targets[0])}
          {batch.sources.length > 0 && batch.targets.length > 0 && ' → ' + clean(batch.targets.map(leaf).join('、'))}</span>
        <span>{time(batch.registered)} · {batchState(batch)}</span>
      </button>)}
    </details>}
  </div>
}
