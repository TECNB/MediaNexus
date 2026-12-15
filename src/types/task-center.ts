import type { MagnetIngestTaskStatus } from '@/types/magnet-ingest'
import type { OpenListQualityTag, ProwlarrRelease } from '@/types/resources'

export type OpenListTaskCenterTaskType = 'MOVIE' | 'SERIES' | 'ANIME' | 'ADULT'

export type OpenListTaskCenterProductType =
  | 'MOVIE'
  | 'SERIES'
  | 'ANIME'
  | 'ADULT'

export type OpenListTaskCenterView =
  | 'ALL'
  | 'IN_PROGRESS'
  | 'NEEDS_ATTENTION'
  | 'SUCCEEDED'

export type OpenListTaskCenterProductFilter =
  | 'ALL'
  | OpenListTaskCenterProductType

export type OpenListTaskCenterSourceType =
  | 'MANUAL_MAGNET'
  | 'PROWLARR_RELEASE'
  | 'PANSOU'
  | 'LTX'
  | 'AUTOBANGUMI'
  | string

export type OpenListTaskCenterSourceFilter =
  | 'ALL'
  | 'MANUAL_MAGNET'
  | 'PROWLARR_RELEASE'
  | 'PANSOU'
  | 'JAVDB_AUTOMATION'
  | 'LTX'
  | 'AUTOBANGUMI'

export type TaskState = 'RUNNING' | 'WAITING' | 'ERROR' | 'DONE' | 'STOPPED'
export type TaskStep = 'CREATE' | 'DOWNLOAD' | 'ORGANIZE' | 'DELIVER' | 'FINISH'
export type TaskDisplay = { state: TaskState; step: TaskStep | 'UNKNOWN' }

export type OpenListTaskCenterItem = {
  packages?: { id: string; title: string; episodes: string; display: TaskDisplay; error: string | null; detail_path: string }[]
  display: TaskDisplay
  season: number | null
  has_artwork: boolean
  task_type: OpenListTaskCenterTaskType
  id: string
  product_type: OpenListTaskCenterProductType
  created_by_user_id: number | null
  created_by_username: string | null
  title: string
  status: MagnetIngestTaskStatus
  stage: string
  source_type: OpenListTaskCenterSourceType
  release_title: string | null
  progress_summary: string
  attempt_count: number
  detail_path: string
  created_at: string | null
  updated_at: string | null
}

export type OpenListTaskCenterListData = {
  items: OpenListTaskCenterItem[]
  total: number
  page: number
  page_size: number
  state_counts: Partial<Record<TaskState, number>>
  all_count: number
  in_progress_count: number
  needs_attention_count: number
  succeeded_count: number
}

export type OpenListTaskCenterListParams = {
  state?: TaskState
  step?: TaskStep
  view: OpenListTaskCenterView
  product_type: OpenListTaskCenterProductFilter
  source_type: OpenListTaskCenterSourceFilter
  keyword?: string
  page: number
  page_size: number
}

export type OpenListTaskCenterLog = {
  id: number
  task_id: string
  level: 'INFO' | 'WARN' | 'ERROR' | string
  stage: string
  message: string
  detail: string | null
  created_at: string | null
}

export type OpenListTaskCenterProgress = {
  organized_count: number | null
  skipped_count: number | null
  submitted_count: number | null
  succeeded_count: number | null
  failed_count: number | null
  duplicate_count: number | null
  kept_count: number | null
  deleted_count: number | null
}

export type OpenListTaskCenterAttempt = {
  display: TaskDisplay
  task_type: OpenListTaskCenterTaskType
  id: string
  product_type: OpenListTaskCenterProductType
  title: string
  status: MagnetIngestTaskStatus
  stage: string
  source_type: OpenListTaskCenterSourceType
  created_by_user_id: number | null
  created_by_username: string | null
  retry_of_task_type: OpenListTaskCenterTaskType | null
  retry_of_task_id: string | null
  is_current: boolean
  detail_path: string
  created_at: string | null
  updated_at: string | null
}

export type OpenListTaskCenterAttemptChain = {
  attempt_group_id: string
  current_attempt: OpenListTaskCenterAttempt
  retry_of: OpenListTaskCenterAttempt | null
  attempts: OpenListTaskCenterAttempt[]
}

export type TaskDecision = 'CONFIRM_IDENTITY' | 'CONFIRM_REPLACE' | 'CONFIRM_MISSING' | 'REJECT' | 'RECHECK' | 'RESUME' | 'REQUEUE' | 'CANCEL_DOWNLOAD'
export type TaskFileStatus = 'PENDING' | 'UNKNOWN' | 'FAILED' | 'VERIFIED'

export type TaskExecutionFile = {
  ordinal: number | null
  source_path: string | null
  target_name: string | null
  bytes: number | null
  episode: number | null
  kind: 'VIDEO' | 'SUBTITLE' | 'RETAIN' | 'DISCARD' | 'UNKNOWN'
  reason: string | null
  mount_issue?: string | null
  pointer_name?: string | null
  mount: TaskFileStatus | 'SKIPPED' | null
  strm: TaskFileStatus | null
  emby: TaskFileStatus | null
}

export type PublicationBatch = {
  key: string
  operation: string
  sources: string[]
  targets: string[]
  registered: number
  returned: number | null
  confirmed: number | null
  blocked: boolean
}

export type TaskExecution = {
  verification?: {
    operation: string
    label: string
    location: string | null
    started: number
    timeout_ms: number | null
    rounds: number
    forced: number
    matched: number
    total: number
    error: string | null
  } | null
  batches?: PublicationBatch[]
  observations?: Record<string, number>
  delivery_error?: string | null
  poster_url: string | null
  season: number | null
  magnet_hint: string | null
  target_directory: string | null
  phase: 'IDENTITY_CONFIRM' | 'REPLACE_CONFIRM' | 'MISSING_CONFIRM' | 'REVIEW' | 'STOPPED' | 'ORGANIZING' | 'MOUNT' | 'STRM' | 'EMBY' | 'COMPLETE' | 'REJECTED' | null
  message: string | null
  actions: TaskDecision[]
  revision: number | null
  previous_video_count: number | null
  missing_episodes: number[]
  checks: Array<{
    key: 'identity' | 'episodes' | 'keep' | 'extra'
    label: string
    result: 'PASS' | 'WARN' | 'CONFLICT'
    reason: string
  }>
  files: TaskExecutionFile[]
  milestones: Record<string, number>
}

export type OpenListTaskCenterDetail = {
  display: TaskDisplay
  retry_actions: Array<'MAGNET' | 'RELEASE' | 'ADULT_BATCH'>
  execution?: TaskExecution | null
  task_type: OpenListTaskCenterTaskType
  id: string
  product_type: OpenListTaskCenterProductType
  created_by_user_id: number | null
  created_by_username: string | null
  title: string
  status: MagnetIngestTaskStatus
  stage: string
  source_type: OpenListTaskCenterSourceType
  release_title: string | null
  release_indexer: string | null
  release_size: number | null
  resolution_tags: string[]
  quality_tag: string | null
  dynamic_range_tags: string[]
  progress_summary: string
  progress: OpenListTaskCenterProgress
  error_message: string | null
  last_warning_or_error_log: OpenListTaskCenterLog | null
  logs: OpenListTaskCenterLog[]
  logs_has_older: boolean
  logs_has_newer: boolean
  is_active: boolean
  pending_explanation: string | null
  batch_download_links: string[] | null
  failed_magnets: Array<{ number: string; magnet: string }>
  attempt_chain: OpenListTaskCenterAttemptChain
  created_at: string | null
  updated_at: string | null
  finished_at: string | null
}

export type OpenListTaskCenterLogsData = {
  logs: OpenListTaskCenterLog[]
  has_older: boolean
  has_newer: boolean
  min_log_id: number | null
  max_log_id: number | null
}

export type OpenListManualMagnetRetryResult = {
  task_type: OpenListTaskCenterTaskType
  id: string
  detail_path: string
}

export type OpenListReleaseRetryContext = {
  selected_episodes?: string | null
  tmdb_id: number | null
  task_type: 'MOVIE' | 'SERIES' | 'ANIME'
  task_id: string
  product_type: 'MOVIE' | 'SERIES' | 'ANIME'
  title: string
  original_title: string | null
  year: number | null
  season_number: number | null
  quality_tag: OpenListQualityTag | null
  release_title: string | null
  release_indexer: string | null
  release_size: number | null
  resolution_tags: string[]
  dynamic_range_tags: string[]
}

export type OpenListReleaseRetryPayload = Pick<
  ProwlarrRelease,
  | 'title'
  | 'indexer'
  | 'size'
  | 'indexer_id'
  | 'download_ref'
  | 'resolution_tags'
  | 'dynamic_range_tags'
>
