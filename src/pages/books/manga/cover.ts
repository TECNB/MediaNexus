export function decodeCoverDataUrl(base64: unknown): string | null {
  if (typeof base64 !== 'string' || !base64.length || base64.length > 1398104 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(base64)) {
    return null
  }
  let bytes: string
  try {
    bytes = atob(base64)
  } catch {
    return null
  }
  if (!bytes.length || bytes.length > 1024 ** 2) return null
  if (bytes.startsWith('\xff\xd8\xff') && bytes.endsWith('\xff\xd9')) return `data:image/jpeg;base64,${base64}`
  if (bytes.startsWith('\x89PNG\r\n\x1a\n') && bytes.endsWith('IEND\xaeB`\x82')) return `data:image/png;base64,${base64}`
  if (bytes.length >= 12 && bytes.startsWith('RIFF') && bytes.slice(8, 12) === 'WEBP') return `data:image/webp;base64,${base64}`
  return null
}
