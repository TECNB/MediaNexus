import type { OnlineMangaInspect } from '@/types/books-manga'

const ALLOWED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp'])

const STATUS_LABELS: Record<string, string> = {
  ONGOING: '连载中',
  COMPLETED: '已完结',
  HIATUS: '休刊',
  CANCELLED: '已取消',
  LICENSED: '已授权',
  PUBLISHING_FINISHED: '连载完结',
  UNKNOWN: '未知',
}

export function decodeOnlineCoverDataUrl(base64: unknown, contentType?: unknown): string | null {
  if (
    typeof base64 !== 'string'
    || !base64.length
    || base64.length > 1398104
    || !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64)
  ) {
    return null
  }
  if (contentType !== undefined && (typeof contentType !== 'string' || !ALLOWED_IMAGE_TYPES.has(contentType))) {
    return null
  }
  let bytes: string
  try {
    bytes = atob(base64)
  } catch {
    return null
  }
  if (bytes.length < 12 || bytes.length > 1024 ** 2) return null
  if (bytes.startsWith('\xff\xd8\xff') && (contentType === undefined || contentType === 'image/jpeg')) {
    return `data:image/jpeg;base64,${base64}`
  }
  if (bytes.startsWith('\x89PNG\r\n\x1a\n') && (contentType === undefined || contentType === 'image/png')) {
    return `data:image/png;base64,${base64}`
  }
  if (bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP' && (contentType === undefined || contentType === 'image/webp')) {
    return `data:image/webp;base64,${base64}`
  }
  return null
}

export function formatOnlineQuality(
  inspect: Pick<OnlineMangaInspect, 'qualityAvailable' | 'sampleWidth' | 'sampleHeight' | 'sampleBytes' | 'sampleFormat' | 'qualityNote'>,
): string {
  if (!inspect.qualityAvailable || !inspect.sampleWidth || !inspect.sampleHeight) {
    return inspect.qualityNote?.trim() || '清晰度暂未获取到，不影响直接订阅'
  }
  const parts = [`${inspect.sampleWidth}×${inspect.sampleHeight}`]
  if (typeof inspect.sampleBytes === 'number' && inspect.sampleBytes > 0) {
    if (inspect.sampleBytes >= 1024 * 1024) {
      parts.push(`${(inspect.sampleBytes / (1024 * 1024)).toFixed(2)} MB/页`)
    } else {
      parts.push(`${Math.max(1, Math.round(inspect.sampleBytes / 1024))} KB/页`)
    }
  }
  if (inspect.sampleFormat) {
    parts.push(inspect.sampleFormat.toUpperCase())
  }
  return parts.join(' · ')
}

export function formatOnlineStatus(status: string): string {
  const key = status.trim().toUpperCase()
  return STATUS_LABELS[key] || status.trim() || '未知'
}
