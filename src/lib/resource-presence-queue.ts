import type {
  MediaLibraryPresenceData,
  MediaLibraryPresenceParams,
} from '@/types/resources'

export type MediaLibraryPresenceManualCategory = 'MOVIE' | 'TV' | 'ANIME'

export type MediaCardPresenceState =
  | { status: 'checking' }
  | {
      status: 'in_library'
      data: MediaLibraryPresenceData
    }
  | {
      status: 'active_task'
      data: MediaLibraryPresenceData
      taskId: string
    }
  | {
      status: 'not_in_library'
      data: MediaLibraryPresenceData
    }
  | {
      status: 'unknown'
      reason: string
      data: MediaLibraryPresenceData | null
    }

export const DEFAULT_PRESENCE_CONCURRENCY = 4

export function buildPresenceKey(params: {
  manualCategory: MediaLibraryPresenceManualCategory
  mediaType: 'movie' | 'series'
  tmdbId: number | null
  seasonNumber: number | null
}): string | null {
  if (typeof params.tmdbId !== 'number' || params.tmdbId <= 0) {
    return null
  }

  if (params.mediaType === 'series') {
    if (
      typeof params.seasonNumber !== 'number' ||
      !Number.isInteger(params.seasonNumber) ||
      params.seasonNumber <= 0
    ) {
      return null
    }
    return `${params.manualCategory}:series:${params.tmdbId}:s${params.seasonNumber}`
  }

  return `${params.manualCategory}:movie:${params.tmdbId}`
}

export function resolvePresenceState(
  data: MediaLibraryPresenceData,
): MediaCardPresenceState {
  const activeTaskId =
    typeof data.active_task_id === 'string' ? data.active_task_id.trim() : ''
  if (activeTaskId) {
    return {
      status: 'active_task',
      data,
      taskId: activeTaskId,
    }
  }

  if (!data.check_available) {
    return {
      status: 'unknown',
      reason: '暂未确认是否已收录',
      data,
    }
  }

  if (data.exists) {
    return {
      status: 'in_library',
      data,
    }
  }

  return {
    status: 'not_in_library',
    data,
  }
}

export function canAuthorizeReplacement(
  presence: MediaLibraryPresenceData | null | undefined,
): boolean {
  return Boolean(
    presence &&
      presence.check_available &&
      presence.exists &&
      presence.manual_replacement_enabled &&
      !presence.replacement_conflict,
  )
}

type QueueTask = {
  key: string
  params: MediaLibraryPresenceParams
}

export type PresenceQueue = {
  enqueue: (
    key: string,
    params: MediaLibraryPresenceParams,
    options?: { force?: boolean },
  ) => boolean
  invalidate: (key: string) => void
  reset: () => void
}

export function createPresenceQueue(options: {
  concurrency?: number
  fetcher: (
    params: MediaLibraryPresenceParams,
    signal: AbortSignal,
  ) => Promise<MediaLibraryPresenceData>
  isCanceled?: (error: unknown) => boolean
  onStateChange: (key: string, state: MediaCardPresenceState) => void
}): PresenceQueue {
  const concurrency = Math.max(1, options.concurrency ?? DEFAULT_PRESENCE_CONCURRENCY)
  let generation = 0
  let controller = new AbortController()
  let activeCount = 0
  const pendingQueue: QueueTask[] = []
  const queuedKeys = new Set<string>()
  const inFlightKeys = new Set<string>()
  const completedKeys = new Set<string>()

  function pump() {
    while (activeCount < concurrency && pendingQueue.length > 0) {
      const task = pendingQueue.shift()
      if (!task) {
        return
      }
      queuedKeys.delete(task.key)
      inFlightKeys.add(task.key)
      activeCount += 1

      const taskGeneration = generation
      const taskSignal = controller.signal

      void options
        .fetcher(task.params, taskSignal)
        .then((data) => {
          if (taskSignal.aborted || taskGeneration !== generation) {
            return
          }
          completedKeys.add(task.key)
          options.onStateChange(task.key, resolvePresenceState(data))
        })
        .catch((error) => {
          if (
            taskSignal.aborted ||
            taskGeneration !== generation ||
            options.isCanceled?.(error)
          ) {
            return
          }
          completedKeys.add(task.key)
          options.onStateChange(task.key, {
            status: 'unknown',
            reason: '暂未确认是否已收录',
            data: null,
          })
        })
        .finally(() => {
          if (taskGeneration !== generation) {
            return
          }
          inFlightKeys.delete(task.key)
          activeCount = Math.max(0, activeCount - 1)
          pump()
        })
    }
  }

  return {
    enqueue(key, params, enqueueOptions) {
      const force = Boolean(enqueueOptions?.force)
      if (force) {
        completedKeys.delete(key)
      }

      if (
        queuedKeys.has(key) ||
        inFlightKeys.has(key) ||
        completedKeys.has(key)
      ) {
        return false
      }

      queuedKeys.add(key)
      pendingQueue.push({ key, params })
      options.onStateChange(key, { status: 'checking' })
      pump()
      return true
    },

    invalidate(key) {
      completedKeys.delete(key)
    },

    reset() {
      generation += 1
      controller.abort()
      controller = new AbortController()
      activeCount = 0
      pendingQueue.length = 0
      queuedKeys.clear()
      inFlightKeys.clear()
      completedKeys.clear()
    },
  }
}
