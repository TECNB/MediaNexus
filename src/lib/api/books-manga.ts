import { javaApiClient } from '@/lib/java-api'
import type { MangaBook, MangaDetails, MangaPreference } from '@/types/books-manga'

const root = '/api/v1/books/manga'

async function request<T>(path: string, signal: AbortSignal, params?: Record<string, string>, data?: MangaPreference) {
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
    if (typeof base64 !== 'string' || base64.length > 1398104 || !/^\/9j\/[a-zA-Z0-9+/]*={0,2}$/.test(base64)) return null
    const bytes = atob(base64)
    return bytes.length <= 1024 ** 2 && bytes.endsWith('\xff\xd9') ? `data:image/jpeg;base64,${base64}` : null
  } finally {
    const next = waiting.shift()
    if (next) next()
    else activeCovers--
  }
}
