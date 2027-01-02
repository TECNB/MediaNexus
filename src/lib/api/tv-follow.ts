import { javaApiClient } from '@/lib/java-api'
import type { JavaApiResponse } from '@/types/anime'
import type { TvFollow } from '@/types/tv-follow'

export async function getTvFollows(signal: AbortSignal) {
  const { data } = await javaApiClient.get<JavaApiResponse<TvFollow[]>>('/api/v1/resources/series/follow', { signal })
  if (data.code !== 200 || !Array.isArray(data.data)) throw new Error(data.message || '无法读取电视剧追更进度')
  return data.data
}
