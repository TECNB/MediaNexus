import type { BooksSelection } from '@/types/books'

export function singleNovel(selection: BooksSelection, enabled: boolean) {
  return enabled && selection.source === 'ZLIBRARY' && selection.replaceExisting === false
    && selection.itemIds.length === 1 && /^nov_[a-f0-9]{32}$/.test(selection.itemIds[0])
}
