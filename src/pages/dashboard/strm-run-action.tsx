import { useEffect, useRef, useState } from 'react'
import { Loader2, Play } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { runStrmTask, StrmRunRejectedError } from '@/lib/api/strm'
import { hasNewStrmCompletion, strmCompletionMarker } from './strm-run-state'
import type { StrmRunResult, StrmTask } from '@/types/strm'

type RunState = { pending: boolean; result?: StrmRunResult; error?: string; observedRunning?: boolean; rejected?: boolean; baseline: string }

function requestUuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function StrmRunAction({ task, stale, logText, onSubmitted }: { task: StrmTask; stale: boolean; logText: string; onSubmitted: () => void }) {
  const [confirmTaskId, setConfirmTaskId] = useState<string | null>(null)
  const [runs, setRuns] = useState<Record<string, RunState>>({})
  const submittingRef = useRef(new Set<string>())
  const run = runs[task.id]
  const blocked = stale || task.running !== false || run?.pending || (!!run?.result && run.result.status !== 'SKIPPED') || (!!run?.error && !run.rejected)

  useEffect(() => setConfirmTaskId(null), [task.id])


  useEffect(() => {
    if (!run || run.pending || stale) return
    if (task.running === true && !run.observedRunning) {
      setRuns(current => ({ ...current, [task.id]: { ...current[task.id], observedRunning: true } }))
    } else if (task.running === false && (run.observedRunning || hasNewStrmCompletion(run.baseline, logText))) {
      setRuns(current => {
        const next = { ...current }
        delete next[task.id]
        return next
      })
    }
  }, [run, stale, task.id, task.running, logText])
  async function submit() {
    if (blocked || submittingRef.current.has(task.id)) return
    const taskId = task.id
    const baseline = strmCompletionMarker(logText)
    submittingRef.current.add(taskId)
    setConfirmTaskId(null)
    setRuns(current => ({ ...current, [taskId]: { pending: true, baseline } }))
    try {
      const result = await runStrmTask(taskId, requestUuid())
      setRuns(current => ({ ...current, [taskId]: { pending: false, result, baseline } }))
    } catch (error) {
      setRuns(current => ({ ...current, [taskId]: { pending: false, baseline, rejected: error instanceof StrmRunRejectedError, error: error instanceof Error ? error.message : '提交结果待核实，请查看任务状态与日志。' } }))
    } finally {
      submittingRef.current.delete(taskId)
      onSubmitted()
    }
  }

  return <div className="shrink-0 space-y-2">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <p className="text-xs text-slate-500">运行会扫描此任务已配置的目录并生成 STRM。</p>
      <Button type="button" className="min-h-11 bg-sky-700 text-white hover:bg-sky-800" disabled={blocked} onClick={() => setConfirmTaskId(task.id)}>
        {run?.pending ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Play aria-hidden="true" className="h-4 w-4" />}
        {run?.pending ? '正在提交…' : task.running === true ? '任务运行中' : '运行此任务'}
      </Button>
    </div>
    <details className="text-xs text-slate-600">
      <summary className="cursor-pointer py-1">查看扫描范围（任务分组：{task.group}）</summary>
      {task.sourcePath && <p className="break-all py-1">扫描目录：{task.sourcePath}</p>}
      {task.outputPath && <p className="break-all py-1 text-slate-500">输出目录：{task.outputPath}</p>}
      {task.group === '原账号' && <p className="py-1 text-slate-500">“原账号”为旧任务来源；当前实际范围以扫描目录为准，From-Original 已迁至 B 盘。</p>}
    </details>
    {(stale || task.running === null) && <p className="text-xs text-amber-800">状态尚未确认，更新后才能运行。</p>}
    {confirmTaskId === task.id && <div className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm text-sky-950" role="group" aria-label="确认运行所选 STRM 任务">
      <p className="break-words font-medium">确认运行「{task.label}」？</p>
      <p className="mt-1 text-xs">仅提交当前任务，不修改账号、任务配置或其他任务。运行结果以状态和日志为准。</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button type="button" disabled={blocked} onClick={() => void submit()}>确认运行</Button>
        <Button type="button" variant="outline" onClick={() => setConfirmTaskId(null)}>取消</Button>
      </div>
    </div>}
    {run?.result && <p role="status" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700">
      {run.result.message} {run.result.status === 'SUBMITTED' ? '请求已提交，不代表扫描或生成完成；请查看后续状态与日志。' : run.result.status === 'UNKNOWN' ? '请先核对状态与日志，勿重复提交。' : ''}
    </p>}
    {run?.error && <p role="alert" className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">{run.error} {run.rejected ? '本次未提交，可在状态就绪后重新确认。' : '请先核对状态与日志，勿重复提交。'}</p>}
  </div>
}
