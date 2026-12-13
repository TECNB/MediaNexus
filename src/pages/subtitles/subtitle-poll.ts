import type { Video } from '@/types/local-subtitles'

export const POLL_SECONDS = 4

export function pollPending(
  check: (signal: AbortSignal) => Promise<Video[]>,
  update: (videos: Video[]) => void,
  failed: (error: unknown) => void,
) {
  const controller = new AbortController()
  const { signal } = controller
  let running = false
  async function tick() {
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
  }
  void tick()
  const timer = window.setInterval(tick, POLL_SECONDS * 1000)
  return () => {
    window.clearInterval(timer)
    controller.abort()
  }
}
