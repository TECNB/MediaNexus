import type { ResourceReleaseSource } from '@/types/resources'

export type ResourceSearchHistoryCategory =
  | 'movie'
  | 'tv'
  | 'anime'
  | 'variety'

export type ResourceSearchHistoryAnimeMode =
  | 'season-ingest'
  | 'follow-subscription'

export type ResourceSearchHistoryEntry = {
  keyword: string
  source: ResourceReleaseSource
  category: ResourceSearchHistoryCategory
  animeMode: ResourceSearchHistoryAnimeMode | null
  seasonNumber: number | null
  searchedAt: number
}

type AddResourceSearchHistoryInput = {
  keyword: string
  source: ResourceReleaseSource
  category: ResourceSearchHistoryCategory
  animeMode?: ResourceSearchHistoryAnimeMode | null
  seasonNumber?: number | null
}

const RESOURCE_SEARCH_HISTORY_STORAGE_PREFIX =
  'medianexus.resource-search.history.v1'
const RESOURCE_SEARCH_HISTORY_LIMIT = 10

function isCategory(value: unknown): value is ResourceSearchHistoryCategory {
  return (
    value === 'movie' ||
    value === 'tv' ||
    value === 'anime' ||
    value === 'variety'
  )
}

function isSource(value: unknown): value is ResourceReleaseSource {
  return value === 'prowlarr' || value === 'quark'
}

function isAnimeMode(
  value: unknown,
): value is ResourceSearchHistoryAnimeMode {
  return value === 'season-ingest' || value === 'follow-subscription'
}

function normalizeKeyword(keyword: string) {
  return keyword.trim().toLowerCase()
}

function normalizeAnimeMode(
  category: ResourceSearchHistoryCategory,
  animeMode: ResourceSearchHistoryAnimeMode | null | undefined,
) {
  if (category !== 'anime') {
    return null
  }

  return animeMode ?? 'season-ingest'
}

function normalizeSeasonNumber(
  category: ResourceSearchHistoryCategory,
  animeMode: ResourceSearchHistoryAnimeMode | null,
  seasonNumber: unknown,
) {
  if (category === 'movie' || animeMode === 'follow-subscription') {
    return null
  }

  if (
    typeof seasonNumber === 'number' &&
    Number.isInteger(seasonNumber) &&
    seasonNumber > 0
  ) {
    return seasonNumber
  }

  return null
}

function getStorageKey(userId: number) {
  return `${RESOURCE_SEARCH_HISTORY_STORAGE_PREFIX}.user.${userId}`
}

function getLocalStorage() {
  if (typeof window === 'undefined') {
    return null
  }

  try {
    return window.localStorage
  } catch {
    return null
  }
}

function getEntryIdentity(entry: {
  keyword: string
  source: ResourceReleaseSource
  category: ResourceSearchHistoryCategory
  animeMode?: ResourceSearchHistoryAnimeMode | null
  seasonNumber?: number | null
}) {
  const animeMode = normalizeAnimeMode(entry.category, entry.animeMode)
  const seasonNumber = normalizeSeasonNumber(
    entry.category,
    animeMode,
    entry.seasonNumber,
  )
  return JSON.stringify([
    entry.category,
    entry.source,
    animeMode,
    normalizeKeyword(entry.keyword),
    seasonNumber,
  ])
}

function getEntryBaseIdentity(entry: {
  keyword: string
  source: ResourceReleaseSource
  category: ResourceSearchHistoryCategory
  animeMode?: ResourceSearchHistoryAnimeMode | null
}) {
  const animeMode = normalizeAnimeMode(entry.category, entry.animeMode)
  return JSON.stringify([
    entry.category,
    entry.source,
    animeMode,
    normalizeKeyword(entry.keyword),
  ])
}

function parseEntry(value: unknown): ResourceSearchHistoryEntry | null {
  if (!value || typeof value !== 'object') {
    return null
  }

  const candidate = value as Record<string, unknown>
  const keyword =
    typeof candidate.keyword === 'string' ? candidate.keyword.trim() : ''

  if (!keyword || !isCategory(candidate.category)) {
    return null
  }

  const animeMode =
    candidate.category === 'anime'
      ? isAnimeMode(candidate.animeMode)
        ? candidate.animeMode
        : 'season-ingest'
      : null
  const searchedAt =
    typeof candidate.searchedAt === 'number' &&
    Number.isFinite(candidate.searchedAt)
      ? candidate.searchedAt
      : 0
  const source = isSource(candidate.source) ? candidate.source : 'prowlarr'
  const seasonNumber = normalizeSeasonNumber(
    candidate.category,
    animeMode,
    candidate.seasonNumber,
  )

  return {
    keyword,
    source,
    category: candidate.category,
    animeMode,
    seasonNumber,
    searchedAt,
  }
}

function sanitizeEntries(value: unknown): ResourceSearchHistoryEntry[] {
  if (!Array.isArray(value)) {
    return []
  }

  const identities = new Set<string>()
  const entries: ResourceSearchHistoryEntry[] = []

  for (const valueEntry of value) {
    const entry = parseEntry(valueEntry)
    if (!entry) {
      continue
    }

    const identity = getEntryIdentity(entry)
    if (identities.has(identity)) {
      continue
    }

    identities.add(identity)
    entries.push(entry)

    if (entries.length === RESOURCE_SEARCH_HISTORY_LIMIT) {
      break
    }
  }

  return entries
}

function writeResourceSearchHistory(
  userId: number,
  entries: ResourceSearchHistoryEntry[],
) {
  const storage = getLocalStorage()
  if (!storage) {
    return
  }

  try {
    storage.setItem(getStorageKey(userId), JSON.stringify(entries))
  } catch {
    // Keep the in-memory history usable when browser storage is unavailable.
  }
}

export function readResourceSearchHistory(userId: number) {
  const storage = getLocalStorage()
  if (!storage) {
    return []
  }

  try {
    const storedValue = storage.getItem(getStorageKey(userId))
    if (!storedValue) {
      return []
    }

    return sanitizeEntries(JSON.parse(storedValue))
  } catch {
    return []
  }
}

export function addResourceSearchHistory(
  userId: number,
  input: AddResourceSearchHistoryInput,
) {
  const keyword = input.keyword.trim()
  if (!keyword) {
    return readResourceSearchHistory(userId)
  }

  const animeMode = normalizeAnimeMode(input.category, input.animeMode)
  const seasonNumber = normalizeSeasonNumber(
    input.category,
    animeMode,
    input.seasonNumber,
  )
  const entry: ResourceSearchHistoryEntry = {
    keyword,
    source: input.source,
    category: input.category,
    animeMode,
    seasonNumber,
    searchedAt: Date.now(),
  }
  const identity = getEntryIdentity(entry)
  const baseIdentity = getEntryBaseIdentity(entry)
  const nextEntries = [
    entry,
    ...readResourceSearchHistory(userId).filter((currentEntry) => {
      if (getEntryIdentity(currentEntry) === identity) {
        return false
      }
      // Upgrade an initial season-less search entry when a concrete season is selected.
      if (
        seasonNumber !== null &&
        currentEntry.seasonNumber === null &&
        getEntryBaseIdentity(currentEntry) === baseIdentity
      ) {
        return false
      }
      return true
    }),
  ].slice(0, RESOURCE_SEARCH_HISTORY_LIMIT)

  writeResourceSearchHistory(userId, nextEntries)
  return nextEntries
}

export function removeResourceSearchHistoryEntry(
  userId: number,
  entry: ResourceSearchHistoryEntry,
) {
  const identity = getEntryIdentity(entry)
  const nextEntries = readResourceSearchHistory(userId).filter(
    (currentEntry) => getEntryIdentity(currentEntry) !== identity,
  )

  writeResourceSearchHistory(userId, nextEntries)
  return nextEntries
}

export function clearResourceSearchHistory(userId: number) {
  const storage = getLocalStorage()
  if (storage) {
    try {
      storage.removeItem(getStorageKey(userId))
    } catch {
      // The caller still clears its in-memory history.
    }
  }

  return []
}

export function getResourceSearchHistoryEntryKey(
  entry: ResourceSearchHistoryEntry,
) {
  return getEntryIdentity(entry)
}
