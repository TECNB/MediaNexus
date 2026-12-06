import { isAxiosError } from 'axios'
import { useEffect, useRef, useState } from 'react'
import type { ChangeEvent, KeyboardEvent } from 'react'
import {
  ChevronRight,
  FileText,
  RefreshCcw,
  Search,
  Upload,
} from 'lucide-react'

import { PageContainer } from '@/components/layout/page-container'
import {
  OperationalLogPanel,
  type OperationalLogEntry,
  type OperationalLogStatus,
} from '@/components/operation-log/operational-log-panel'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import {
  listEmbyLibraries,
  refreshEmbyLibrary,
} from '@/lib/api/emby-libraries'
import {
  getSeriesSeasons,
  isRequestCanceledError,
  searchMovies,
  searchSeries,
} from '@/lib/api/resources'
import {
  getSubtitleUpload,
  listSubtitleLocations,
  listSubtitleUploadLogs,
  listSubtitleUploads,
  prepareSubtitleByAssociation,
  commitSubtitlePreparation,
} from '@/lib/api/subtitles'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { EmbyLibrarySummary } from '@/types/emby-library'
import type { MovieSearchItem, SeriesSearchItem } from '@/types/resources'
import type {
  SubtitleUploadResponse,
  SubtitleUploadStatus,
  SubtitleLocation,
  SubtitlePreparation,
  SubtitleCommitFile,
} from '@/types/subtitles'

import { SubtitlePreparationPreview } from './preparation-preview'
import { SubtitleUploadFileCheck } from './upload-file-check'

type ProcessStatus = 'mounted' | 'uploaded' | 'matching' | 'failed'
type AssociationStatus = 'idle' | 'loading' | 'success' | 'empty' | 'error'
type EmbyLibraryLoadStatus = 'loading' | 'success' | 'empty' | 'error'

type RecentProcessRecord = {
  uploadId: string
  fileName: string
  language: string
  project: string
  status: ProcessStatus
  time: string
}

type SubtitleAssociationItem = {
  id: string
  title: string
  originalTitle?: string
  year?: number
  poster?: string
  tmdbId?: number
  mediaType: 'movie' | 'series'
  subtitle: string
}

type LastUploadResult = {
  fileName: string
  projectTitle: string
  response: SubtitleUploadResponse
}

const demoToastMessage = '演示模式：当前仅展示前端搜索与选择交互'
const supportedSubtitleUploadExtensions = ['srt', 'ass', 'sup', 'ssa', 'vtt', 'zip', 'rar', '7z']
const subtitleLogPollIntervalMs = 5000
const subtitleListPollIntervalMs = 5000
const subtitleLogStageLabels: Record<string, string> = {
  created: '已创建',
  extracting: '解析文件',
  target_checking: '检查目录',
  planning: '规划文件',
  uploading: '上传中',
  uploaded: '已上传',
  refreshing_as: '刷新 SmartStrm',
  waiting_for_as: '等待识别',
  waiting_for_emby: '等待 Emby 识别',
  emby_pending: 'Emby 待确认',
  completed: '字幕已可用',
  failed: '失败',
}
const subtitleTerminalLogStages = new Set(['waiting_for_as', 'completed', 'failed'])

const processStatusMeta: Record<
  ProcessStatus,
  {
    label: string
    badgeClassName: string
    dotClassName: string
  }
> = {
  mounted: {
    label: '等待确认',
    badgeClassName: 'bg-emerald-50 text-emerald-700',
    dotClassName: 'bg-emerald-500',
  },
  uploaded: {
    label: '字幕已可用',
    badgeClassName: 'bg-emerald-50 text-emerald-700',
    dotClassName: 'bg-emerald-500',
  },
  matching: {
    label: '处理中',
    badgeClassName: 'bg-amber-50 text-amber-700',
    dotClassName: 'bg-amber-500',
  },
  failed: {
    label: '失败',
    badgeClassName: 'bg-rose-50 text-rose-700',
    dotClassName: 'bg-rose-500',
  },
}

function formatFileSize(size: number) {
  if (size >= 1024 * 1024) {
    return `${(size / (1024 * 1024)).toFixed(1)} MB`
  }

  if (size >= 1024) {
    return `${Math.round(size / 1024)} KB`
  }

  return `${size} B`
}

function getFileExtension(fileName: string) {
  const segments = fileName.trim().toLowerCase().split('.')

  if (segments.length < 2) {
    return ''
  }

  return segments[segments.length - 1] ?? ''
}

function isSupportedSubtitleUploadFile(file: File) {
  return supportedSubtitleUploadExtensions.includes(getFileExtension(file.name))
}

function inferSubtitleLanguageLabel(fileName: string) {
  const normalizedName = fileName.toLowerCase()

  if (normalizedName.includes('.chs') || normalizedName.includes('.sc')) {
    return '简体中文'
  }

  if (normalizedName.includes('.cht') || normalizedName.includes('.tc')) {
    return '繁体中文'
  }

  if (normalizedName.includes('.zh') && normalizedName.includes('.en')) {
    return '双语'
  }

  if (normalizedName.includes('.zh')) {
    return '中文字幕'
  }

  if (normalizedName.includes('.en')) {
    return '英语'
  }

  return '待识别'
}

function getAssociationLibraryYear(item: SubtitleAssociationItem) {
  if (typeof item.year !== 'number' || !Number.isFinite(item.year)) {
    return null
  }

  return item.year
}

function getAssociationProjectLabel(
  item: SubtitleAssociationItem,
  seasonNumber?: number | null,
) {
  const year = getAssociationLibraryYear(item)
  const baseLabel = year ? `${item.title} (${year})` : item.title

  if (item.mediaType === 'series' && seasonNumber) {
    return `${baseLabel} · Season ${seasonNumber}`
  }

  return baseLabel
}

function formatRecordTime(value: string | null) {
  if (!value) {
    return '刚刚'
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '刚刚'
  }

  return new Intl.DateTimeFormat('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)
}

function mapUploadStatus(status: SubtitleUploadResponse['status']): ProcessStatus {
  if (status === 'FAILED') {
    return 'failed'
  }

  if (status === 'SUCCEEDED') return 'uploaded'

  if (status === 'WAITING_FOR_AS') {
    return 'mounted'
  }

  return 'matching'
}

function buildRecentProcessRecord(
  upload: SubtitleUploadResponse,
): RecentProcessRecord {
  const yearLabel = upload.year ? ` (${upload.year})` : ''
  const seasonLabel =
    upload.media_type === 'SERIES' && upload.season_number
      ? ` · Season ${upload.season_number}`
      : ''

  return {
    uploadId: upload.id,
    fileName: upload.source_file_name,
    language: inferSubtitleLanguageLabel(upload.source_file_name),
    project: `${upload.title}${yearLabel}${seasonLabel}`,
    status: mapUploadStatus(upload.status),
    time: formatRecordTime(upload.created_at),
  }
}

function buildUploadFailureLog(message: string): OperationalLogEntry {
  return {
    id: `upload-failed-${Date.now()}`,
    level: 'ERROR',
    stage: 'failed',
    message,
    detail: null,
    created_at: new Date().toISOString(),
  }
}

function buildAssociationSubtitle({
  title,
  originalTitle,
  year,
  mediaType,
}: {
  title: string
  originalTitle?: string | null
  year?: number | null
  mediaType: SubtitleAssociationItem['mediaType']
}) {
  const parts = [
    originalTitle?.trim() && originalTitle.trim() !== title.trim()
      ? originalTitle.trim()
      : null,
    typeof year === 'number' ? String(year) : null,
    mediaType === 'movie' ? '电影' : '电视剧',
  ].filter(Boolean)

  return parts.join(' · ')
}

function normalizeMovieAssociationItem(
  item: MovieSearchItem,
): SubtitleAssociationItem {
  return {
    id: item.id,
    title: item.title,
    originalTitle: item.original_title?.trim() || undefined,
    year: item.year ?? undefined,
    poster: item.poster?.trim() || undefined,
    mediaType: 'movie',
    subtitle: buildAssociationSubtitle({
      title: item.title,
      originalTitle: item.original_title,
      year: item.year,
      mediaType: 'movie',
    }),
  }
}

function normalizeSeriesAssociationItem(
  item: SeriesSearchItem,
): SubtitleAssociationItem {
  return {
    id: item.id,
    title: item.title,
    originalTitle: item.original_title?.trim() || undefined,
    year: item.year ?? undefined,
    poster: item.poster?.trim() || undefined,
    tmdbId: item.tmdb_id ?? undefined,
    mediaType: 'series',
    subtitle: buildAssociationSubtitle({
      title: item.title,
      originalTitle: item.original_title,
      year: item.year,
      mediaType: 'series',
    }),
  }
}

async function searchAssociationItems(
  term: string,
  signal?: AbortSignal,
): Promise<SubtitleAssociationItem[]> {
  const [movies, series] = await Promise.all([
    searchMovies(term, signal),
    searchSeries(term, signal),
  ])

  return [
    ...movies.map(normalizeMovieAssociationItem),
    ...series.map(normalizeSeriesAssociationItem),
  ].slice(0, 6)
}

function PosterPlaceholder({
  mediaType,
}: {
  mediaType: SubtitleAssociationItem['mediaType']
}) {
  return (
    <div
      className={cn(
        'relative shrink-0 overflow-hidden rounded-[10px] border border-slate-200 bg-[linear-gradient(180deg,#f4f6f8_0%,#eef2f6_100%)]',
        mediaType === 'movie' ? 'h-12 w-8' : 'h-10 w-10 rounded-[12px]',
      )}
    >
      <div className="absolute inset-x-1.5 top-1.5 h-1 rounded-full bg-white/80" />
      <div className="absolute inset-x-1.5 top-4 h-5 rounded-[6px] bg-white/45" />
      <div className="absolute inset-x-2 bottom-1.5 h-1 rounded-full bg-white/70" />
    </div>
  )
}

function AssociationPoster({ item }: { item: SubtitleAssociationItem }) {
  const [hasImageError, setHasImageError] = useState(false)
  const posterSrc = item.poster?.trim()

  if (!posterSrc || hasImageError) {
    return <PosterPlaceholder mediaType={item.mediaType} />
  }

  return (
    <img
      src={posterSrc}
      alt={item.title}
      loading="lazy"
      className={cn(
        'shrink-0 overflow-hidden rounded-[10px] border border-slate-200 object-cover',
        item.mediaType === 'movie' ? 'h-12 w-8' : 'h-10 w-10 rounded-[12px]',
      )}
      onError={() => setHasImageError(true)}
    />
  )
}

function AssociationLoadingState() {
  return (
    <div className="space-y-1 p-2">
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="flex items-center gap-3 rounded-[16px] border border-transparent px-3 py-2.5"
        >
          <PosterPlaceholder mediaType={item === 2 ? 'series' : 'movie'} />
          <div className="min-w-0 flex-1 space-y-2">
            <div className="h-3 w-32 rounded-full bg-slate-100" />
            <div className="h-2.5 w-44 rounded-full bg-slate-100" />
          </div>
        </div>
      ))}
    </div>
  )
}

function AssociationStateMessage({ message }: { message: string }) {
  return (
    <div className="px-4 py-4 text-sm text-slate-500">{message}</div>
  )
}

type AssociationResultItemProps = {
  item: SubtitleAssociationItem
  isSelected: boolean
  onSelect: (item: SubtitleAssociationItem) => void
}

function AssociationResultItem({
  item,
  isSelected,
  onSelect,
}: AssociationResultItemProps) {
  return (
    <button
      type="button"
      className={cn(
        'flex w-full items-center gap-3 rounded-[16px] border px-3 py-2.5 text-left transition-colors',
        isSelected
          ? 'border-slate-200 bg-slate-50 shadow-[0_8px_20px_rgba(15,23,42,0.04)]'
          : 'border-transparent bg-white hover:border-slate-200 hover:bg-slate-50/80',
      )}
      onClick={() => onSelect(item)}
    >
      <AssociationPoster item={item} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-950">
          {item.title}
        </p>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {item.subtitle}
        </p>
      </div>

      <div
        className={cn(
          'h-2 w-2 rounded-full transition-colors',
          isSelected ? 'bg-slate-300' : 'bg-slate-100',
        )}
      />
    </button>
  )
}

type MediaAssociationComboboxProps = {
  disabled: boolean
  keyword: string
  open: boolean
  status: AssociationStatus
  items: SubtitleAssociationItem[]
  selectedItem: SubtitleAssociationItem | null
  errorMessage: string | null
  onKeywordChange: (value: string) => void
  onInputFocus: () => void
  onClose: () => void
  onSubmit: () => void
  onSelectItem: (item: SubtitleAssociationItem) => void
  onDemoInteraction: () => void
}

function MediaAssociationCombobox({
  disabled,
  keyword,
  open,
  status,
  items,
  selectedItem,
  errorMessage,
  onKeywordChange,
  onInputFocus,
  onClose,
  onSubmit,
  onSelectItem,
  onDemoInteraction,
}: MediaAssociationComboboxProps) {
  const containerRef = useRef<HTMLFieldSetElement | null>(null)
  const isManualMode = true
  const isSearching = status === 'loading'
  const isSearchDisabled = isSearching || !keyword.trim()
  const shouldRenderPanel = open && status !== 'idle'

  useEffect(() => {
    if (!shouldRenderPanel) {
      return
    }

    const handleOutsideClick = (event: MouseEvent) => {
      if (!containerRef.current) {
        return
      }

      if (containerRef.current.contains(event.target as Node)) {
        return
      }

      onClose()
    }

    document.addEventListener('mousedown', handleOutsideClick)

    return () => {
      document.removeEventListener('mousedown', handleOutsideClick)
    }
  }, [onClose, shouldRenderPanel])

  return (
    <fieldset
      disabled={disabled}
      ref={containerRef}
      className="relative min-w-0 rounded-[26px] border border-slate-200 bg-white/95 p-4 shadow-shell"
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-semibold text-slate-950">
              关联库中项目
            </h3>
            <p className="text-xs text-slate-400">Link to Library Item</p>
          </div>

          <div className="flex w-full items-center justify-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 md:w-auto">
            <span
              className={cn(
                'min-w-0 text-[11px] transition-colors',
                isManualMode ? 'text-slate-400' : 'text-slate-900',
              )}
            >
              智能自动匹配
            </span>

            <button
              type="button"
              role="switch"
              aria-checked={isManualMode}
              aria-label="切换媒体关联模式"
              className={cn(
                'relative inline-flex h-5 w-9 items-center rounded-full border transition-colors',
                isManualMode
                  ? 'border-slate-900 bg-slate-900'
                  : 'border-slate-200 bg-slate-200',
              )}
              onClick={onDemoInteraction}
            >
              <span
                className={cn(
                  'pointer-events-none inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
                  isManualMode ? 'translate-x-4' : 'translate-x-0.5',
                )}
              />
            </button>

            <span
              className={cn(
                'min-w-0 text-[11px] transition-colors',
                isManualMode ? 'text-slate-900' : 'text-slate-400',
              )}
            >
              手动指定项目
            </span>
          </div>
        </div>

        <div className="relative z-20">
          <form
            onSubmit={(event) => {
              event.preventDefault()

              if (isSearchDisabled) {
                return
              }

              onSubmit()
            }}
            className="relative"
          >
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />

            <input
              type="search"
              value={keyword}
              autoComplete="off"
              aria-label="搜索库中媒体项目"
              placeholder="搜索电影、电视剧..."
              className="h-11 w-full rounded-[18px] border border-slate-200 bg-white pl-10 pr-[88px] text-sm font-medium text-slate-900 shadow-[0_0_0_1px_rgba(15,23,42,0.02),0_10px_30px_rgba(15,23,42,0.04)] outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-200/60"
              onChange={(event) => onKeywordChange(event.target.value)}
              onFocus={onInputFocus}
            />

            <Button
              type="submit"
              size="sm"
              disabled={isSearchDisabled}
              aria-busy={isSearching}
              className="absolute right-1.5 top-1/2 h-8 -translate-y-1/2 rounded-[14px] bg-slate-950 px-3 text-xs font-medium text-white shadow-none hover:bg-black"
            >
              {isSearching ? '搜索中...' : '搜索'}
            </Button>
          </form>

          {selectedItem ? (
            <p className="mt-2 text-xs text-slate-400">
              当前已选择：{selectedItem.subtitle}
            </p>
          ) : null}

          {shouldRenderPanel ? (
            <div className="absolute left-0 top-full z-30 mt-2 w-full rounded-[22px] border border-slate-200 bg-white shadow-md">
              {status === 'loading' ? <AssociationLoadingState /> : null}
              {status === 'success' ? (
                <div className="space-y-1 p-2">
                  {items.map((item) => (
                    <AssociationResultItem
                      key={`${item.mediaType}-${item.id}`}
                      item={item}
                      isSelected={selectedItem?.id === item.id}
                      onSelect={onSelectItem}
                    />
                  ))}
                </div>
              ) : null}
              {status === 'empty' ? (
                <AssociationStateMessage message="未找到匹配的库中项目" />
              ) : null}
              {status === 'error' ? (
                <AssociationStateMessage
                  message={errorMessage ?? '搜索失败，请稍后重试'}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </fieldset>
  )
}

type RecentSubtitleTableProps = {
  records: RecentProcessRecord[]
  onViewAll: () => void
  onSelectRecord: (record: RecentProcessRecord) => void
}

function RecentSubtitleTable({
  records,
  onViewAll,
  onSelectRecord,
}: RecentSubtitleTableProps) {
  return (
    <section className="min-w-0 rounded-[26px] border border-slate-200 bg-white/95 p-4 shadow-shell">
      <div className="flex items-center justify-between gap-4">
        <div className="space-y-0.5">
          <h3 className="text-sm font-semibold text-slate-950">最近处理</h3>
          <p className="text-xs text-slate-400">
            展示最近处理结果与本地上传反馈。
          </p>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="rounded-xl px-3 text-slate-500 hover:bg-slate-100 hover:text-slate-950"
          onClick={onViewAll}
        >
          查看全部
        </Button>
      </div>

      <div className="mt-3 overflow-hidden rounded-[20px] border border-slate-200">
        <div className="overflow-x-auto">
          <table className="min-w-[760px] divide-y divide-slate-200 text-left">
            <thead className="bg-slate-50/90">
              <tr className="text-[11px] text-slate-400">
                <th className="px-4 py-2.5 font-medium">文件名</th>
                <th className="px-4 py-2.5 font-medium">语言</th>
                <th className="px-4 py-2.5 font-medium">项目</th>
                <th className="px-4 py-2.5 font-medium">状态</th>
                <th className="px-4 py-2.5 text-right font-medium">时间</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {records.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-6 text-center text-sm text-slate-400"
                  >
                    暂无字幕上传记录
                  </td>
                </tr>
              ) : null}
              {records.map((record) => {
                const statusMeta = processStatusMeta[record.status]

                return (
                  <tr
                    key={record.uploadId}
                    className="cursor-pointer transition-colors hover:bg-slate-50/80"
                    onClick={() => onSelectRecord(record)}
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-sm font-medium text-slate-900">
                      {record.fileName}
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-500">
                      <span className="inline-flex whitespace-nowrap rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-medium text-slate-600">
                        {record.language}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-500">
                      {record.project}
                    </td>
                    <td className="px-4 py-3 text-sm">
                      <span
                        className={cn(
                          'inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-[11px] font-medium',
                          statusMeta.badgeClassName,
                        )}
                      >
                        <span
                          className={cn(
                            'h-1.5 w-1.5 rounded-full',
                            statusMeta.dotClassName,
                          )}
                        />
                        {statusMeta.label}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-sm text-slate-400">
                      {record.time}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

type UploadResultSummaryProps = {
  uploadStatus: SubtitleUploadStatus
  uploadErrorMessage: string | null
  lastUploadResult: LastUploadResult | null
}

function UploadResultSummary({
  uploadStatus,
  uploadErrorMessage,
  lastUploadResult,
}: UploadResultSummaryProps) {
  if (uploadStatus === 'error' && uploadErrorMessage) {
    return (
      <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
        {uploadErrorMessage}
      </div>
    )
  }

  if (uploadStatus === 'success' && lastUploadResult) {
    const { fileName, projectTitle, response } = lastUploadResult

    if (response.status === 'PROCESSING') {
      return (
        <div className="rounded-[18px] border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <p className="font-medium">
            已接收：{fileName} → {projectTitle}
          </p>
          <p className="mt-1 text-xs text-amber-700/90">
            后台正在解析并上传字幕，右侧日志会自动更新。
          </p>
        </div>
      )
    }

    if (response.status === 'FAILED') {
      return (
        <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {response.error_message || '字幕后台处理失败'}
        </div>
      )
    }

    return (
      <div className="rounded-[18px] border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
        <p className="font-medium">
          已上传：{fileName} → {projectTitle}
        </p>
        <p className="mt-1 break-all text-xs text-emerald-700/90">
          目标目录：{response.target_path}
        </p>
        <p className="mt-1 text-xs text-emerald-700/90">
          {response.status === 'SUCCEEDED'
            ? `${response.files.length} 个字幕已由 Emby 识别且可读。`
            : response.stage === 'emby_pending'
              ? `${response.error_message || 'Emby 尚未确认对应外部字幕'}；每分钟继续只读检查，不重复上传或刷新。`
              : '字幕已上传，等待 Emby 识别；前 60 秒每 5 秒检查一次。'}
        </p>
      </div>
    )
  }

  return null
}

export function SubtitleManagePage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const associationRequestControllerRef = useRef<AbortController | null>(null)
  const associationLatestRequestIdRef = useRef(0)
  const seasonLatestRequestIdRef = useRef(0)
  const locationRequestControllerRef = useRef<AbortController | null>(null)
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [preparation, setPreparation] = useState<SubtitlePreparation | null>(null)
  const [toastMessage, setToastMessage] = useState<string | null>(null)
  const [uploadStatus, setUploadStatus] =
    useState<SubtitleUploadStatus>('idle')
  const [uploadErrorMessage, setUploadErrorMessage] = useState<string | null>(
    null,
  )
  const [lastUploadResult, setLastUploadResult] =
    useState<LastUploadResult | null>(null)
  const [recentProcessRecords, setRecentProcessRecords] =
    useState<RecentProcessRecord[]>([])
  const [systemLogRecords, setSystemLogRecords] = useState<
    OperationalLogEntry[]
  >([])
  const [systemLogStatus, setSystemLogStatus] =
    useState<OperationalLogStatus>('loading')
  const [systemLogError, setSystemLogError] = useState<string | null>(null)
  const [selectedLogUploadId, setSelectedLogUploadId] = useState<string | null>(
    null,
  )
  const [associationKeyword, setAssociationKeyword] = useState('')
  const [associationOpen, setAssociationOpen] = useState(false)
  const [associationStatus, setAssociationStatus] =
    useState<AssociationStatus>('idle')
  const [associationItems, setAssociationItems] = useState<
    SubtitleAssociationItem[]
  >([])
  const [selectedAssociationItem, setSelectedAssociationItem] =
    useState<SubtitleAssociationItem | null>(null)
  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState(1)
  const [subtitleLocations, setSubtitleLocations] = useState<SubtitleLocation[]>([])
  const [selectedTargetId, setSelectedTargetId] = useState('')
  const [seriesSeasonOptions, setSeriesSeasonOptions] = useState<number[]>([])
  const [seriesSeasonStatus, setSeriesSeasonStatus] =
    useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [associationErrorMessage, setAssociationErrorMessage] = useState<
    string | null
  >(null)
  const [embyLibraries, setEmbyLibraries] = useState<EmbyLibrarySummary[]>([])
  const [selectedEmbyLibraryId, setSelectedEmbyLibraryId] = useState('')
  const [embyLibraryLoadStatus, setEmbyLibraryLoadStatus] =
    useState<EmbyLibraryLoadStatus>('loading')
  const [embyLibraryRefreshPending, setEmbyLibraryRefreshPending] =
    useState(false)

  useEffect(() => {
    setSubtitleLocations([])
    setSelectedTargetId('')
    setUploadErrorMessage(null)
    setUploadStatus('idle')
    return () => {
      locationRequestControllerRef.current?.abort()
    }
  }, [selectedAssociationItem, selectedSeasonNumber])

  useEffect(() => {
    setPreparation(null)
    setUploadErrorMessage(null)
    setUploadStatus('idle')
    setLastUploadResult(null)
  }, [selectedAssociationItem, selectedSeasonNumber, selectedTargetId])

  useEffect(() => {
    if (!toastMessage) {
      return
    }

    const timeoutId = window.setTimeout(() => {
      setToastMessage(null)
    }, 2200)

    return () => {
      window.clearTimeout(timeoutId)
    }
  }, [toastMessage])

  useEffect(() => {
    return () => {
      associationRequestControllerRef.current?.abort()
      seasonLatestRequestIdRef.current += 1
    }
  }, [])

  useEffect(() => {
    void refreshUploadHistory()
  }, [])

  useEffect(() => {
    let canceled = false

    const loadLibraries = async () => {
      try {
        const libraries = await listEmbyLibraries()
        if (canceled) {
          return
        }

        setEmbyLibraries(libraries)
        setSelectedEmbyLibraryId((currentLibraryId) =>
          libraries.some((library) => library.id === currentLibraryId)
            ? currentLibraryId
            : (libraries[0]?.id ?? ''),
        )
        setEmbyLibraryLoadStatus(
          libraries.length > 0 ? 'success' : 'empty',
        )
      } catch {
        if (!canceled) {
          setEmbyLibraries([])
          setSelectedEmbyLibraryId('')
          setEmbyLibraryLoadStatus('error')
        }
      }
    }

    void loadLibraries()

    return () => {
      canceled = true
    }
  }, [])

  const hasProcessingUploads = recentProcessRecords.some(
    (record) => record.status === 'matching' || record.status === 'mounted',
  )

  useEffect(() => {
    if (!selectedLogUploadId) {
      return
    }

    let canceled = false
    let requestInFlight = false
    let timeoutId: number | null = null

    const pollSelectedUpload = async () => {
      if (requestInFlight) {
        return
      }

      requestInFlight = true
      let shouldContinuePolling = true
      try {
        const [upload, logs] = await Promise.all([
          getSubtitleUpload(selectedLogUploadId),
          listSubtitleUploadLogs(selectedLogUploadId),
        ])

        if (canceled) {
          return
        }

        const record = buildRecentProcessRecord(upload)
        setRecentProcessRecords((currentRecords) => {
          const exists = currentRecords.some(
            (currentRecord) => currentRecord.uploadId === upload.id,
          )

          return exists
            ? currentRecords.map((currentRecord) =>
                currentRecord.uploadId === upload.id ? record : currentRecord,
              )
            : [record, ...currentRecords]
        })
        setLastUploadResult((currentResult) =>
          currentResult?.response.id === upload.id
            ? { ...currentResult, response: upload }
            : currentResult,
        )
        setSystemLogRecords(logs)
        setSystemLogError(null)
        setSystemLogStatus(logs.length > 0 ? 'success' : 'empty')
        shouldContinuePolling = upload.status === 'PROCESSING' ||
          (upload.status === 'WAITING_FOR_AS' && ['waiting_for_emby', 'emby_pending'].includes(upload.stage))
      } catch (error) {
        if (canceled) {
          return
        }

        const message =
          error instanceof Error && error.message.trim()
            ? error.message.trim()
            : '字幕上传状态加载失败'
        setSystemLogError(message)
        setSystemLogStatus('error')
      } finally {
        requestInFlight = false
        if (!canceled && shouldContinuePolling) {
          timeoutId = window.setTimeout(
            () => void pollSelectedUpload(),
            subtitleLogPollIntervalMs,
          )
        }
      }
    }

    void pollSelectedUpload()

    return () => {
      canceled = true
      if (timeoutId !== null) {
        window.clearTimeout(timeoutId)
      }
    }
  }, [selectedLogUploadId])

  useEffect(() => {
    if (!hasProcessingUploads) {
      return
    }

    let canceled = false
    const pollUploadList = async () => {
      try {
        const uploads = await listSubtitleUploads()

        if (canceled) {
          return
        }

        setRecentProcessRecords(uploads.map(buildRecentProcessRecord))
        setLastUploadResult((currentResult) => {
          if (!currentResult) {
            return null
          }

          const upload = uploads.find(
            (item) => item.id === currentResult.response.id,
          )
          return upload
            ? { ...currentResult, response: upload }
            : currentResult
        })
      } catch {
        // The selected upload poll owns visible error feedback.
      }
    }

    const intervalId = window.setInterval(
      () => void pollUploadList(),
      subtitleListPollIntervalMs,
    )

    return () => {
      canceled = true
      window.clearInterval(intervalId)
    }
  }, [hasProcessingUploads])

  async function refreshUploadHistory(preferredUploadId?: string) {
    setSystemLogStatus('loading')
    setSystemLogError(null)

    try {
      const uploads = await listSubtitleUploads()
      setRecentProcessRecords(uploads.map(buildRecentProcessRecord))

      const selectedUpload =
        uploads.find((upload) => upload.id === preferredUploadId) ?? uploads[0]

      if (!selectedUpload) {
        setSelectedLogUploadId(null)
        setSystemLogRecords([])
        setSystemLogStatus('empty')
        return
      }

      setSelectedLogUploadId(selectedUpload.id)
      const logs = await listSubtitleUploadLogs(selectedUpload.id)
      setSystemLogRecords(logs)
      setSystemLogStatus(logs.length > 0 ? 'success' : 'empty')
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : '字幕上传记录加载失败'

      setSystemLogRecords([])
      setSystemLogError(message)
      setSystemLogStatus('error')
    }
  }

  async function refreshUploadLogs(uploadId: string) {
    setSelectedLogUploadId(uploadId)
    setSystemLogStatus('loading')
    setSystemLogError(null)

    try {
      const logs = await listSubtitleUploadLogs(uploadId)
      setSystemLogRecords(logs)
      setSystemLogStatus(logs.length > 0 ? 'success' : 'empty')
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : '字幕上传日志加载失败'

      setSystemLogRecords([])
      setSystemLogError(message)
      setSystemLogStatus('error')
    }
  }

  function showToast(message: string) {
    setToastMessage(message)
  }

  async function handleEmbyLibraryRefresh() {
    if (!selectedEmbyLibraryId) {
      showToast('请先选择要刷新的 Emby 媒体库')
      return
    }

    setEmbyLibraryRefreshPending(true)
    try {
      const response = await refreshEmbyLibrary(selectedEmbyLibraryId)
      showToast(`${response.libraryName}：${response.message}`)
    } catch (error) {
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : 'Emby 媒体库刷新失败'
      showToast(message)
    } finally {
      setEmbyLibraryRefreshPending(false)
    }
  }

  function openFilePicker() {
    if (locationRequestControllerRef.current || !fileInputRef.current) {
      return
    }

    fileInputRef.current.value = ''
    fileInputRef.current.click()
  }

  function handleUploadZoneKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'Enter' && event.key !== ' ') {
      return
    }

    event.preventDefault()
    openFilePicker()
  }

  function handleFileSelect(event: ChangeEvent<HTMLInputElement>) {
    if (locationRequestControllerRef.current) return
    const file = event.target.files?.[0] ?? null
    setPreparation(null)
    setLastUploadResult(null)
    setUploadStatus('idle')
    setUploadErrorMessage(null)

    if (!file) {
      setSelectedFile(null)
      return
    }

    if (!isSupportedSubtitleUploadFile(file)) {
      event.target.value = ''
      setSelectedFile(null)
      setUploadStatus('error')
      setUploadErrorMessage('支持 .srt、.ass、.sup、.ssa、.vtt 及 ZIP、RAR、7z 原包')
      showToast('支持 .srt、.ass、.sup、.ssa、.vtt 及 ZIP、RAR、7z 原包')
      return
    }

    setSelectedFile(file)
    setUploadStatus('idle')
    setUploadErrorMessage(null)
  }

  function showDemoToast() {
    showToast(demoToastMessage)
  }

  function resetAssociationSearchState({
    keepKeyword = true,
    nextKeyword,
    closePanel = true,
  }: {
    keepKeyword?: boolean
    nextKeyword?: string
    closePanel?: boolean
  } = {}) {
    associationLatestRequestIdRef.current += 1
    associationRequestControllerRef.current?.abort()
    associationRequestControllerRef.current = null
    setAssociationStatus('idle')
    setAssociationItems([])
    setAssociationErrorMessage(null)
    setAssociationOpen(!closePanel)

    if (!keepKeyword) {
      setAssociationKeyword(nextKeyword ?? '')
    }
  }

  function handleAssociationKeywordChange(value: string) {
    if (locationRequestControllerRef.current) return
    resetAssociationSearchState({
      keepKeyword: false,
      nextKeyword: value,
      closePanel: true,
    })
    setSelectedAssociationItem(null)
    setSelectedSeasonNumber(1)
    seasonLatestRequestIdRef.current += 1
    setSeriesSeasonOptions([])
    setSeriesSeasonStatus('idle')
  }

  function handleAssociationInputFocus() {
    if (associationStatus === 'idle') {
      return
    }

    setAssociationOpen(true)
  }

  function handleAssociationClose() {
    setAssociationOpen(false)
  }

  function handleAssociationSubmit() {
    if (locationRequestControllerRef.current || associationStatus === 'loading') {
      return
    }

    const keyword = associationKeyword.trim()
    associationLatestRequestIdRef.current += 1
    const requestId = associationLatestRequestIdRef.current
    associationRequestControllerRef.current?.abort()
    associationRequestControllerRef.current = null

    if (!keyword) {
      setAssociationStatus('idle')
      setAssociationItems([])
      setAssociationErrorMessage(null)
      setAssociationOpen(false)
      return
    }

    const controller = new AbortController()
    associationRequestControllerRef.current = controller
    setAssociationStatus('loading')
    setAssociationItems([])
    setAssociationErrorMessage(null)
    setAssociationOpen(true)

    void searchAssociationItems(keyword, controller.signal)
      .then((items) => {
        if (associationLatestRequestIdRef.current !== requestId) {
          return
        }

        setAssociationStatus(items.length > 0 ? 'success' : 'empty')
        setAssociationItems(items)
        setAssociationErrorMessage(null)
        setAssociationOpen(true)
      })
      .catch((error) => {
        if (controller.signal.aborted || isRequestCanceledError(error)) {
          return
        }

        if (associationLatestRequestIdRef.current !== requestId) {
          return
        }

        console.error('subtitle association search failed', error)

        setAssociationStatus('error')
        setAssociationItems([])
        setAssociationErrorMessage('搜索失败，请稍后重试')
        setAssociationOpen(true)
      })
      .finally(() => {
        if (associationRequestControllerRef.current === controller) {
          associationRequestControllerRef.current = null
        }
      })
  }

  function handleAssociationSelect(item: SubtitleAssociationItem) {
    if (locationRequestControllerRef.current) return
    setSelectedAssociationItem(item)
    setSelectedSeasonNumber(1)
    setSeriesSeasonOptions([])
    setAssociationKeyword(item.title)
    setAssociationOpen(false)

    seasonLatestRequestIdRef.current += 1
    const requestId = seasonLatestRequestIdRef.current

    if (item.mediaType !== 'series') {
      setSeriesSeasonStatus('idle')
      return
    }
    if (!item.tmdbId) {
      setSeriesSeasonStatus('error')
      return
    }

    setSeriesSeasonStatus('loading')
    void getSeriesSeasons(item.tmdbId)
      .then((data) => {
        if (seasonLatestRequestIdRef.current !== requestId) {
          return
        }
        const options = Array.from(
          new Set(
            data.season_numbers.filter(
              (seasonNumber) =>
                Number.isInteger(seasonNumber) && seasonNumber > 0,
            ),
          ),
        ).sort((left, right) => left - right)
        setSeriesSeasonOptions(options)
        setSelectedSeasonNumber(options[0] ?? 1)
        setSeriesSeasonStatus(options.length > 0 ? 'success' : 'error')
      })
      .catch((error) => {
        if (seasonLatestRequestIdRef.current !== requestId) {
          return
        }
        console.error('subtitle series seasons fetch failed', error)
        setSeriesSeasonOptions([])
        setSeriesSeasonStatus('error')
      })
  }

  async function handlePreparationSubmit() {
    if (locationRequestControllerRef.current || uploadStatus === 'submitting') {
      return
    }

    if (!selectedFile) {
      setUploadStatus('error')
      setUploadErrorMessage('请先选择字幕文件')
      showToast('请先选择字幕文件')
      return
    }

    if (!selectedAssociationItem) {
      setUploadStatus('error')
      setUploadErrorMessage('请先关联库中项目')
      showToast('请先关联库中项目')
      return
    }

    const selectedTitle = selectedAssociationItem.title.trim()

    if (!selectedTitle) {
      setUploadStatus('error')
      setUploadErrorMessage('无法获取有效的媒体标题')
      showToast('无法获取有效的媒体标题')
      return
    }

    const libraryYear = getAssociationLibraryYear(selectedAssociationItem)

    if (selectedAssociationItem.mediaType === 'movie' && !libraryYear) {
      setUploadStatus('error')
      setUploadErrorMessage('该项目缺少有效年份，暂时无法上传')
      showToast('该项目缺少有效年份，暂时无法上传')
      return
    }
    if (
      selectedAssociationItem.mediaType === 'series' &&
      (!Number.isInteger(selectedSeasonNumber) || selectedSeasonNumber < 1)
    ) {
      setUploadStatus('error')
      setUploadErrorMessage('请输入有效的剧集季数')
      showToast('请输入有效的剧集季数')
      return
    }
    if (
      selectedAssociationItem.mediaType === 'series' &&
      seriesSeasonStatus === 'loading'
    ) {
      setUploadStatus('error')
      setUploadErrorMessage('请等待剧集季列表加载完成')
      showToast('请等待剧集季列表加载完成')
      return
    }

    setPreparation(null)
    setLastUploadResult(null)
    setUploadStatus('submitting')
    setUploadErrorMessage(null)
    const controller = new AbortController()
    locationRequestControllerRef.current = controller

    try {
      const locations = await listSubtitleLocations({
        mediaType: selectedAssociationItem.mediaType,
        title: selectedTitle,
        originalTitle: selectedAssociationItem.originalTitle,
        year: libraryYear,
        seasonNumber:
          selectedAssociationItem.mediaType === 'series'
            ? selectedSeasonNumber
            : null,
      }, controller.signal)
      if (controller.signal.aborted) return
      setSubtitleLocations(locations)
      if (locations.length === 0) {
        throw new Error('未找到该媒体的源目录，请确认影片和季数。')
      }
      const location = locations.length === 1
        ? locations[0]
        : locations.find((item) => item.target_id === selectedTargetId)
      if (!location) {
        setSelectedTargetId('')
        setUploadStatus('error')
        setUploadErrorMessage('该媒体位于多个账号，请选择字幕要上传的账号。')
        return
      }
      const response = await prepareSubtitleByAssociation({
        file: selectedFile,
        language: 'unknown',
        mediaType: selectedAssociationItem.mediaType,
        title: selectedTitle,
        originalTitle: selectedAssociationItem.originalTitle,
        year: libraryYear,
        seasonNumber:
          selectedAssociationItem.mediaType === 'series'
            ? selectedSeasonNumber
            : null,
        targetId: location.target_id,
      }, controller.signal)
      if (controller.signal.aborted) return
      setPreparation(response)
      setUploadStatus('idle')
    } catch (error) {
      if (controller.signal.aborted || isJavaRequestCanceledError(error)) return
      setUploadStatus('error')
      setUploadErrorMessage(getJavaErrorMessage(error) || '原包解析失败，请重试。')
    } finally {
      if (locationRequestControllerRef.current === controller) {
        locationRequestControllerRef.current = null
      }
    }
  }

  async function handlePreparationCommit(files: SubtitleCommitFile[]) {
    if (locationRequestControllerRef.current || !preparation || !selectedFile || !selectedAssociationItem) return
    if (Date.now() >= new Date(preparation.expires_at).getTime()) {
      setPreparation(null)
      setUploadStatus('error')
      setUploadErrorMessage('预览已过期，请重新解析预览。')
      return
    }
    if (files.length === 0 || files.some((selected) => !preparation.files.some((file) => file.id === selected.id && (file.status === 'READY' || file.conflict_reason === 'DUPLICATE_CANDIDATE')))) return
    const controller = new AbortController()
    locationRequestControllerRef.current = controller
    setUploadStatus('submitting')
    setUploadErrorMessage(null)
    try {
      const response = await commitSubtitlePreparation(preparation.id, files, controller.signal)
      if (controller.signal.aborted) return
      const projectTitle = getAssociationProjectLabel(
        selectedAssociationItem,
        selectedAssociationItem.mediaType === 'series'
          ? selectedSeasonNumber
          : null,
      )
      const uploadedFileName = selectedFile.name

      setUploadStatus('success')
      setLastUploadResult({
        fileName: uploadedFileName,
        projectTitle,
        response,
      })
      setRecentProcessRecords((currentRecords) => [
        {
          uploadId: response.id,
          fileName: uploadedFileName,
          language: inferSubtitleLanguageLabel(uploadedFileName),
          project: projectTitle,
          status: mapUploadStatus(response.status),
          time: '刚刚',
        },
        ...currentRecords.filter((record) => record.uploadId !== response.id),
      ])
      setSelectedLogUploadId(response.id)
      setSystemLogError(null)
      setSystemLogRecords([])
      setSystemLogStatus('loading')
      setPreparation(null)
      setSelectedFile(null)

      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }

      showToast('文件已接收，正在后台处理')
    } catch (error) {
      if (controller.signal.aborted || isJavaRequestCanceledError(error)) return
      const needsNewPreview = isAxiosError(error) && [404, 409, 410].includes(error.response?.status ?? 0)
      const message = `${getJavaErrorMessage(error) || '确认写入失败，请重试。'}${needsNewPreview ? ' 请重新解析预览后再确认写入。' : ''}`
      if (needsNewPreview) setPreparation(null)

      setUploadStatus('error')
      setUploadErrorMessage(message)
      setSystemLogRecords((currentLogs) =>
        [...currentLogs, buildUploadFailureLog(message)].slice(-12),
      )
      setSystemLogError(null)
      setSystemLogStatus('success')
      showToast(message)
    } finally {
      if (locationRequestControllerRef.current === controller) {
        locationRequestControllerRef.current = null
      }
    }
  }

  return (
    <PageContainer
      title="字幕管理"
      description="上传字幕原包，预览匹配和命名后确认写入电影或剧集源目录。"
    >
      <div className="min-w-0 space-y-5">
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <span className="font-medium text-slate-500">字幕管理</span>
          <ChevronRight className="h-3.5 w-3.5" />
          <span>Subtitle Workspace</span>
        </div>

        <div className="grid min-w-0 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-4">
            <section className="min-w-0 rounded-[26px] border border-slate-200 bg-white/95 p-4 shadow-shell">
              <div
                className="group rounded-[22px] border border-dashed border-slate-300 bg-[linear-gradient(180deg,rgba(248,250,252,0.82),rgba(255,255,255,0.98))] px-4 py-8 text-center transition-all duration-200 hover:border-slate-900 hover:shadow-[0_18px_40px_rgba(15,23,42,0.05)] sm:px-6"
                onClick={openFilePicker}
                onKeyDown={handleUploadZoneKeyDown}
                role="button"
                aria-disabled={uploadStatus === 'submitting'}
                tabIndex={uploadStatus === 'submitting' ? -1 : 0}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  disabled={uploadStatus === 'submitting'}
                  accept=".zip,.rar,.7z,.srt,.ass,.sup,.ssa,.vtt"
                  className="hidden"
                  onChange={handleFileSelect}
                />

                <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-slate-200 bg-white text-slate-700 transition-colors group-hover:bg-slate-950 group-hover:text-white">
                  <Upload className="h-5 w-5" />
                </div>

                <h2 className="mt-4 text-sm font-semibold text-slate-950">
                  点击选择字幕文件或原包
                </h2>
                <p className="mt-1.5 text-xs text-slate-500">
                  ASS / SRT / SUP / SSA / VTT · ZIP / RAR / 7z 原包
                </p>

                <span className="mt-4 inline-flex h-9 items-center justify-center rounded-2xl border border-slate-900 px-4 text-sm font-medium text-slate-950 transition-colors group-hover:bg-slate-950 group-hover:text-white">
                  选择文件
                </span>

                {selectedFile ? (
                  <div className="mx-auto mt-4 flex max-w-md items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white/90 px-4 py-2.5 text-sm text-slate-600 shadow-sm">
                    <FileText className="h-4 w-4 shrink-0 text-slate-400" />
                    <span className="truncate font-medium text-slate-900">
                      {selectedFile.name}
                    </span>
                    <span className="text-slate-400">
                      {formatFileSize(selectedFile.size)}
                    </span>
                  </div>
                ) : (
                  <p className="mx-auto mt-4 max-w-full text-xs leading-5 text-slate-400">
                    选择字幕文件后，关联库中项目并解析预览。
                  </p>
                )}
              </div>
            </section>

            <MediaAssociationCombobox
              disabled={uploadStatus === 'submitting'}
              keyword={associationKeyword}
              open={associationOpen}
              status={associationStatus}
              items={associationItems}
              selectedItem={selectedAssociationItem}
              errorMessage={associationErrorMessage}
              onKeywordChange={handleAssociationKeywordChange}
              onInputFocus={handleAssociationInputFocus}
              onClose={handleAssociationClose}
              onSubmit={handleAssociationSubmit}
              onSelectItem={handleAssociationSelect}
              onDemoInteraction={showDemoToast}
            />

            {selectedAssociationItem?.mediaType === 'series' ? (
              <section className="rounded-[22px] border border-slate-200 bg-white/95 p-4 shadow-shell">
                <label
                  htmlFor="subtitle-season-number"
                  className="text-sm font-semibold text-slate-950"
                >
                  目标季数
                </label>
                <p className="mt-0.5 text-xs text-slate-400">
                  字幕将上传到对应的 Season 目录，并按集数匹配视频。
                </p>
                {seriesSeasonStatus === 'loading' ? (
                  <div className="mt-3 flex h-10 items-center gap-2 rounded-[14px] border border-slate-200 bg-slate-50 px-3 text-sm text-slate-500">
                    <RefreshCcw className="h-3.5 w-3.5 animate-spin" />
                    正在加载季列表...
                  </div>
                ) : seriesSeasonOptions.length > 0 ? (
                  <SelectControl
                    id="subtitle-season-number"
                    disabled={uploadStatus === 'submitting'}
                    value={selectedSeasonNumber}
                    wrapperClassName="mt-3"
                    className="rounded-[14px] text-slate-900"
                    onChange={(event) => {
                      if (locationRequestControllerRef.current) return
                      setSelectedSeasonNumber(Number(event.target.value))
                    }}
                  >
                    {seriesSeasonOptions.map((seasonNumber) => (
                      <option key={seasonNumber} value={seasonNumber}>
                        Season {seasonNumber}
                      </option>
                    ))}
                  </SelectControl>
                ) : (
                  <input
                    id="subtitle-season-number"
                    disabled={uploadStatus === 'submitting'}
                    type="number"
                    min={1}
                    step={1}
                    value={selectedSeasonNumber}
                    className="mt-3 h-10 w-full rounded-[14px] border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 outline-none transition focus:border-slate-300 focus:ring-2 focus:ring-slate-200/60"
                    onChange={(event) => {
                      if (locationRequestControllerRef.current) return
                      const value = Number.parseInt(event.target.value, 10)
                      setSelectedSeasonNumber(
                        Number.isFinite(value) ? value : 1,
                      )
                    }}
                  />
                )}
                {seriesSeasonStatus === 'error' ? (
                  <p className="mt-2 text-xs text-amber-600">
                    未能获取季列表，可手动填写目标季数。
                  </p>
                ) : null}
              </section>
            ) : null}

            {subtitleLocations.length > 1 ? (
              <section className="rounded-[22px] border border-slate-200 bg-white/95 p-4 shadow-shell">
                <label htmlFor="subtitle-target" className="text-sm font-semibold text-slate-950">
                  媒体所在账号
                </label>
                <p className="mt-1 text-xs text-slate-500">
                  多个账号都保存了这部媒体，请选择本次字幕的上传位置。
                </p>
                <SelectControl
                  id="subtitle-target"
                  value={selectedTargetId}
                  wrapperClassName="mt-3"
                  disabled={uploadStatus === 'submitting'}
                  onChange={(event) => {
                    if (locationRequestControllerRef.current) return
                    setSelectedTargetId(event.target.value)
                    setUploadErrorMessage(null)
                  }}
                >
                  <option value="">请选择账号</option>
                  {subtitleLocations.map((location) => (
                    <option key={location.target_id} value={location.target_id}>
                      {location.target_name}
                    </option>
                  ))}
                </SelectControl>
              </section>
            ) : null}

            {preparation ? (
              <SubtitlePreparationPreview
                key={preparation.id}
                preparation={preparation}
                pending={uploadStatus === 'submitting'}
                onCommit={(files) => void handlePreparationCommit(files)}
                onCancel={() => {
                  setPreparation(null)
                  setUploadStatus('idle')
                  setUploadErrorMessage(null)
                }}
              />
            ) : null}

            {!preparation ? (
              <Button
                type="button"
                disabled={
                  uploadStatus === 'submitting' ||
                  (selectedAssociationItem?.mediaType === 'series' &&
                    seriesSeasonStatus === 'loading')
                }
                className="h-11 w-full rounded-[18px] bg-slate-950 text-sm font-medium text-white hover:bg-black disabled:bg-slate-200 disabled:text-slate-500"
                onClick={() => {
                  void handlePreparationSubmit()
                }}
              >
                {uploadStatus === 'submitting' ? (
                  <>
                    <RefreshCcw className="h-4 w-4 animate-spin" />
                    正在解析原包…
                  </>
                ) : (
                  '解析原包并预览'
                )}
              </Button>
            ) : null}

            {uploadStatus === 'submitting' && !preparation ? (
              <div className="space-y-2">
                <p role="status" className="text-xs text-slate-500">正在确认目标目录并解析原包，可能需要较长时间；此步骤不会写入远端文件。</p>
                <Button type="button" variant="outline" onClick={() => {
                  locationRequestControllerRef.current?.abort()
                  locationRequestControllerRef.current = null
                  setPreparation(null)
                  setUploadStatus('idle')
                  setUploadErrorMessage(null)
                }}>取消解析</Button>
              </div>
            ) : null}

            <UploadResultSummary
              uploadStatus={uploadStatus}
              uploadErrorMessage={uploadErrorMessage}
              lastUploadResult={lastUploadResult}
            />

            <RecentSubtitleTable
              records={recentProcessRecords}
              onViewAll={() => {
                void refreshUploadHistory()
              }}
              onSelectRecord={(record) => {
                void refreshUploadLogs(record.uploadId)
              }}
            />
          </div>

          <aside className="min-w-0 space-y-5">
            {selectedLogUploadId ? (
              <SubtitleUploadFileCheck key={selectedLogUploadId} uploadId={selectedLogUploadId} />
            ) : null}

            <OperationalLogPanel
              title="字幕上传日志"
              monitorLabel="字幕监控"
              logs={systemLogRecords}
              status={systemLogStatus}
              error={systemLogError}
              emptyLogsMessage="暂无上传日志。"
              loadingMessage="正在加载字幕上传日志..."
              errorFallbackMessage="字幕上传日志加载失败"
              stageLabels={subtitleLogStageLabels}
              terminalStages={subtitleTerminalLogStages}
              scrollKey={selectedLogUploadId}
              contentClassName="min-h-[280px]"
            />

            <section className="rounded-[28px] border border-slate-200 bg-white/95 p-5 shadow-shell">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-slate-950">库概览</h3>
                <p className="text-sm text-slate-500">
                  选择一个 Emby 媒体库进行刷新，不会影响其他媒体库。
                </p>
              </div>

              <div className="mt-5 space-y-3">
                <label
                  className="block text-xs font-medium uppercase tracking-[0.18em] text-slate-400"
                  htmlFor="subtitle-emby-library"
                >
                  目标媒体库
                </label>
                <SelectControl
                  id="subtitle-emby-library"
                  aria-label="选择要刷新的 Emby 媒体库"
                  disabled={
                    embyLibraryLoadStatus !== 'success' ||
                    embyLibraryRefreshPending
                  }
                  value={selectedEmbyLibraryId}
                  onChange={(event) =>
                    setSelectedEmbyLibraryId(event.target.value)
                  }
                >
                  {embyLibraryLoadStatus === 'loading' ? (
                    <option value="">正在加载媒体库...</option>
                  ) : null}
                  {embyLibraryLoadStatus === 'error' ? (
                    <option value="">媒体库加载失败</option>
                  ) : null}
                  {embyLibraryLoadStatus === 'empty' ? (
                    <option value="">暂无可用媒体库</option>
                  ) : null}
                  {embyLibraries.map((library) => (
                    <option key={library.id} value={library.id}>
                      {library.name || library.id}
                    </option>
                  ))}
                </SelectControl>

                <Button
                  type="button"
                  disabled={
                    !selectedEmbyLibraryId || embyLibraryRefreshPending
                  }
                  className="h-10 w-full rounded-[14px] bg-slate-950 text-sm font-medium text-white hover:bg-black disabled:bg-slate-200 disabled:text-slate-500"
                  onClick={() => {
                    void handleEmbyLibraryRefresh()
                  }}
                >
                  <RefreshCcw
                    className={cn(
                      'h-4 w-4',
                      embyLibraryRefreshPending && 'animate-spin',
                    )}
                  />
                  {embyLibraryRefreshPending
                    ? '正在提交刷新...'
                    : '刷新所选媒体库'}
                </Button>
              </div>
            </section>

          </aside>
        </div>
      </div>

      {toastMessage ? (
        <div
          aria-live="polite"
          className="pointer-events-none fixed bottom-6 right-6 z-20"
        >
          <div className="rounded-2xl border border-slate-800 bg-slate-950 px-4 py-3 text-sm text-white shadow-[0_18px_40px_rgba(15,23,42,0.24)]">
            {toastMessage}
          </div>
        </div>
      ) : null}
    </PageContainer>
  )
}
