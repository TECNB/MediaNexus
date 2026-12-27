import type { BooksSource } from './books'

export type NovelSource = Extract<BooksSource, 'ZLIBRARY' | 'LIGHT_NOVEL'>

export interface NovelEdition {
  itemId: string
  label: string
  language: string
  size: string
  hasCover: boolean
  claims: string[]
  recommended: boolean
}

export interface NovelBook {
  title: string
  author: string
  editions: NovelEdition[]
}

export interface NovelCatalog {
  available: boolean
  message: string
  books: NovelBook[]
}
