import { javaApiClient } from '@/lib/java-api'
import type { NovelCatalog, NovelSource } from '@/types/books-novels'

async function request<Result>(action: 'search' | 'cover', payload: Record<string, string>, signal: AbortSignal) {
  const { data } = await javaApiClient.post<{ code: number; data: Result | null }>(
    `/api/v1/books/novels/${action}`, payload, { signal },
  )
  if (data.code !== 200 || !data.data) throw new Error('小说来源暂不可用')
  return data.data
}

export function searchNovels(source: NovelSource, query: string, signal: AbortSignal) {
  return request<NovelCatalog>('search', { source, query }, signal)
}

export async function novelCover(itemId: string, signal: AbortSignal) {
  const { image } = await request<{ image: string | null }>('cover', { itemId }, signal)
  return image && /^data:image\/jpeg;base64,[a-zA-Z0-9+/=]+$/.test(image) ? image : null
}
