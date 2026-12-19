export type LibraryType = 'movies' | 'tv' | 'anime'
export type Work = {
  id: string
  library: LibraryType
  title: string
  original: string
  year: string
  poster: string
  source: string
}
export type LibraryPage = { items: Work[]; total: number; canEdit: boolean }
export type SubtitleEvent = { time: string; text: string }
export type Sidecar = {
  id: string
  language: string
  format: string
  size: number
  path: string
  readable: boolean
  events: SubtitleEvent[]
}
export type Video = {
  id: string
  name: string
  season: number
  episode: number
  files: Sidecar[]
  internal: string[]
  other: string[]
  history: SubtitleEvent[]
}
export type Preview = {
  id: string
  files: {
    index: number
    original: string
    video: string
    target: string
    reason: string
    language: string
    replaceIds: string[]
    autoReplace: boolean
    originalIndex?: number
  }[]
  skipped: string[]
}
export type Outcome = { completed: number; warnings: string[] }
