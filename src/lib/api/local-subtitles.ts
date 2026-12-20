import { javaApiClient } from '@/lib/java-api'
import type { LibraryPage, Outcome, Preview, Video, Work } from '@/types/local-subtitles'

const root = '/api/v1/subtitles/local'
const workPath = (work: Work) => root + '/' + work.library + '/' + encodeURIComponent(work.id)
const timeout = 180_000

function unwrap<T>({ data }: { data: { code: number; message: string; data: T | null } }): T {
  if (data.code !== 200 || data.data === null) throw new Error(data.message || '字幕请求失败')
  return data.data
}

export async function libraryPage(type: string, query: string, page: number, signal: AbortSignal, workId?: string) {
  return unwrap<LibraryPage>(
    await javaApiClient.get(root, { params: { type, query, page, workId }, signal }),
  )
}

export async function manualSelection(kind: string, task: string, type: string, signal: AbortSignal) {
  return unwrap<{ page: LibraryPage; workId: string }>(
    await javaApiClient.get(
      '/api/v1/task-center/subtitles/' + encodeURIComponent(kind) + '/' + encodeURIComponent(task) + '/manual',
      { params: { type }, signal },
    ),
  )
}

export async function poster(work: Work, signal: AbortSignal) {
  const response = await javaApiClient.get<Blob>(root + '/poster/' + encodeURIComponent(work.id), {
    responseType: 'blob',
    signal,
  })
  return response.data
}
export async function videos(work: Work, signal: AbortSignal) {
  return unwrap<Video[]>(await javaApiClient.get(workPath(work) + '/videos', { signal }))
}
export async function verify(work: Work, id: string, signal: AbortSignal, pendingOnly = false) {
  return unwrap<Video[]>(
    await javaApiClient.post(workPath(work) + '/' + id + '/check', null, {
      signal,
      timeout,
      params: { pendingOnly },
    }),
  )
}
export type Provider = 'assrt' | 'subhd'
export type SubtitleSource = { id: string; title: string; summary: string }

export async function searchSources(
  work: Work,
  video: string,
  provider: Provider,
  signal: AbortSignal,
  keyword = '',
) {
  const url = `${workPath(work)}/${video}/${provider}/search`
  return unwrap<SubtitleSource[]>(await javaApiClient.post(url, null, { signal, timeout: 60_000, params: keyword ? { keyword } : undefined }))
}

export async function previewSource(
  work: Work,
  video: string,
  provider: Provider,
  id: string,
  automatic: boolean,
  signal: AbortSignal,
) {
  const url = `${workPath(work)}/${video}/${provider}/${encodeURIComponent(id)}/preview`
  return unwrap<Preview>(
    await javaApiClient.post(url, null, {
      signal,
      timeout: 60_000,
      params: { automatic },
    }),
  )
}

export async function preview(
  work: Work,
  id: string,
  uploads: File[],
  language: string,
  oldId: string,
  signal: AbortSignal,
) {
  const form = new FormData()
  uploads.forEach((file) => form.append('file', file))
  form.append('language', language)
  form.append('oldId', oldId)
  return unwrap<Preview>(
    await javaApiClient.post(workPath(work) + '/' + id + '/preview', form, { signal, timeout }),
  )
}
export function discard(id: string) {
  return javaApiClient.delete(root + '/preview/' + id)
}
export async function commit(
  id: string,
  indexes: number[],
  replacements: { index: number; file: string }[] = [],
) {
  return unwrap<Outcome>(
    await javaApiClient.post(root + '/commit', { id, indexes, replacements }, { timeout }),
  )
}
export async function remove(work: Work, video: string, file: string) {
  return unwrap<Outcome>(
    await javaApiClient.delete(workPath(work) + '/' + video + '/files/' + file),
  )
}

export async function removeBatch(work: Work, video: string, files: string[]) {
  return unwrap<Outcome>(
    await javaApiClient.post(workPath(work) + '/' + video + '/remove', { files }, { timeout }),
  )
}
