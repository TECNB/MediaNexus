import type { StrmTask } from '../types/strm'

export const STRM_POLL_INTERVAL_MS = 2000
export const STRM_STALE_AFTER_MS = 10000

export function strmUserMessage(message: string) {
  return message.replace(/AutoSymlink|\bAS\b/gi, 'STRM')
}

export function groupStrmTasks(tasks: StrmTask[]) {
  const groups = new Map<string, StrmTask[]>()
  for (const task of tasks) {
    const group = task.group || '其他'
    groups.set(group, [...(groups.get(group) ?? []), task])
  }
  return [...groups].map(([label, items]) => ({ label, tasks: items }))
}

export function isStrmSnapshotStale(fetchedAt: string | undefined, now: number) {
  const timestamp = fetchedAt ? Date.parse(fetchedAt) : NaN
  return !Number.isFinite(timestamp) || now - timestamp > STRM_STALE_AFTER_MS
}

export function strmRunningLabel(running: boolean | null, stale: boolean) {
  return stale || running === null ? '未知' : running ? '运行中' : '空闲'
}

export function nextStrmTab(index: number, key: string, count: number) {
  if (!count) return null
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === 'ArrowLeft' || key === 'ArrowUp') return (index - 1 + count) % count
  if (key === 'ArrowRight' || key === 'ArrowDown') return (index + 1) % count
  return null
}

// A single lane serializes requests even when a canceled transport settles late.
// Each activation owns its timer and signal; old generations cannot publish results.
export function createStrmPoller(
  poll: (signal: AbortSignal) => Promise<void>,
  schedule: (callback: () => void, delay: number) => ReturnType<typeof setTimeout> = setTimeout,
  cancel: (timer: ReturnType<typeof setTimeout>) => void = clearTimeout,
) {
  let active = false
  let disposed = false
  let generation = 0
  let controller: AbortController | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: Promise<void> = Promise.resolve()

  function clear() {
    if (timer !== null) cancel(timer)
    timer = null
    controller?.abort()
    controller = null
  }

  function enqueue(version: number) {
    pending = pending.then(async () => {
      if (disposed || !active || version !== generation) return
      const current = new AbortController()
      controller = current
      try {
        await poll(current.signal)
      } catch {
        // The caller renders request failures; cancellation must not stop the loop.
      } finally {
        if (controller === current) controller = null
        if (!disposed && active && version === generation) {
          timer = schedule(() => { timer = null; enqueue(version) }, STRM_POLL_INTERVAL_MS)
        }
      }
    })
  }

  return {
    setActive(value: boolean) {
      if (disposed) return
      active = value
      generation += 1
      clear()
      if (active) enqueue(generation)
    },
    dispose() {
      disposed = true
      active = false
      generation += 1
      clear()
    },
  }
}
