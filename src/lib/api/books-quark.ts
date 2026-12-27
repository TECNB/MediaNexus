import { javaApiClient } from '@/lib/java-api'
import type { QuarkListing } from '@/types/books-quark'

export async function browseQuark(folderId: string | undefined, query: string, signal: AbortSignal) {
  const { data } = await javaApiClient.post<{ code: number; data: QuarkListing | null }>(
    '/api/v1/books/quark/browse',
    { folderId, query },
    { signal },
  )
  if (data.code !== 200 || !Array.isArray(data.data?.folders) || !Array.isArray(data.data.files)) {
    throw new Error('网盘目录读取失败')
  }
  return data.data
}
