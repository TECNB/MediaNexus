import { javaApiClient } from '@/lib/java-api'
import type { BooksSelection, BooksSourceStatus, BooksTask } from '@/types/books'

const root = '/api/v1/books'

interface Response<T> { code: number; data: T | null }

function unpack<T>({ data, code }: Response<T>) {
  if (code !== 200 || data == null) throw new Error('书库请求未确认')
  return data
}

export async function booksReadOnly(signal: AbortSignal) {
  const response = await javaApiClient.get<Response<boolean>>(`${root}/read-only`, { signal })
  return unpack(response.data) !== false
}

export async function manualMangaEnabled(signal: AbortSignal) {
  const response = await javaApiClient.get<Response<boolean>>(`${root}/manual-manga`, { signal })
  return unpack(response.data) === true
}

export async function booksBrowserSources(signal: AbortSignal) {
  const response = await javaApiClient.get<Response<string[]>>(`${root}/browser-sources`, { signal })
  const sources = unpack(response.data)
  return Array.isArray(sources) ? sources : []
}

export async function submitBooks(selection: BooksSelection, key: string, signal: AbortSignal) {
  const response = await javaApiClient.post<Response<BooksTask>>(`${root}/tasks`, selection, {
    headers: { 'Idempotency-Key': key }, signal,
  })
  return unpack(response.data)
}

export async function loadBooksTasks(signal: AbortSignal) {
  const response = await javaApiClient.get<Response<BooksTask[]>>(`${root}/tasks`, { signal })
  return unpack(response.data)
}

export async function loadBooksTask(taskId: string, signal: AbortSignal) {
  const response = await javaApiClient.get<Response<BooksTask>>(`${root}/tasks/${encodeURIComponent(taskId)}`, { signal })
  return unpack(response.data)
}

export async function resumeBooksItem(taskId: string, ordinal: number, signal: AbortSignal) {
  const response = await javaApiClient.post<Response<BooksTask>>(
    `${root}/tasks/${encodeURIComponent(taskId)}/items/${ordinal}/resume`, null, { signal },
  )
  return unpack(response.data)
}

export async function redownloadVolume(taskId: string, itemId: string, version: number, signal: AbortSignal) {
  const response = await javaApiClient.post<Response<BooksTask>>(
    `${root}/tasks/${encodeURIComponent(taskId)}/redownload`, { itemId, version, acceptDuplicateCharge: true }, { signal },
  )
  return unpack(response.data)
}

export async function checkBooksSource(source: BooksSourceStatus['source'], signal: AbortSignal) {
  const response = await javaApiClient.get<Response<BooksSourceStatus>>(`${root}/sources/${source}`, { signal })
  return unpack(response.data)
}
