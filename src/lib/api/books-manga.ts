import { javaApiClient } from '@/lib/java-api'
import { decodeCoverDataUrl } from '@/pages/books/manga/cover'
import { decodeOnlineCoverDataUrl } from '@/pages/books/manga/online-helpers'
import type {
  MangaBook,
  MangaDetails,
  MangaPreference,
  OnlineMangaInspect,
  OnlineMangaSource,
  OnlineSearchResponse,
  OnlineSubscribeResult,
} from '@/types/books-manga'

const root = '/api/v1/books/manga'

async function request<T>(path: string, signal: AbortSignal, params?: Record<string, string>, data?: unknown) {
  const response = await javaApiClient.request<{ code: number; data: T | null }>({
    url: `${root}/${path}`, method: data ? 'PUT' : 'GET', params, data, signal,
  })
  if (response.data.code !== 200 || response.data.data == null) throw new Error('漫画服务暂不可用')
  return response.data.data
}

export const searchManga = (query: string, signal: AbortSignal) =>
  request<{ books: MangaBook[] }>('search', signal, { query })

function workParams(book: MangaBook | string): Record<string, string> {
  const { bookId, candidateId } = typeof book === 'string' ? { bookId: book, candidateId: null } : book
  if (typeof bookId === 'string' && candidateId == null && /^[1-9][0-9]{0,11}$/.test(bookId)) {
    return { bookId }
  }
  if (bookId == null && typeof candidateId === 'string' && /^[A-Za-z0-9]{2,128}$/.test(candidateId)
    && /[a-zA-Z]/.test(candidateId) && /[0-9]/.test(candidateId)) {
    return { candidateId }
  }
  throw new Error('无法识别漫画作品')
}

export async function readManga(book: MangaBook | string, signal: AbortSignal) {
  return request<MangaDetails>('volumes', signal, workParams(book))
}

export const saveManga = (preference: MangaPreference, signal: AbortSignal) =>
  request<MangaPreference>('subscription', signal, undefined, preference)

export const mangaSubscriptions = (signal: AbortSignal) =>
  request<(MangaPreference & { message: string })[]>('subscriptions', signal)

const waiting: (() => void)[] = []
let activeCovers = 0

export async function mangaCover(book: MangaBook | string, signal: AbortSignal) {
  const params = workParams(book)
  if (activeCovers >= 3) await new Promise<void>(resolve => waiting.push(resolve))
  else activeCovers++
  try {
    if (signal.aborted) return null
    const { base64 } = await request<{ base64: string }>('cover', signal, params)
    return decodeCoverDataUrl(base64)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else activeCovers--
  }
}

export const onlineMangaSources = (signal: AbortSignal) =>
  request<{ sources: OnlineMangaSource[] }>('online/sources', signal)

export const searchOnlineManga = (query: string, sourceIds: string[], signal: AbortSignal) => {
  const params: Record<string, string> = { query }
  if (sourceIds.length > 0) params.sourceIds = sourceIds.join(',')
  return request<OnlineSearchResponse>('online/search', signal, params)
}

export async function onlineMangaCover(mangaId: number, signal: AbortSignal) {
  if (!Number.isInteger(mangaId) || mangaId <= 0) return null
  if (activeCovers >= 3) await new Promise<void>(resolve => waiting.push(resolve))
  else activeCovers++
  try {
    if (signal.aborted) return null
    const { base64, contentType } = await request<{ base64: string; contentType?: string }>(
      'online/cover', signal, { mangaId: String(mangaId) },
    )
    return decodeOnlineCoverDataUrl(base64, contentType)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else activeCovers--
  }
}

export const inspectOnlineManga = (mangaId: number, signal: AbortSignal) =>
  request<OnlineMangaInspect>('online/inspect', signal, { mangaId: String(mangaId) })

export const subscribeOnlineManga = (mangaId: number, subscribe: boolean, signal: AbortSignal) =>
  request<OnlineSubscribeResult>('online/subscribe', signal, undefined, { mangaId, subscribe })
