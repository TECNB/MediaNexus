import type { OpenListTaskCenterLog } from '@/types/task-center'

export const taskStages = [
  { key: 'created', label: '已创建' },
  { key: 'downloading', label: '下载中' },
  { key: 'organizing', label: '整理中' },
  { key: 'delivery', label: '入库中' },
  { key: 'succeeded', label: '已完成' },
] as const
export type TaskStage = typeof taskStages[number]['key']
export type TaskLogSnapshot = {
  id: string
  status: string
  stage: string
  created_at: string | null
  finished_at?: string | null
  pending_explanation?: string | null
  progress_summary?: string
  error_message?: string | null
}

export function isTechnicalLog(log: OpenListTaskCenterLog) {
  return log.level.toUpperCase() === 'DEBUG' || /^debug(?:$|[._:/-])/i.test(log.stage)
}

export function isWarningLog(log: OpenListTaskCenterLog) {
  return /^(WARN|WARNING|ERROR|FATAL)$/i.test(log.level)
}

export function taskStage(stage: string): TaskStage | null {
  const ltxStage = stage.toLowerCase()
  if (ltxStage === 'ltx_ready' || ltxStage === 'ltx_submit_intent') return 'created'
  if (ltxStage === 'ltx_downloading') return 'downloading'
  if (/^ltx_(downloaded|verified|backup_intent|backed_up|move_intent|moved|rename_intent|published|restore_original_intent)$/.test(ltxStage)) return 'organizing'
  if (/^ltx_(delivery_intent|delivering|delivered|delete_backup_intent|backup_deleted|delete_temp_intent|temp_deleted)$/.test(ltxStage)) return 'delivery'
  if (ltxStage === 'ltx_done') return 'succeeded'
  if (ltxStage === 'organization_recovery') return 'organizing'
  if (ltxStage === 'strm_delivery') return 'delivery'
  if (/^(identity_confirm|replace_confirm|missing_confirm|review|stopped|rejected)$/.test(ltxStage)) return 'organizing'
  const prefix = stage.toLowerCase().split(/[._:/-]/)[0]
  if (prefix === 'submitted' || prefix === 'download') return 'downloading'
  if (prefix === 'done' || prefix === 'success') return 'succeeded'
  return taskStages.find(item => item.key === prefix)?.key ?? null
}

const phaseNames: Record<string, string> = {
  identity_confirm: '核对作品身份', replace_confirm: '核对替换版本', missing_confirm: '核对缺集',
  review: '整理结果待核查', rejected: '已停止', stopped: '整理异常', delivery_failed: '交付失败',
  strm_delivery: '入库', organization_recovery: '整理恢复', organization_identity_isolated: '身份待核查',
  submission_safety: '提交前检查', download_recovery: '恢复下载', download_unsettled: '下载结果待核实',
  organize: '整理', organization_recovery_evidence: '整理恢复依据', pilot_reconciliation: '核对整理结果',
  partial_success: '部分完成', scheduling: '等待调度', planning: '制定计划', submitted: '已提交', failed: '执行失败', interrupted: '执行中断',
  mount: '挂载核验', strm: '播放指针核验', emby: '收录核验', complete: '完成',
}

export function logStageLabel(stage: string) {
  return phaseNames[stage.toLowerCase()] ?? taskStages.find(item => item.key === taskStage(stage))?.label ?? '其他执行记录'
}

export function isTaskDelivering(task: Pick<TaskLogSnapshot, 'id' | 'status' | 'stage'>, logs: OpenListTaskCenterLog[] = []) {
  return task.status === 'ORGANIZING' && (
    taskStage(task.stage) === 'delivery' || (task.stage !== 'organization_recovery' && logs.some(log => log.task_id === task.id && !isTechnicalLog(log) && taskStage(log.stage) === 'delivery'))
  )
}

function timestamp(value: string | null | undefined) {
  if (!value) return null
  const result = Date.parse(value)
  return Number.isFinite(result) ? result : null
}

export function aggregateTaskLogs(task: TaskLogSnapshot, logs: OpenListTaskCenterLog[], complete: boolean) {
  const ordered = [...logs].filter(log => log.task_id === task.id).sort((a, b) => a.id - b.id)
  const issues = ordered.filter(isWarningLog)
  const normal = ordered.filter(log => !isTechnicalLog(log) && !isWarningLog(log) && log.message.trim() && !/保留原失败历史/.test(log.message))
  const stageLogs = taskStages.map(stage => stage.key === 'succeeded' && task.status !== 'SUCCEEDED' ? [] : normal.filter(log => taskStage(log.stage) === stage.key))
  let currentStage = taskStage(task.stage)
  if (task.status === 'SUCCEEDED') currentStage = 'succeeded'
  else {
    if (currentStage === 'succeeded') currentStage = null
    const fallback: Record<string, TaskStage> = { PENDING: 'created', SUBMITTED: 'downloading', DOWNLOADING: 'downloading', ORGANIZING: 'organizing' }
    currentStage ??= fallback[task.status] ?? null
    if (isTaskDelivering(task, ordered)) currentStage = 'delivery'
  }
  const observedOrder = normal.map(log => taskStages.findIndex(stage => stage.key === taskStage(log.stage))).filter(index => index >= 0)
  const resumed = new Set(observedOrder.filter((value, index) => index > 0 && value < observedOrder[index - 1]))
  const currentIndex = taskStages.findIndex(stage => stage.key === currentStage)
  const starts = stageLogs.map((entries, index) => timestamp(index === 0 ? task.created_at ?? entries[0]?.created_at : entries[0]?.created_at))
  return {
    currentStage,
    issues,
    stages: taskStages.map((stage, index) => {
      const entries = stageLogs[index]
      const latest = stage.key === 'created' && entries.length > 1 && entries[entries.length - 1].stage.toLowerCase() === 'ltx_submit_intent'
        ? entries[0] : entries[entries.length - 1]
      const hasEvidence = ordered.some(log => !isTechnicalLog(log) && taskStage(log.stage) === stage.key)
      const emptyMessage = task.status === 'SUCCEEDED' && stage.key === 'succeeded' ? '任务已完成。'
        : task.status === 'SUCCEEDED' && complete && !hasEvidence ? '旧任务未记录此阶段'
          : currentIndex >= 0 && index > currentIndex && !hasEvidence ? '尚未开始' : '尚无阶段记录。'
      let message = latest?.message.trim() || emptyMessage
      if (stage.key === currentStage && task.pending_explanation?.trim()) message = task.pending_explanation
      else if (stage.key === currentStage && !latest && task.progress_summary?.trim()) message = task.progress_summary
      const start = starts[index]
      const end = starts[index + 1]
      const durationMs = complete && !resumed.has(index) && !resumed.has(index + 1) && entries.length > 0 && start !== null && end != null && end >= start ? end - start : null
      return {
        ...stage, message: sanitizeLogText((resumed.has(index) ? '阶段重新进入，详见原任务日志 · ' : '') + message),
        detail: latest?.detail ? structuredLogDetail(latest.detail) : '',
        observed: (stage.key !== 'succeeded' && entries.length > 0) || (stage.key === 'created' && !!task.created_at) || (stage.key === 'succeeded' && task.status === 'SUCCEEDED'),
        completed: stage.key === 'succeeded' ? task.status === 'SUCCEEDED' : entries.length > 0 && (task.status === 'SUCCEEDED' || currentIndex > index),
        timestamp: latest?.created_at ?? (stage.key === 'created' ? task.created_at : stage.key === 'succeeded' && task.status === 'SUCCEEDED' ? task.finished_at ?? null : null),
        durationMs,
      }
    }),
  }
}

// Free text is untrusted. Suppress an entire credential-bearing value rather than
// guessing where a password, cookie header, or authorization value ends.
const sensitiveText = /(?:token|cookie|authorization|authentication|\bauth\b|password|passwd|pwd|secret|api[ _-]?key|credential|signed[ _-]?url|webhook|signature|(?:^|[?&\s])(?:sig|sign)\s*=|口令|密码|令牌|凭据)/i
export function sanitizeLogText(value: string): string {
  let decoded = value
  for (let i = 0; i < 2; i++) {
    try { const next = decodeURIComponent(decoded); if (next === decoded) break; decoded = next } catch { break }
  }
  if (sensitiveText.test(decoded)) return '[包含凭据或敏感字段，已隐藏]'
  return decoded
    .replace(/\b(?:[a-z]+_confirm|delivery_failed|strm_delivery|organization_recovery|organization_identity_isolated)\b/gi, logStageLabel)
    .replace(/(?:https?:\/\/|magnet:|ed2k:\/\/)[^\s<>"']*/gi, '[链接已脱敏]')
    .replace(/\?[^\s<>"']*/g, '[查询参数已脱敏]')
    .replace(/\bBearer\s+\S+/gi, '[认证信息已隐藏]')
}

const detailLabels: Record<string, string> = {
  schema_version: '记录版本', provider: '服务', method: '请求方法', endpoint: '接口',
  duration_ms: '耗时（毫秒）', http_status: 'HTTP 状态', result: '结果',
  request_id: '请求 ID', operation_id: '操作 ID', count: '数量', attempt: '尝试次数',
  reason: '原因', next_check_at: '下次检查时间', event_at: '事件时间',
  file_id: '文件 ID', source_path: '源路径', target_path: '目标路径', parent_id: '父目录 ID',
}

function safeEndpoint(value: string) {
  // Endpoint paths are useful for diagnosis; credentials, queries and fragments are not.
  const path = value.split(/[?#]/)[0]
  if (/^https?:\/\//i.test(path)) {
    try {
      const url = new URL(path)
      return sanitizeLogText(`${url.host}${url.pathname}`)
    } catch { return '[接口地址已隐藏]' }
  }
  return sanitizeLogText(path)
}

function safeDetailValue(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[嵌套内容已省略]'
  if (typeof value === 'string') return sanitizeLogText(value)
  if (typeof value === 'number' || typeof value === 'boolean' || value === null) return value
  if (Array.isArray(value)) return value.map(item => safeDetailValue(item, depth + 1))
  if (typeof value !== 'object') return null
  return Object.fromEntries(Object.entries(value).filter(([key]) => Object.prototype.hasOwnProperty.call(detailLabels, key)).map(([key, item]) => [key, key === 'endpoint' && typeof item === 'string' ? safeEndpoint(item) : safeDetailValue(item, depth + 1)]))
}

export function structuredLogDetail(detail: string | null) {
  if (!detail) return ''
  try {
    const parsed: unknown = JSON.parse(detail)
    const safe = safeDetailValue(parsed)
    if (safe && typeof safe === 'object' && !Array.isArray(safe)) {
      const fields = Object.entries(safe)
      return fields.length > 0 ? fields.map(([key, value]) => `${detailLabels[key]}：${typeof value === 'object' ? JSON.stringify(value, null, 2) : String(value)}`).join('\n') : '[无可展示的安全字段]'
    }
    return typeof safe === 'string' ? safe : JSON.stringify(safe, null, 2)
  } catch {
    return sanitizeLogText(detail)
  }
}

export function formatLogTime(value: string | null) {
  if (!value || timestamp(value) === null) return '未记录时间'
  // Keep the source precision, timezone and milliseconds; never manufacture .000.
  return value.replace('T', ' ')
}

export function exportTaskLogs(taskId: string, logs: OpenListTaskCenterLog[], capturedAt: string) {
  const entries = logs.filter(log => log.task_id === taskId).sort((a, b) => a.id - b.id).map(log => ({
    id: log.id,
    level: sanitizeLogText(log.level),
    stage: sanitizeLogText(log.stage),
    message: sanitizeLogText(log.message),
    detail: structuredLogDetail(log.detail),
    created_at: log.created_at && timestamp(log.created_at) !== null ? log.created_at : null,
  }))
  return JSON.stringify({
    task_id: sanitizeLogText(taskId), captured_at: capturedAt,
    scope: '完整可读取历史（截至本次读取的最新记录，包含 DEBUG；不受显示筛选影响）',
    through_log_id: entries[entries.length - 1]?.id ?? null,
    notice: '已按安全字段白名单和文本规则脱敏；旧任务未采集的技术日志无法补录。活跃任务后续记录不在此快照中。',
    logs: entries,
  }, null, 2)
}

type HistoryPage = { logs: OpenListTaskCenterLog[]; has_older: boolean; has_newer: boolean }
export async function collectTaskLogHistory(
  taskId: string,
  readPage: (params: { beforeId?: number; limit: number }) => Promise<HistoryPage>,
  latestPage?: HistoryPage,
) {
  const byId = new Map<number, OpenListTaskCenterLog>()
  let beforeId: number | undefined
  let throughId: number | null = null
  do {
    const page: HistoryPage = beforeId === undefined && latestPage ? latestPage : await readPage({ beforeId, limit: 100 })
    if (beforeId === undefined && page.has_newer) throw new Error('未读取到最新日志，不能导出完整历史，请重试。')
    if (page.logs.some(log => log.task_id !== taskId)) throw new Error('日志任务不一致，已停止读取。')
    const ids = page.logs.map(log => log.id)
    const minId = ids.length ? Math.min(...ids) : null
    const cursor = beforeId
    if (cursor !== undefined && (minId === null || minId >= cursor || ids.some(id => id >= cursor))) throw new Error('历史日志分页未前进，未生成不完整导出。')
    if (throughId === null && ids.length) throughId = Math.max(...ids)
    for (const log of page.logs) byId.set(log.id, log)
    if (!page.has_older) break
    if (minId === null) throw new Error('历史日志分页为空，无法确认完整历史。')
    beforeId = minId
  } while (beforeId !== undefined)
  return { logs: [...byId.values()].sort((a, b) => a.id - b.id), throughId }
}
