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
