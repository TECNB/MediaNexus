import { javaApiClient } from '@/lib/java-api'
import type { BooksInspectionItem } from '@/types/books-inspection'

export async function getBooksInspection(taskId: string, signal: AbortSignal) {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(taskId)) throw new Error('任务编号无效')
  const { data } = await javaApiClient.get<{
    code: number
    data: { items: BooksInspectionItem[] } | null
  }>(`/api/v1/books/inspection/${taskId}`, { signal })
  if (data.code !== 200 || !Array.isArray(data.data?.items)) {
    throw new Error('无法读取检查记录')
  }
  return data.data.items
}
