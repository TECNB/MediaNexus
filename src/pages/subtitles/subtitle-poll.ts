import type { Video } from '@/types/local-subtitles'

export function pollPending(
  check: (signal: AbortSignal) => Promise<Video[]>,
  update: (videos: Video[]) => void,
  failed: (error: unknown) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  let running = false
  const timer = window.setInterval(async () => {
    if (running || signal.aborted) return
    running = true
    try {
      const result = await check(signal)
      if (!signal.aborted) update(result)
    } catch (error) {
      if (!signal.aborted) failed(error)
    } finally {
      running = false
    }
  }, 8000)
  return () => {
    window.clearInterval(timer)
    controller.abort()
  }
}
