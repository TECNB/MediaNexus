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

export const readManga = (bookId: string, signal: AbortSignal) =>
  request<MangaDetails>('volumes', signal, { bookId })

export const saveManga = (preference: MangaPreference, signal: AbortSignal) =>
  request<MangaPreference>('subscription', signal, undefined, preference)

export const mangaSubscriptions = (signal: AbortSignal) =>
  request<(MangaPreference & { message: string })[]>('subscriptions', signal)

export async function mangaCover(bookId: string, signal: AbortSignal) {
  const { base64 } = await request<{ base64: string }>('cover', signal, { bookId })
  const format = base64.startsWith('/9j/') ? 'jpeg' : base64.startsWith('iVBORw0KGgo') ? 'png' : null
  return format ? `data:image/${format};base64,${base64}` : null
}
