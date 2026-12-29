export type MangaBook = { title: string; hasCover?: boolean } & (
  | { bookId: string; candidateId?: null }
  | { candidateId: string; bookId?: null }
)

export interface MangaVolume {
  itemId: string
  label: string
  group: 'VOLUME' | 'CHAPTER' | 'EXTRA'
  stock: 'OWNED' | 'MISSING' | 'OTHER' | 'AMBIGUOUS' | 'UNKNOWN'
  sizeBytes: number | null
}

export interface MangaPreference {
  bookId: string
  follow: boolean
  autoDownload: boolean
}

export interface MangaDetails {
  catalog: { volumes: MangaVolume[]; remainingBytes: number | null; automaticEligible: boolean; hasCover?: boolean }
  preference: MangaPreference
  automaticMessage: string
}

export interface OnlineMangaSource {
  id: string
  name: string
  lang: string
  displayName: string
}

export interface OnlineMangaItem {
  mangaId: number
  sourceId: string
  sourceName: string
  title: string
  hasCover: boolean
  inLibrary: boolean
  categories: string[]
}

export interface OnlineSearchWarning {
  sourceId: string
  sourceName: string
  message: string
}

export interface OnlineSearchResponse {
  items: OnlineMangaItem[]
  warnings: OnlineSearchWarning[]
}

export interface OnlineMangaInspect {
  mangaId: number
  title: string
  author: string
  status: string
  chapterCount: number
  latestChapter: string | null
  inLibrary: boolean
  categories: string[]
  qualityAvailable: boolean
  sampleWidth: number | null
  sampleHeight: number | null
  sampleBytes: number | null
  sampleFormat: string | null
  qualityNote: string | null
}

export interface OnlineSubscribeResult {
  mangaId: number
  inLibrary: boolean
  categories: string[]
}
