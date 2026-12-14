import type { PublicationBatch, TaskExecution, TaskExecutionFile } from '@/types/task-center'

export const lanes = [
  { key: 'mount', label: 'CD2 挂载', verified: '文件已核验', failed: '文件核验失败', pending: '待核验', from: 'T4', to: 'T5' },
  { key: 'strm', label: 'STRM', verified: '指针正确', failed: '指针失败', pending: '待核验', from: 'T5', to: 'T7' },
  { key: 'emby', label: 'Emby', verified: '已收录', failed: '收录失败', pending: '待收录', from: 'T7', to: 'T8' },
] as const
export type Lane = typeof lanes[number]['key']

export const labels: Record<string, string> = {
  discard: '排除清理', rename: '改文件名', gather: '暂存归拢', directory: '改目录名',
  publish: '整目录移入', publishFiles: '按文件移入', supplement: '按文件补入', cleanup: '清理暂存',
  vacate: '暂移空目录', cleanupEmpty: '清理空目录', createTarget: '创建目标目录',
  handoff: '核对下载清单', final: '终验正式清单', mount: '核对挂载属性与大小',
  generate: '批量生成 STRM', strm: '核验指针与唯一性', emby: '按精确路径核对收录', complete: '入库已确认',
}

export function batchState(batch: PublicationBatch) {
  if (batch.confirmed != null) return '清单已确认'
  if (batch.blocked) return '写前核对未通过 · 未执行'
  return batch.returned != null ? '已收到回执 · 待核验' : '已登记 · 写入结果待核实'
}

export function deliveryLanes(files: TaskExecutionFile[]) {
  const videos = files.filter(file => file.kind === 'VIDEO')
  if (!videos.length || !videos.every(file => file.mount === 'SKIPPED')) return lanes
  return [{ ...lanes[1], from: 'T4' }, lanes[2]] as const
}

export function deliveryProgress(e: TaskExecution) {
  const files = e.files.filter(file => file.kind === 'VIDEO')
  const visible = deliveryLanes(files)
  const phase = visible.findIndex(lane => lane.key.toUpperCase() === e.phase)
  return visible.map(({ key, label, from, to }, index) => {
    const count = files.filter(file => file[key] === 'VERIFIED').length
    const failed = files.find(file => file[key] === 'FAILED')
    const checked = e.observations?.[key] ?? e.milestones[to]
    // 新建交付行一次性初始化三个 PENDING，不能据此认定后续环节已经开始。
    const started = !!(failed || count || checked || e.milestones[from] || phase >= index ||
      e.phase === 'COMPLETE' || (key === 'strm' && e.milestones.T6))
    const pending = files.find(file => file[key] === 'PENDING')
    const status = failed ? '核验失败' : count && count === files.length ? '已确认'
      : !started ? (phase >= 0 || e.milestones.T4 ? '未开始' : '未知')
      : pending ? '等待核验' : '未知'
    return { key, label, count, total: files.length, status, started, checked, failed, pending: started ? pending : undefined }
  })
}

export type Scene = { key: string; operation: string; batch?: PublicationBatch; lane?: Lane }

export function motionScenes(e: TaskExecution): Scene[] {
  const m = e.milestones
  const scenes: Scene[] = []
  const add = (operation: string, lane?: Lane) => scenes.push({ key: operation, operation, lane })
  const batches = e.batches ?? []
  if (m.T2 || m.T3 || batches.length || e.phase === 'ORGANIZING') add('handoff')
  for (const batch of batches) scenes.push({ key: batch.key, operation: batch.operation, batch })
  if (m.T4) add('final')
  const progress = deliveryProgress(e)
  const started = (key: Lane) => progress.some(item => item.key === key && item.started)
  if (started('mount')) add('mount', 'mount')
  if (m.T6) add('generate', 'strm')
  if (started('strm')) add('strm', 'strm')
  if (started('emby')) add('emby', 'emby')
  if (m.T8 && !progress.some(item => item.failed)) add('complete', 'emby')
  return scenes
}

export function fileKey(file: TaskExecutionFile) {
  return JSON.stringify([file.ordinal, file.source_path, file.target_name, file.episode])
}

export function confirmedFiles(e: TaskExecution) {
  const videos = e.files.filter(file => file.kind === 'VIDEO')
  const batches = (e.batches ?? []).filter(b => b.confirmed != null)
  const renamed = new Set(batches.filter(b => b.operation === 'rename').flatMap(b => b.sources))
  const moved = new Set(batches.filter(b => ['supplement', 'publishFiles'].includes(b.operation))
    .flatMap(b => b.targets.map(path => path.split('/').pop())))
  const whole = e.milestones.T4 != null || batches.some(b => b.operation === 'publish')
  return {
    renamed: videos.filter(file => file.source_path && renamed.has(file.source_path)).length,
    moved: whole ? videos.length : videos.filter(file => file.target_name && moved.has(file.target_name)).length,
  }
}

export function autoFiles(step: string, previousStep: string | undefined, selected: boolean) {
  return !selected && (step === 'ORGANIZE' ||
    (!!previousStep && ['CREATE', 'DOWNLOAD'].includes(previousStep) && ['DELIVER', 'FINISH'].includes(step)))
}

// 每个动作独立计时，轮询只追加可回看的证据，不能改变已播放的时长。
export const sceneDuration = 3200
export function playbackStart(scenes: Scene[], target?: Lane, entering = false) {
  if (entering) return 0
  const requested = scenes.findIndex(scene => scene.lane === target && !!target)
  return requested < 0 ? scenes.length - 1 : requested
}

// 仅在详情轮询已核对尝试身份后调用。只合并只读证据，权限、版本及决策以新响应为准。
export function retainEvidence(previous: TaskExecution | null | undefined, next: TaskExecution | null | undefined) {
  if (!previous || !next) return next
  const byFile = new Map(previous.files.map(file => [fileKey(file), file]))
  return {
    ...next,
    batches: next.batches ?? previous.batches,
    milestones: { ...previous.milestones, ...next.milestones },
    observations: { ...previous.observations, ...next.observations },
    files: next.files.map(file => {
      const prior = byFile.get(fileKey(file))
      if (!prior) return file
      return { ...file, mount: file.mount ?? prior.mount, strm: file.strm ?? prior.strm, emby: file.emby ?? prior.emby }
    }),
  }
}
