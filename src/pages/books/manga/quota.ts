import type { MangaVolume } from '@/types/books-manga'

export function quotaWarning(chosen: MangaVolume[], remaining: number | null) {
  if (!chosen.length) return ''
  if (remaining == null || chosen.some(volume => volume.sizeBytes == null || volume.sizeBytes <= 0)) {
    return '卷大小或剩余额度未知，暂不能下载。'
  }
  return chosen.reduce((total, volume) => total + (volume.sizeBytes ?? 0), 0) > remaining
    ? '所选卷超过剩余额度，请减少选择。' : ''
}
