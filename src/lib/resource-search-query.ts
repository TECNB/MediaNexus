import type { SearchableResourceItem } from '@/types/resources'

export type ResourceSearchSort = 'relevance' | 'year_desc' | 'year_asc'

export type ParsedResourceSearchQuery = {
  raw: string
  titleTerm: string
  targetYear: number | null
}

const PURE_NUMERIC_PATTERN = /^\d+$/
const TRAILING_YEAR_PATTERN = /^(.*?)[\s（([]+((?:19|20)\d{2})[\s）)\]]*$/

/**
 * Recognizes a trailing release year (e.g. "我爱你 2011", "鱿鱼游戏 (2024)")
 * while protecting pure numeric titles such as "2012" or "1917".
 * The full raw string is still sent to the backend so server-side recall works.
 */
export function parseResourceSearchQuery(
  rawInput: string,
): ParsedResourceSearchQuery {
  const raw = rawInput.trim()
  if (!raw) {
    return { raw: '', titleTerm: '', targetYear: null }
  }

  if (PURE_NUMERIC_PATTERN.test(raw)) {
    return { raw, titleTerm: raw, targetYear: null }
  }

  const match = raw.match(TRAILING_YEAR_PATTERN)
  const titleTerm = match?.[1]?.trim()
  if (match && titleTerm) {
    return {
      raw,
      titleTerm,
      targetYear: Number(match[2]),
    }
  }

  return { raw, titleTerm: raw, targetYear: null }
}

export function isYearMatched(
  item: Pick<SearchableResourceItem, 'year'>,
  targetYear: number | null,
): boolean {
  return targetYear !== null && typeof item.year === 'number' && item.year === targetYear
}

export function sortResourceSearchItems<
  TItem extends Pick<SearchableResourceItem, 'year'>,
>(
  items: readonly TItem[],
  options: {
    sortBy: ResourceSearchSort
    targetYear: number | null
  },
): TItem[] {
  const { sortBy, targetYear } = options

  return items
    .map((item, index) => ({ item, index }))
    .sort((left, right) => {
      const leftYear =
        typeof left.item.year === 'number' && Number.isFinite(left.item.year)
          ? left.item.year
          : null
      const rightYear =
        typeof right.item.year === 'number' && Number.isFinite(right.item.year)
          ? right.item.year
          : null

      if (sortBy === 'year_desc') {
        if (leftYear === null && rightYear !== null) return 1
        if (leftYear !== null && rightYear === null) return -1
        if (leftYear !== null && rightYear !== null && leftYear !== rightYear) {
          return rightYear - leftYear
        }
        return left.index - right.index
      }

      if (sortBy === 'year_asc') {
        if (leftYear === null && rightYear !== null) return 1
        if (leftYear !== null && rightYear === null) return -1
        if (leftYear !== null && rightYear !== null && leftYear !== rightYear) {
          return leftYear - rightYear
        }
        return left.index - right.index
      }

      if (targetYear !== null) {
        const leftHit = leftYear === targetYear ? 1 : 0
        const rightHit = rightYear === targetYear ? 1 : 0
        if (leftHit !== rightHit) {
          return rightHit - leftHit
        }
      }

      return left.index - right.index
    })
    .map(({ item }) => item)
}
