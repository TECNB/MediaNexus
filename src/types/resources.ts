export type MovieSearchItem = {
  id: string
  title: string
  original_title: string | null
  year: number | null
  overview: string | null
  poster: string | null
  tmdb_id: number | null
  imdb_id: string | null
  status: string | null
}

export type SeriesSearchItem = {
  id: string
  title: string
  original_title: string | null
  year: number | null
  overview: string
  poster: string | null
  tvdb_id: number | null
  imdb_id: string | null
  tmdb_id: number | null
  status: string
  network: string | null
  series_type: string | null
}

export type SearchableResourceItem = MovieSearchItem | SeriesSearchItem

export type ResourceSearchResponse<TItem> = {
  success: boolean
  message: string
  data: {
    items: TItem[]
  }
}

export type MovieSearchResponse = ResourceSearchResponse<MovieSearchItem>

export type SeriesSearchResponse = ResourceSearchResponse<SeriesSearchItem>

export type MovieQualityProfile = {
  id: number
  name: string
  is_default: boolean
}

export type MovieQualityProfilesResponse = {
  success: boolean
  message: string
  data: {
    items: MovieQualityProfile[]
  }
}

export type AddMovieResourceRequest = {
  tmdb_id: number
  title: string
  year: number | null
  qualityProfileId: number
}

export type AddMovieResourceResponse = {
  success: boolean
  message: string
  data: {
    status: 'search_started' | string
    action: 'added_then_searched' | 'updated_existing_then_searched' | string
    movie: {
      id: number
      tmdb_id: number
      title: string
      year: number | null
      qualityProfileId: number
    }
  } | null
}

export type SeriesSeasonsData = {
  tmdb_id: number | null
  title: string
  season_count: number
  season_numbers: number[]
}

export type SeriesSeasonsResponse = {
  success: boolean
  message: string
  data: SeriesSeasonsData
}

export type MediaLibraryPresenceParams = {
  manual_category?: 'MOVIE' | 'TV' | 'ANIME'
  media_type: 'movie' | 'series'
  tmdb_id?: number | null
  bgm_id?: string | null
  season_number?: number | null
}

export type MediaLibraryPresenceData = {
  versions?: { id: string; label: string; migrations: string[] }[]
  manual_replacement_enabled?: boolean
  replacement_conflict?: string | null
  replacement_version?: string | null
  active_task_type?: 'movie' | 'series' | 'anime' | null
  active_task_id?: string | null
  emby_url?: string | null
  check_available: boolean
  exists: boolean
  tmdb_id: number | null
  matched_title: string | null
  season_number: number | null
}

export type OpenListQualityTag = '2160p' | '1080p' | '720p'

export type ResourcePublishMediaType = 'movie' | 'series'

export type ResourceReleaseSource = 'prowlarr' | 'quark'

export type ResourcePublishPageState = {
  bgmOperation?: { operationId: string; subjectId: number }
  mediaType: ResourcePublishMediaType
  item: SearchableResourceItem
  submittedTerm: string
  qualityTag: OpenListQualityTag
  seasonNumber: number | null
  seasonOptions: number[]
  taskProductType?: 'SERIES' | 'ANIME'
  releaseSource?: ResourceReleaseSource
  quarkMediaType?: QuarkReleaseMediaType
}

export type CreateMovieOpenListIngestPayload = {
  term: string
  title: string
  original_title: string | null
  year: number
  quality: OpenListQualityTag
  tmdb_id: number | null
}

export type CreateSeriesOpenListIngestPayload = {
  term: string
  title: string
  original_title: string | null
  season_number: number
  task_product_type?: 'SERIES' | 'ANIME'
  quality: OpenListQualityTag
  tmdb_id: number | null
}

export type ReleaseFile = {
  path: string
  bytes: number
  kind: 'VIDEO' | 'SUBTITLE' | 'RETAIN' | 'DISCARD' | 'UNKNOWN'
  episode: number | null
  reason: string
  key: string | null
}
export type EpisodeMatches = Record<string, number>

export type EpisodeSelection = { files: EpisodeMatches; confirm_season: boolean; override_identity: boolean }
export type ReleasePart = { release: ProwlarrRelease; selection: EpisodeSelection }

export type ReleaseEvidence = {
  inventory?: { confirm_season?: boolean; identity_conflict?: boolean; expected: number | null; titles: string[]; files: ReleaseFile[] } | null
  status: 'RECOMMENDABLE' | 'NEEDS_PROCESSING' | 'UNSUITABLE' | 'UNVERIFIED'
  reason: string
  total_bytes: number | null
  target_bytes: number | null
  target_files: number | null
  preview: boolean
  camera: boolean
}

export type ReleaseComparison = {
  id: string
  status: 'RUNNING' | 'COMPLETE' | 'PAUSED' | 'BLOCKED'
  snapshot_at: string
  checked: number
  pending: number
  resolve_requests: number
  search_queries: number
  message: string
  recommended_ref: string | null
  searching?: boolean
  pending_refs?: string[]
}

export type ProwlarrRelease = {
  title: string
  size: number | null
  seeders: number | null
  leechers: number | null
  grabs: number | null
  indexer: string | null
  publish_date: string | null
  indexer_id: number | null
  download_ref: string
  resolution_tags: OpenListQualityTag[]
  dynamic_range_tags: string[]
  season_tags: string[]
  match_source: string | null
  match_query: string | null
  review_flags?: string[] | null
  evidence?: ReleaseEvidence | null
}

export type ReleaseEpisodeCoveragePayload = {
  download_ref: string
  tmdb_id: number
  season_number: number
}

export type ReleaseEpisodeCoverageData = {
  status: 'CHECKING' | 'VERIFIED' | 'UNVERIFIED'
  matched: number | null
  expected: number | null
}

export type ProwlarrReleaseSearchData = {
  query: string
  items: ProwlarrRelease[]
  comparison?: ReleaseComparison | null
}

export type QuarkReleaseMediaType = 'MOVIE' | 'SERIES' | 'VARIETY' | 'ANIME'

export type QuarkReleaseSearchPayload = {
  media_type: QuarkReleaseMediaType
  title: string
  original_title: string | null
  year: number | null
  season_number: number | null
  tmdb_id: number | null
  refresh: boolean
}

export type QuarkReleaseAvailability =
  | 'OK'
  | 'BAD'
  | 'LOCKED'
  | 'PENDING'
  | 'UNCERTAIN'
  | 'UNSUPPORTED'
  | 'UNCHECKED'

export type QuarkReleaseRelevance = 'STRONG' | 'POSSIBLE' | 'CONFLICT'

export type QuarkRelease = {
  id: string
  title: string
  share_url: string
  source: string
  published_at: string
  availability: QuarkReleaseAvailability
  availability_summary: string
  relevance: QuarkReleaseRelevance
  match_reasons: string[]
  conflicts: string[]
  tags: string[]
}

export type QuarkReleaseSearchData = {
  query: string
  items: QuarkRelease[]
  warnings: string[]
}

export type QuarkReleaseLinkCheckPayload = {
  view_token: string
  items: Array<{
    id: string
    share_url: string
  }>
}

export type QuarkReleaseLinkCheckData = {
  view_token: string
  items: Array<{
    id: string
    availability: QuarkReleaseAvailability
    availability_summary: string
  }>
}

export type MovieReleaseRecommendationPayload = {
  tmdb_id: number | null
  imdb_id: string | null
  title: string
  original_title: string | null
  year: number
  quality: OpenListQualityTag
}

export type MovieReleaseSearchPayload = {
  tmdb_id: number | null
  imdb_id: string | null
  title: string
  original_title: string | null
  year: number
  quality: OpenListQualityTag
  bangumi_title?: string | null
}

export type SeriesReleaseRecommendationPayload = {
  tvdb_id: number | null
  tmdb_id: number | null
  imdb_id: string | null
  title: string
  original_title: string | null
  season_number: number
  quality: OpenListQualityTag
}

export type SeriesReleaseSearchPayload = {
  tvdb_id: number | null
  tmdb_id: number | null
  imdb_id: string | null
  title: string
  original_title: string | null
  season_number: number
  quality: OpenListQualityTag
  bangumi_title?: string | null
}

export type ProwlarrReleaseRecommendationData = {
  query: string
  requested_quality: OpenListQualityTag
  selected_quality: OpenListQualityTag | null
  item: ProwlarrRelease | null
  items: ProwlarrRelease[]
  comparison?: ReleaseComparison | null
}

export type SearchProwlarrReleasesParams = {
  term: string
  media_type: ResourcePublishMediaType
  season_number?: number
}

type SelectedReleasePayload = {
  replacement_version?: string | null
  accept_unverified_risk?: boolean
  title: string
  original_title: string | null
  release_title: string
  indexer: string | null
  size: number | null
  indexer_id: number | null
  download_ref: string
  resolution_tags: OpenListQualityTag[]
  dynamic_range_tags: string[]
  tmdb_id: number | null
}

export type CreateMovieReleaseOpenListIngestPayload =
  SelectedReleasePayload & {
    year: number
  }

export type CreateSeriesReleaseOpenListIngestPayload =
  SelectedReleasePayload & {
    selection?: EpisodeSelection
    episode_matches?: EpisodeMatches
    season_number: number
    task_product_type?: 'SERIES' | 'ANIME'
  }
