export type AnimeFollowCandidate = {
  id: string
  candidate_ref: string
  title: string
  original_title: string
  cover: string | null
  season: number
  group: string | null
  resolution: string | null
  subtitle: string | null
  source: string | null
  rss_url: string
  subscribed: boolean
  rule_id?: number | null
}

export type AnimeFollowSearchResult = {
  items: AnimeFollowCandidate[]
  total: number
}

export type AnimeFollowAnalysisSample = {
  episode: number
  air_date: string | null
  published_date: string | null
  bytes: number | null
  delay_days: number | null
}

export type AnimeFollowAnalysisItem = {
  candidate_ref: string
  recommended: boolean
  aired_episode: number | null
  total_episodes: number | null
  ended: boolean | null
  published_episode: number | null
  coverage_count: number | null
  median_bytes: number | null
  estimated_mbps: number | null
  median_delay_days: number | null
  reason: string | null
  samples: AnimeFollowAnalysisSample[]
}

export type AnimeSeasonPack = {
  candidate_ref: string
  tmdb_id: number
  season: number
  btih: string
  sizes: number[]
  median_bytes: number
  estimated_mbps: number
  continuous: boolean
  first_episode: number
}

export type AnimeFollowAnalysisResult = {
  related?: Record<string, string>
  packs?: AnimeSeasonPack[]
  items: AnimeFollowAnalysisItem[]
}

export type AnimeFollowSubscriptionResult = {
  status: 'added' | 'exists'
  rule_id: number | null
  message: string
}

export type AnimeFollowStatus = 'PAUSED' | 'COMPLETE' | 'WAITING_FIRST' | 'TRACKING' | 'STALE'

export type AnimeFollowEpisode = {
  batch_id?: string | null
  current_attempt?: boolean
  rule_id?: string
  submitted_at?: string | null
  organizing_at?: string | null
  delivery_at?: string | null
  resumed_at?: string | null
  task_created_at?: string | null
  source?: 'BACKFILL' | 'AUTO'
  source_group?: string | null
  task_id: string | null
  episode: number
  first_received_at: string | null
  air_date: string | null
  aired_at: string | null
  delay_minutes: number | null
  status: string
  stage: string | null
  release_title: string | null
  finished_at: string | null
  error_message: string | null
  detail_path: string | null
}

export type AnimeFollowSource = {
  site?: string | null
  rule_id: number
  group: string | null
  resolution: string | null
  subtitle: string | null
  current_enabled: boolean
}

export type AnimeFollowSubscription = {
  tmdb_id?: number | null
  inventory?: {
    status: 'VERIFIED' | 'UNBOUND' | 'UNAVAILABLE' | 'AMBIGUOUS'
    episodes: number[] | null
    checked_at: string | null
  }
  category?: 'TRACKING' | 'PAUSED' | 'NEEDS_FILL' | 'COMPLETE' | 'UNVERIFIED'
  total_basis?: 'CONFIRMED' | 'CATALOG' | 'MIGRATION' | 'UNKNOWN'
  weekday_basis?: 'RULE' | 'SCHEDULE' | 'UNKNOWN'
  missing_reasons?: Array<'INVENTORY' | 'WEEKDAY' | 'TOTAL' | 'BINDING'>
  expected_episodes?: number[]
  aired_episodes?: number[]
  missing_episodes?: number[]
  possible_missing_episodes?: number[]
  upcoming_episodes?: number[]
  next_air_date?: string | null
  last_progress_at?: string | null
  waiting_since?: string | null
  sources?: AnimeFollowSource[]
  library_sources?: Array<{ episode: number; source: 'MANUAL' | 'SEASON'; task_id: string }>
  rule_id: number
  title: string
  season: number
  cover: string | null
  migration_cover: string | null
  cover_fallback: string | null
  source_episode: number | null
  source_collected_count: number | null
  catalog_aired_episode: number | null
  group: string | null
  resolution: string | null
  subtitle: string | null
  status: AnimeFollowStatus
  current_enabled: boolean
  binding_status: 'BOUND' | 'UNBOUND'
  originally_enabled: boolean | null
  total_episodes: number | null
  delivered_count: number | null
  delivered_episode: number | null
  received_episode: number | null
  last_received_at: string | null
  last_air_date: string | null
  last_aired_at: string | null
  air_weekday: number | null
  delay_minutes: number | null
  suspected_stale: boolean
  diagnostic: string | null
  history: AnimeFollowEpisode[]
}

export type AnimeFollowOverview = {
  subscriptions: AnimeFollowSubscription[]
  generated_at: string
  average_delay_minutes: number | null
}

export type AnimeFollowRssParser = 'mikan' | 'tmdb' | 'parser'

export type AnimeFollowRssPreviewRequest =
  | { candidate_ref: string }
  | { rss_url: string; parser: AnimeFollowRssParser }

export type AnimeFollowRssChange = {
  plan?: {
    count: number
    collected: number
    notice: string
    resources: Array<{
      episode: number | null
      title: string
      group: string
      resolution: string
      subtitle: string
      source: 'CURRENT' | 'HISTORY' | 'OTHER'
      exception: boolean
      selected: boolean
      reason: string
    }>
  } | null
  batch?: AnimeBackfillBatch | null
  operation_id: string
  rule_id: number
  status: 'PREVIEW' | 'CONFIRMED' | 'CANCELLED'
  rss_url: string
  group: string | null
  message: string | null
}

export type AnimeBackfillBatch = {
  operation_id: string
  complete: boolean
  message: string
  results: Array<{
    episode: number
    status: 'SUBMITTED' | 'SKIPPED' | 'VERIFY' | 'FAILED' | 'NOT_FOUND'
    reason: string
    group: string | null
    source: 'CURRENT' | 'HISTORY' | 'OTHER' | null
    task_id: string | null
  }>
}
