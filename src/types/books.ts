export type BooksSource = 'KXO' | 'ZLIBRARY' | 'LIGHT_NOVEL' | 'QUARK'

export interface BooksSelection {
  source: BooksSource
  itemIds: string[]
  replaceExisting?: boolean
}

export interface BooksSourceProps {
  onSubmit: (selection: BooksSelection) => Promise<void>
}

export type BooksStage = 'DOWNLOAD' | 'INSPECT' | 'PUBLISH' | 'REFRESH'
export type BooksState = 'QUEUED' | 'RUNNING' | 'VERIFY' | 'REVIEW' | 'FAILED' | 'BLOCKED' | 'DONE'

export interface BooksRedownload {
  itemId: string
  version: number
  status: 'AVAILABLE' | 'RECOVER' | 'USED'
}

export interface BooksItem {
  ordinal: number
  stage: BooksStage
  state: BooksState
  pending: boolean
  elapsedMs: Record<BooksStage, number>
  sizeBytes: number | null
  redownload?: BooksRedownload | null
}

export interface BooksTask {
  taskId: string
  source: BooksSource
  createdAt: number
  replaceExisting: boolean
  items: BooksItem[]
  redownload?: BooksRedownload | null
}

export interface BooksSourceStatus {
  source: BooksSource | 'INSPECTION'
  available: boolean
  message: string
}
