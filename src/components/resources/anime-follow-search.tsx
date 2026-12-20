import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Check, ChevronDown, ChevronUp, ImageOff, Loader2, RefreshCw, Search, Sparkles } from 'lucide-react'

import { createAnimeMagnetIngestTask } from '@/lib/api/magnet-ingest'
import { checkMediaLibraryPresence } from '@/lib/api/resources'
import { submitManualMagnet } from '@/lib/release-selection'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { analyzeAnimeFollow, getAnimeFollowProviders, searchAnimeFollow, subscribeAnimeFollow } from '@/lib/api/anime-follow'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type {
  AnimeFollowAnalysisItem,
  AnimeSeasonPack,
  AnimeFollowCandidate,
  AnimeFollowSubscriptionResult,
} from '@/types/anime-follow'

type AnimeFollowSearchProps = {
  value: string
  onChange: (value: string) => void
  searchRequest: { term: string; id: number } | null
  onSearch: (term: string) => void
}

type WorkGroup = {
  key: string
  title: string
  cover: string | null
  seasonNumber: number
  seasonLabel: string
  items: AnimeFollowCandidate[]
}

type PanelState = {
  group: string | null
  resolution: string
  subtitle: string
}

const focusClass = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2'

const SUBTITLE_FILTER_TOKENS: Array<{ token: string; label: string }> = [
  { token: '简', label: '简体' },
  { token: '繁', label: '繁体' },
  { token: '内嵌', label: '内嵌' },
  { token: '内封', label: '内封' },
  { token: '外挂', label: '外挂' },
]

function resolutionLabel(value: string | null) {
  const text = value?.trim().toUpperCase().replace(/\s+/g, '') ?? ''
  if (/2160|3840X2160|^4K$|^UHD$/.test(text)) return '2160p'
  if (/1080|1920X1080|^FHD$|^FULLHD$/.test(text)) return '1080p'
  if (/720|1280X720|^HD$/.test(text)) return '720p'
  if (/480|^SD$/.test(text)) return '480p'
  return value?.trim() || ''
}

function packNumbering(pack: AnimeSeasonPack) {
  const last = pack.first_episode + pack.sizes.length - 1
  return `第 ${pack.first_episode}–${last} 集将自动转为本季第 1–${pack.sizes.length} 集`
}

function seasonLabel(season: number) {
  return season > 0 ? `第 ${season} 季` : season === 0 ? '特别篇' : '季度未知'
}

function groupName(item: AnimeFollowCandidate) {
  return item.group?.trim() || '未知发布组'
}

function candidateLabelSignature(item: AnimeFollowCandidate) {
  return JSON.stringify([
    groupName(item),
    resolutionLabel(item.resolution),
    item.subtitle?.trim() || '',
    item.source?.trim() || '',
  ])
}

function candidateDetailsText(item: AnimeFollowCandidate) {
  return [
    resolutionLabel(item.resolution) || null,
    item.subtitle?.trim() || '字幕未标注',
    item.source?.trim() || null,
  ].filter(Boolean).join(' · ')
}

function formatMiB(bytes: number | null) {
  if (bytes == null || !Number.isFinite(bytes) || bytes <= 0) return null
  const mib = bytes / (1024 * 1024)
  if (mib >= 1024) return `${(mib / 1024).toFixed(2)} GiB`
  return `${mib.toFixed(1)} MiB`
}

function formatDelayDays(days: number | null) {
  if (days == null || !Number.isFinite(days)) return null
  if (days === 0) return '播出当日'
  if (days > 0) return `播后 ${days} 天`
  return `提前 ${Math.abs(days)} 天`
}

function formatDelayShort(days: number | null) {
  if (days == null || !Number.isFinite(days)) return null
  if (days === 0) return '当日'
  return days > 0 ? `+${days} 天` : `${days} 天`
}

function formatShortDate(isoDate: string | null) {
  if (!isoDate) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate.trim())
  return match ? `${match[2]}/${match[3]}` : isoDate
}

function formatEpisodeCoverage(analysis: AnimeFollowAnalysisItem) {
  const denom = analysis.total_episodes ?? analysis.aired_episode
  if (analysis.coverage_count != null && denom != null && denom > 0) {
    return `${analysis.coverage_count} / ${denom} 集`
  }
  if (analysis.coverage_count != null && analysis.coverage_count > 0) {
    return `已见 ${analysis.coverage_count} 集`
  }
  if (analysis.published_episode != null && analysis.published_episode > 0) {
    return `单集可见至第 ${analysis.published_episode} 集`
  }
  return null
}

function formatRowAnalysisLine(analysis: AnimeFollowAnalysisItem) {
  const parts: string[] = []
  const coverage = formatEpisodeCoverage(analysis)
  if (coverage) parts.push(coverage)
  if (analysis.estimated_mbps != null && Number.isFinite(analysis.estimated_mbps)) {
    parts.push(`约 ${analysis.estimated_mbps.toFixed(2)} Mbps`)
  } else {
    const size = formatMiB(analysis.median_bytes)
    if (size) parts.push(`单集 ${size}`)
  }
  const delay = formatDelayShort(analysis.median_delay_days)
  if (delay) parts.push(delay)
  if (!parts.length && analysis.reason?.trim()) {
    return analysis.reason.trim()
  }
  if (analysis.reason?.trim() && !analysis.recommended) {
    parts.push(analysis.reason.trim())
  }
  return parts.join(' · ')
}

function compareAnalyzed(a: AnimeFollowAnalysisItem, b: AnimeFollowAnalysisItem) {
  if (a.recommended !== b.recommended) return a.recommended ? -1 : 1
  if (!a.ended && !b.ended && a.median_delay_days !== b.median_delay_days) {
    return (a.median_delay_days ?? Infinity) - (b.median_delay_days ?? Infinity)
  }
  const rateA = a.estimated_mbps ?? -1
  const rateB = b.estimated_mbps ?? -1
  if (rateA !== rateB) return rateB - rateA
  return (b.median_bytes ?? -1) - (a.median_bytes ?? -1)
}

function groupWorks(items: AnimeFollowCandidate[]): WorkGroup[] {
  const groups = new Map<string, WorkGroup>()
  for (const item of items) {
    // Candidate refs identify distinct releases; group only matching work titles AND seasons.
    const title = item.title.trim() || item.original_title.trim() || item.id
    const identity = title.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim()
    const key = JSON.stringify([identity, item.season])
    const existing = groups.get(key)
    if (existing) {
      if (!existing.items.some(candidate => candidate.candidate_ref === item.candidate_ref)) {
        existing.items.push(item)
      }
      existing.cover ||= item.cover
    } else {
      groups.set(key, {
        key,
        title,
        cover: item.cover,
        seasonNumber: item.season,
        seasonLabel: seasonLabel(item.season),
        items: [item],
      })
    }
  }
  return [...groups.values()]
}

function duplicateLabelsForWork(items: AnimeFollowCandidate[]): Map<string, string> {
  const bySignature = new Map<string, AnimeFollowCandidate[]>()
  for (const item of items) {
    const sig = candidateLabelSignature(item)
    const bucket = bySignature.get(sig)
    if (bucket) bucket.push(item)
    else bySignature.set(sig, [item])
  }
  const labels = new Map<string, string>()
  for (const bucket of bySignature.values()) {
    if (bucket.length > 1) {
      bucket.forEach((candidate, index) => {
        labels.set(candidate.candidate_ref, `发布 ${index + 1}`)
      })
    }
  }
  return labels
}

function Poster({ cover, title, compact }: { cover: string | null; title: string; compact?: boolean }) {
  const [failed, setFailed] = useState(false)
  return (
    <div
      className={cn(
        'flex aspect-[2/3] shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-slate-400 transition-all',
        compact ? 'w-14 sm:w-16' : 'w-16 sm:w-28',
      )}
    >
      {cover && !failed
        ? <img src={cover} alt={`${title}海报`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <ImageOff aria-label="暂无海报" className="h-6 w-6" />}
    </div>
  )
}

export function AnimeFollowSearch({ value, onChange, searchRequest, onSearch }: AnimeFollowSearchProps) {
  const [providers, setProviders] = useState<string[]>([])
  const [providerError, setProviderError] = useState<string | null>(null)
  const [providerAttempt, setProviderAttempt] = useState(0)
  const [providersLoading, setProvidersLoading] = useState(true)
  const [site, setSite] = useState('mikan')
  const [items, setItems] = useState<AnimeFollowCandidate[]>([])
  const [total, setTotal] = useState(0)
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [searchError, setSearchError] = useState<string | null>(null)
  const [seasonFilter, setSeasonFilter] = useState<string>('')
  const [panels, setPanels] = useState<Record<string, PanelState>>({})
  const [compareOpen, setCompareOpen] = useState<Record<string, boolean>>({})
  const [matchOpen, setMatchOpen] = useState<Record<string, boolean>>({})
  const navigate = useNavigate()
  const [related, setRelated] = useState<Record<string, string>>({})
  const [packs, setPacks] = useState<AnimeSeasonPack[]>([])
  const [analysisByRef, setAnalysisByRef] = useState<Record<string, AnimeFollowAnalysisItem>>({})
  const [analysisStatus, setAnalysisStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle')
  const [analysisError, setAnalysisError] = useState<string | null>(null)
  const [analysisAttempt, setAnalysisAttempt] = useState(0)
  const [selection, setSelection] = useState<{ candidate: AnimeFollowCandidate; workKey: string; pack?: AnimeSeasonPack } | null>(null)
  const [pending, setPending] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [notice, setNotice] = useState<AnimeFollowSubscriptionResult | null>(null)

  const searchIdRef = useRef(0)
  const analysisControllerRef = useRef<AbortController | null>(null)
  const subscriptionRef = useRef<AbortController | null>(null)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const controller = new AbortController()
    setProvidersLoading(true)
    setProviderError(null)
    void getAnimeFollowProviders(controller.signal).then(result => {
      if (controller.signal.aborted) return
      const available = [...new Set(result.filter(provider => provider.trim()))]
      setProviders(available)
      if (!available.length) setProviderError('暂无可用的搜索站点。')
      setSite(current => available.includes(current) ? current : available.includes('mikan') ? 'mikan' : available[0] ?? 'mikan')
    }).catch(error => {
      if (!controller.signal.aborted && !isJavaRequestCanceledError(error)) {
        setProviderError(getJavaErrorMessage(error) ?? '搜索站点加载失败。')
      }
    }).finally(() => {
      if (!controller.signal.aborted) setProvidersLoading(false)
    })
    return () => controller.abort()
  }, [providerAttempt])

  useEffect(() => {
    const requestId = ++searchIdRef.current
    const controller = new AbortController()
    analysisControllerRef.current?.abort()
    analysisControllerRef.current = null
    setItems([])
    setTotal(0)
    setSeasonFilter('')
    setPanels({})
    setCompareOpen({})
    setMatchOpen({})
    setRelated({})
    setPacks([])
    setAnalysisByRef({})
    setAnalysisStatus('idle')
    setAnalysisError(null)
    setSelection(null)
    setNotice(null)
    setSearchError(null)
    if (!searchRequest?.term || !providers.includes(site) || providersLoading || providerError) {
      setStatus('idle')
      return () => controller.abort()
    }
    setStatus('loading')
    void searchAnimeFollow(searchRequest.term, site, controller.signal).then(result => {
      if (controller.signal.aborted || searchIdRef.current !== requestId) return
      setItems(result.items)
      setTotal(result.total)
      setStatus('success')
      setAnalysisAttempt(current => current + 1)
    }).catch(error => {
      if (controller.signal.aborted || searchIdRef.current !== requestId || isJavaRequestCanceledError(error)) return
      setSearchError(getJavaErrorMessage(error) ?? '追番搜索失败，请重试。')
      setStatus('error')
    })
    return () => controller.abort()
  }, [searchRequest, site, providers, providersLoading, providerError])

  useEffect(() => {
    if (status !== 'success' || !items.length || analysisAttempt === 0) return
    const refs = [...new Set(items.map(item => item.candidate_ref).filter(Boolean))].slice(0, 100)
    if (!refs.length) return

    const requestId = searchIdRef.current
    const controller = new AbortController()
    analysisControllerRef.current?.abort()
    analysisControllerRef.current = controller
    setAnalysisStatus('loading')
    setAnalysisError(null)

    void analyzeAnimeFollow(refs, controller.signal).then(result => {
      if (controller.signal.aborted || searchIdRef.current !== requestId) return
      const next: Record<string, AnimeFollowAnalysisItem> = {}
      for (const entry of result.items ?? []) {
        if (entry.candidate_ref) next[entry.candidate_ref] = entry
      }
      setRelated(result.related ?? {})
      setPacks(result.packs ?? [])
      setAnalysisByRef(next)
      setAnalysisStatus('success')
    }).catch(error => {
      if (controller.signal.aborted || searchIdRef.current !== requestId || isJavaRequestCanceledError(error)) return
      setAnalysisError(getJavaErrorMessage(error) ?? '发布组分析暂不可用，不影响手动选择订阅。')
      setAnalysisStatus('error')
    })

    return () => {
      controller.abort()
      if (analysisControllerRef.current === controller) analysisControllerRef.current = null
    }
  }, [status, items, analysisAttempt])

  useEffect(() => () => {
    analysisControllerRef.current?.abort()
    subscriptionRef.current?.abort()
  }, [])

  useEffect(() => {
    const dialog = dialogRef.current
    if (!selection || !dialog) return
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    dialog.showModal()
    cancelRef.current?.focus()
    return () => {
      dialog.close()
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [selection])

  const seasons = useMemo(() => {
    const unique = [...new Set(items.map(item => item.season))]
    return unique.sort((a, b) => {
      if (a > 0 && b > 0) return b - a
      if (a > 0) return -1
      if (b > 0) return 1
      return b - a
    })
  }, [items])

  const filteredBySeason = useMemo(
    () => (seasonFilter ? items.filter(item => String(item.season) === seasonFilter) : items),
    [items, seasonFilter],
  )

  const works = useMemo(() => groupWorks(filteredBySeason), [filteredBySeason])

  function updatePanel(workKey: string, next: PanelState | null) {
    setPanels(current => {
      const updated = { ...current }
      if (next) updated[workKey] = next
      else delete updated[workKey]
      return updated
    })
  }

  function toggleGroupPanel(workKey: string, group: string | null) {
    setPanels(current => {
      const existing = current[workKey]
      if (group === null) {
        if (existing && existing.group === null) {
          const updated = { ...current }
          delete updated[workKey]
          return updated
        }
        return { ...current, [workKey]: { group: null, resolution: '', subtitle: '' } }
      }
      if (existing && existing.group === group) {
        const updated = { ...current }
        delete updated[workKey]
        return updated
      }
      return { ...current, [workKey]: { group, resolution: '', subtitle: '' } }
    })
  }

  async function confirmSubscription() {
    if (!selection?.candidate.candidate_ref || (!selection.pack && selection.candidate.subscribed) || subscriptionRef.current) return
    const candidate = selection.candidate
    const requestId = searchIdRef.current
    const controller = new AbortController()
    subscriptionRef.current = controller
    setPending(true)
    setSubmitError(null)
    try {
      if (selection.pack) {
        const pack = selection.pack
        const stock = await checkMediaLibraryPresence({
          manual_category: 'ANIME', media_type: 'series', tmdb_id: pack.tmdb_id, season_number: pack.season,
        }, controller.signal)
        if (controller.signal.aborted || searchIdRef.current !== requestId) return
        if (stock.active_task_id) {
          navigate('/tasks/' + (stock.active_task_type ?? 'anime') + '/' + encodeURIComponent(stock.active_task_id))
          return
        }
        if (stock.replacement_conflict || !stock.check_available || stock.exists) {
          setSubmitError(stock.replacement_conflict || (stock.exists
            ? '本季已收录，请在整季入库中管理已有版本。' : '暂时无法确认库存，请稍后重试。'))
          return
        }
        const task = await submitManualMagnet(risk => createAnimeMagnetIngestTask({
          magnet: 'magnet:?xt=urn:btih:' + pack.btih, tmdb_id: pack.tmdb_id, season_number: pack.season,
          pack_ref: pack.continuous ? pack.candidate_ref : undefined,
          title: candidate.title, name_cn: candidate.title, name: null, ...risk,
        }))
        if (task && !controller.signal.aborted && searchIdRef.current === requestId) {
          setSelection(null)
          navigate('/tasks/anime/' + encodeURIComponent(task.id))
        }
        return
      }
      const result = await subscribeAnimeFollow(candidate.candidate_ref, controller.signal)
      if (controller.signal.aborted || searchIdRef.current !== requestId) return
      if (result.status === 'added' || result.status === 'exists') {
        setItems(current => current.map(item => item.candidate_ref === candidate.candidate_ref
          ? { ...item, subscribed: true, rule_id: result.rule_id ?? item.rule_id }
          : item))
      }
      setNotice(result)
      setSelection(null)
    } catch (error) {
      if (!controller.signal.aborted && searchIdRef.current === requestId && !isJavaRequestCanceledError(error)) {
        setSubmitError(selection.pack ? (error instanceof Error ? error.message : '请在任务中心核对入库结果。')
          : getJavaErrorMessage(error) ?? '创建订阅失败，请重试。')
      }
    } finally {
      if (subscriptionRef.current === controller) {
        subscriptionRef.current = null
        if (!controller.signal.aborted) setPending(false)
      }
    }
  }

  const activeWorkForSelection = selection ? works.find(w => w.key === selection.workKey) : null
  const existingWorkSub = activeWorkForSelection?.items.find(c => c.subscribed) ?? null
  const selectionDupLabel = activeWorkForSelection && selection
    ? duplicateLabelsForWork(activeWorkForSelection.items).get(selection.candidate.candidate_ref)
    : undefined

  return (
    <section aria-label="动漫追番搜索" className="mx-auto w-full max-w-7xl space-y-4">
      <form
        onSubmit={event => {
          event.preventDefault()
          if (value.trim() && !pending && !providersLoading && providers.length && !providerError) {
            onSearch(value.trim())
          }
        }}
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:p-5"
      >
        <div className="sm:w-44">
          <label htmlFor="anime-follow-provider" className="mb-2 block text-xs font-semibold text-slate-500">
            搜索站点
          </label>
          <SelectControl
            id="anime-follow-provider"
            aria-label="搜索站点"
            value={site}
            disabled={pending || providersLoading || !providers.length}
            onChange={event => setSite(event.target.value)}
            className="h-11 rounded-xl border-slate-200 text-sm text-slate-900"
          >
            {!providers.length && <option value="mikan">{providersLoading ? '加载站点…' : 'mikan'}</option>}
            {providers.map(provider => (
              <option key={provider} value={provider}>{provider}</option>
            ))}
          </SelectControl>
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor="anime-follow-term" className="mb-2 block text-xs font-semibold text-slate-500">
            番剧名称
          </label>
          <input
            id="anime-follow-term"
            type="search"
            value={value}
            disabled={pending}
            onChange={event => onChange(event.target.value)}
            placeholder="搜索想追的番剧…"
            autoComplete="off"
            className={cn('h-11 w-full rounded-xl border border-slate-200 px-4 text-sm text-slate-900', focusClass)}
          />
        </div>
        <Button
          type="submit"
          disabled={pending || providersLoading || !providers.length || !!providerError || !value.trim()}
          className="h-11 rounded-xl bg-slate-950 px-6 text-white hover:bg-slate-800"
        >
          {status === 'loading' ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Search aria-hidden="true" className="h-4 w-4" />}
          {status === 'loading' ? '重新搜索' : '搜索'}
        </Button>
      </form>

      {providerError && (
        <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
          {providerError}
          <button type="button" onClick={() => setProviderAttempt(current => current + 1)} className={cn('rounded underline', focusClass)}>
            重新加载站点
          </button>
        </div>
      )}

      {notice && (
        <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">
          {notice.message}
          {notice.rule_id && (
            <Link className="ml-2 font-medium underline" to={`/anime-follow?rule=${notice.rule_id}`}>
              查看订阅或换源
            </Link>
          )}
        </p>
      )}

      <div aria-live="polite" aria-busy={status === 'loading'}>
        {status === 'idle' && (
          <p className="py-12 text-center text-sm text-slate-500">
            输入番剧名称，选择发布组和版本创建追番订阅。
          </p>
        )}
        {status === 'loading' && (
          <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500">
            <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />
            正在搜索 {site}…
          </p>
        )}
        {status === 'error' && (
          <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
            {searchError}
            <button type="button" onClick={() => onSearch(searchRequest?.term ?? value)} className={cn('ml-3 rounded underline', focusClass)}>
              重试搜索
            </button>
          </div>
        )}

        {status === 'success' && (
          <>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {seasons.length > 1 && (
                  <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="季度筛选">
                    <button
                      type="button"
                      aria-pressed={seasonFilter === ''}
                      onClick={() => setSeasonFilter('')}
                      className={cn(
                        'rounded-xl border px-3 py-1.5 text-xs font-medium transition',
                        focusClass,
                        seasonFilter === ''
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                      )}
                    >
                      全部
                    </button>
                    {seasons.map(season => {
                      const val = String(season)
                      return (
                        <button
                          key={val}
                          type="button"
                          aria-pressed={seasonFilter === val}
                          onClick={() => setSeasonFilter(val)}
                          className={cn(
                            'rounded-xl border px-3 py-1.5 text-xs font-medium transition',
                            focusClass,
                            seasonFilter === val
                              ? 'border-slate-900 bg-slate-900 text-white'
                              : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                          )}
                        >
                          {seasonLabel(season)}
                        </button>
                      )
                    })}
                  </div>
                )}
                <p className="text-xs text-slate-500">
                  {works.length} 部番剧 · {filteredBySeason.length} 个版本
                  {total > items.length ? `（站点共 ${total} 个结果）` : ''}
                </p>
              </div>

              {analysisStatus === 'loading' && (
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-500" role="status">
                  <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  正在补充发布组质量与更新分析…
                </span>
              )}
              {analysisStatus === 'error' && analysisError && (
                <span className="inline-flex items-center gap-2 text-xs text-slate-500" role="status">
                  <span>{analysisError}</span>
                  <button
                    type="button"
                    onClick={() => setAnalysisAttempt(current => current + 1)}
                    className={cn('inline-flex items-center gap-1 font-medium text-slate-700 underline', focusClass)}
                  >
                    <RefreshCw aria-hidden="true" className="h-3 w-3" />
                    重试分析
                  </button>
                </span>
              )}
            </div>

            {!works.length && (
              <div className="rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center">
                <p className="text-sm font-medium text-slate-700">
                  {items.length ? '该季度没有匹配的版本。' : '该站点没有匹配的发布。'}
                </p>
                <p className="mt-1 text-xs text-slate-500">可切换站点，或尝试只输入番名。</p>
              </div>
            )}

            <div className="space-y-4">
              {works.map(work => {
                const seasonPacks = packs.flatMap(pack => {
                  const candidate = work.items.find(c => c.candidate_ref === pack.candidate_ref)
                  return candidate && pack.season === work.seasonNumber ? [{ candidate, pack }] : []
                }).sort((a, b) => b.pack.estimated_mbps - a.pack.estimated_mbps)
                const relatedTargets = new Set(Object.values(related))
                const groups = [...new Set(work.items.map(groupName))]
                const dupLabels = duplicateLabelsForWork(work.items)
                const panel = panels[work.key] ?? null
                const expanded = work.items.length <= 3 || !!panel
                const subscribedCandidate = work.items.find(c => c.subscribed) ?? null
                const scoped = panel?.group ? work.items.filter(v => groupName(v) === panel.group) : work.items

                const resolutions = [...new Set(scoped.map(v => resolutionLabel(v.resolution) || '未标注'))].sort(
                  (a, b) => (parseInt(b, 10) || 0) - (parseInt(a, 10) || 0),
                )
                const subtitleOptions = SUBTITLE_FILTER_TOKENS.filter(({ token }) => {
                  const matchCount = scoped.filter(v => v.subtitle?.includes(token)).length
                  return matchCount > 0 && matchCount < scoped.length
                })

                const activeRes = panel?.resolution ?? ''
                const activeSub = panel?.subtitle ?? ''
                const visible = scoped.filter(v => {
                  if (activeRes && (resolutionLabel(v.resolution) || '未标注') !== activeRes) return false
                  if (activeSub && !v.subtitle?.includes(activeSub)) return false
                  return true
                })

                const showResSelect = resolutions.length > 1 || !!activeRes
                const showSubSelect = subtitleOptions.length > 0 || !!activeSub

                // Real schedule info from any analyzed candidate in this work-season
                const scheduleSource = work.items
                  .map(c => analysisByRef[c.candidate_ref])
                  .find(a => a && (a.ended !== null || a.aired_episode !== null || a.total_episodes !== null))

                const scheduleParts: string[] = []
                if (!scheduleSource && seasonPacks.length) scheduleParts.push('本季已完结 · 共 ' + seasonPacks[0].pack.sizes.length + ' 集')
                if (scheduleSource?.ended === true) scheduleParts.push('本季已完结')
                if (scheduleSource?.aired_episode != null && scheduleSource?.total_episodes != null) {
                  scheduleParts.push(`已播 ${scheduleSource.aired_episode} / ${scheduleSource.total_episodes} 集`)
                } else if (scheduleSource?.aired_episode != null) {
                  scheduleParts.push(`已播至第 ${scheduleSource.aired_episode} 集`)
                } else if (scheduleSource?.total_episodes != null) {
                  scheduleParts.push(`共 ${scheduleSource.total_episodes} 集`)
                }

                // Real per-ref analysis for this work-season
                const analyzedEntries = work.items
                  .filter(candidate => !related[candidate.candidate_ref])
                  .map(candidate => ({ candidate, analysis: analysisByRef[candidate.candidate_ref] }))
                  .filter((entry): entry is { candidate: AnimeFollowCandidate; analysis: AnimeFollowAnalysisItem } => !!entry.analysis)
                  .sort((a, b) => compareAnalyzed(a.analysis, b.analysis))

                const recommendedEntries = analyzedEntries.filter(entry => entry.analysis.recommended)
                const topRec = recommendedEntries[0] ?? null
                const topRecMatchingRefs = topRec
                  ? recommendedEntries.filter(entry =>
                      candidateLabelSignature(entry.candidate) === candidateLabelSignature(topRec.candidate)
                      || entry.candidate.candidate_ref === topRec.candidate.candidate_ref,
                    )
                  : []
                const comparableEntries = analyzedEntries.filter(
                  entry => entry.analysis.samples.length > 0
                    || entry.analysis.estimated_mbps != null
                    || entry.analysis.median_bytes != null,
                )

                const isCompareOpen = !!compareOpen[work.key]
                const isMatchOpen = !!matchOpen[work.key]

                return (
                  <article
                    key={work.key}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
                  >
                    <div className="flex items-start gap-3 sm:gap-4">
                      <Poster
                        key={work.cover ?? work.key}
                        cover={work.cover}
                        title={work.title}
                        compact={work.items.length <= 3}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="break-words text-base font-semibold text-slate-950">{work.title}</h3>
                            <span className="rounded-lg bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">
                              {work.seasonLabel}
                            </span>
                          </div>
                          {subscribedCandidate && (
                            subscribedCandidate.rule_id ? (
                              <Link
                                to={`/anime-follow?rule=${subscribedCandidate.rule_id}`}
                                className={cn('inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100', focusClass)}
                              >
                                <Check aria-hidden="true" className="h-3.5 w-3.5" />
                                已订阅
                              </Link>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700">
                                <Check aria-hidden="true" className="h-3.5 w-3.5" />
                                已订阅
                              </span>
                            )
                          )}
                        </div>

                        <p className="mt-1 text-xs text-slate-500">
                          {scheduleParts.length > 0 ? `${scheduleParts.join(' · ')} · ` : ''}
                          {groups.length} 个发布组 · {work.items.length} 个版本
                        </p>

                        {work.items.length > 3 && (
                          <div className="mt-3 space-y-2.5">
                            <div className="flex max-h-36 flex-wrap gap-1.5 overflow-y-auto pr-1">
                              {groups.map(group => {
                                const groupCount = work.items.filter(v => groupName(v) === group).length
                                const isActive = panel?.group === group
                                return (
                                  <button
                                    key={group}
                                    type="button"
                                    aria-pressed={isActive}
                                    onClick={() => toggleGroupPanel(work.key, group)}
                                    className={cn(
                                      'inline-flex max-w-full items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs leading-tight transition',
                                      focusClass,
                                      isActive
                                        ? 'border-slate-900 bg-slate-900 text-white'
                                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
                                    )}
                                  >
                                    <span className="break-words">{group}</span>
                                    <span className={cn('text-[11px] tabular-nums', isActive ? 'text-slate-300' : 'text-slate-500')}>
                                      {groupCount}
                                    </span>
                                  </button>
                                )
                              })}
                            </div>
                            <button
                              type="button"
                              onClick={() => toggleGroupPanel(work.key, null)}
                              className={cn('inline-flex items-center gap-1 text-xs font-semibold text-slate-700 hover:text-slate-950', focusClass)}
                            >
                              {panel && !panel.group ? (
                                <>收起版本 <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" /></>
                              ) : (
                                <>全部 {work.items.length} 个版本 <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" /></>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    {seasonPacks.length > 0 && (
                      <section aria-label="完整合集" className="mt-4 rounded-2xl border border-blue-200/80 bg-blue-50/50 p-4">
                        <h4 className="mb-2 flex items-center gap-1.5 text-sm font-semibold text-blue-800">
                          <Sparkles className="h-4 w-4" />完整合集
                        </h4>
                        {seasonPacks.map(({ candidate, pack }, index) => (
                          <div key={pack.btih} className="border-t border-blue-100 py-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="min-w-0 text-sm">
                                <strong>{groupName(candidate)} · {resolutionLabel(candidate.resolution)}</strong>
                                {index === 0 && <span className="ml-2 text-xs font-semibold text-blue-700">整季推荐</span>}
                                <p className="mt-1 text-xs text-slate-600">
                                  {candidate.subtitle} · 全 {pack.sizes.length} 集 · 每集约 {formatMiB(pack.median_bytes)} · 约 {pack.estimated_mbps.toFixed(2)} Mbps
                                </p>
                                {pack.continuous && <p className="mt-1 text-xs text-slate-600">{packNumbering(pack)}</p>}
                              </div>
                              <Button size="sm" disabled={pending} onClick={() => {
                                setSubmitError(null)
                                setSelection({ candidate, workKey: work.key, pack })
                              }}>整季入库</Button>
                            </div>
                            <details className="mt-1.5 text-xs text-slate-600">
                              <summary className="cursor-pointer">查看每集大小</summary>
                              <div className="mt-2 grid grid-cols-2 gap-1 tabular-nums sm:grid-cols-4">
                                {pack.sizes.map((bytes, i) => <span key={i}>{pack.continuous && `原 ${pack.first_episode + i} → `}第 {i + 1} 集 · {formatMiB(bytes)}</span>)}
                              </div>
                            </details>
                          </div>
                        ))}
                        <p className="text-xs text-slate-500">按正片文件大小中位数和每集 24 分钟估算。合集不计更新延迟。</p>
                      </section>
                    )}

                    {!subscribedCandidate && topRec && (
                      <section
                        aria-label="推荐追更版本"
                        className="mt-4 rounded-2xl border border-blue-200/80 bg-gradient-to-br from-blue-50/70 to-slate-50/40 p-4 text-slate-900"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-md bg-blue-100 px-2 py-0.5 text-xs font-semibold text-blue-800">
                            <Sparkles aria-hidden="true" className="h-3.5 w-3.5" />
                            {topRec.analysis.ended ? '单集版推荐' : '追更推荐'}
                          </span>
                          <b className="text-sm font-semibold text-slate-950">
                            {groupName(topRec.candidate)} · {topRec.candidate.subtitle?.trim() || '字幕未标注'}
                          </b>
                          {resolutionLabel(topRec.candidate.resolution) && (
                            <span className="text-xs text-slate-500">{resolutionLabel(topRec.candidate.resolution)}</span>
                          )}
                          {topRec.candidate.source?.trim() && (
                            <span className="text-xs text-slate-500">{topRec.candidate.source.trim()}</span>
                          )}
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-3 tabular-nums sm:grid-cols-4">
                          <div>
                            <div className="text-sm font-semibold text-slate-950">
                              {topRec.analysis.estimated_mbps != null
                                ? `约 ${topRec.analysis.estimated_mbps.toFixed(2)} Mbps`
                                : '—'}
                            </div>
                            <div className="text-xs text-slate-500">估算总码率</div>
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-950">
                              {formatMiB(topRec.analysis.median_bytes) ?? '—'}
                            </div>
                            <div className="text-xs text-slate-500">单集大小中位数</div>
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-950">
                              {formatEpisodeCoverage(topRec.analysis) ?? '—'}
                            </div>
                            <div className="text-xs text-slate-500">已见单集进度</div>
                          </div>
                          <div>
                            <div className="text-sm font-semibold text-slate-950">
                              {formatDelayDays(topRec.analysis.median_delay_days) ?? '—'}
                            </div>
                            <div className="text-xs text-slate-500">近期发布中位数</div>
                          </div>
                        </div>

                        {topRec.analysis.reason?.trim() && (
                          <p className="mt-2.5 text-xs text-slate-600">{topRec.analysis.reason.trim()}</p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                          <div>
                            {comparableEntries.length > 0 && (
                              <button
                                type="button"
                                aria-expanded={isCompareOpen}
                                onClick={() => setCompareOpen(current => ({ ...current, [work.key]: !current[work.key] }))}
                                className={cn('inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline', focusClass)}
                              >
                                比较 {comparableEntries.length} 个已分析候选
                                {isCompareOpen ? <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" /> : <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />}
                              </button>
                            )}
                          </div>

                          {topRecMatchingRefs.length > 1 ? (
                            <Button
                              type="button"
                              size="sm"
                              aria-expanded={isMatchOpen}
                              disabled={pending}
                              onClick={() => setMatchOpen(current => ({ ...current, [work.key]: !current[work.key] }))}
                              className="h-8 rounded-lg bg-slate-950 px-3 text-xs text-white hover:bg-slate-800"
                            >
                              查看匹配发布 ({topRecMatchingRefs.length})
                            </Button>
                          ) : (
                            <Button
                              type="button"
                              size="sm"
                              disabled={pending || !topRec.candidate.candidate_ref}
                              onClick={() => {
                                setSubmitError(null)
                                setSelection({ candidate: topRec.candidate, workKey: work.key })
                              }}
                              className="h-8 rounded-lg bg-slate-950 px-3 text-xs text-white hover:bg-slate-800"
                            >
                              {topRec.analysis.ended ? '订阅单集版' : '订阅推荐版本'}
                            </Button>
                          )}
                        </div>

                        {isMatchOpen && topRecMatchingRefs.length > 1 && (
                          <div className="mt-3 rounded-xl border border-blue-200/70 bg-white/90 p-3">
                            <p className="mb-2 text-xs text-slate-600">
                              多条发布的可见标签相同，对应不同候选引用。请选择一条具体发布确认订阅：
                            </p>
                            <div className="flex flex-wrap gap-2">
                              {topRecMatchingRefs.map(({ candidate }) => {
                                const dLabel = dupLabels.get(candidate.candidate_ref) || candidate.candidate_ref.slice(0, 8)
                                return (
                                  <Button
                                    key={candidate.candidate_ref}
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    disabled={pending}
                                    onClick={() => {
                                      setSubmitError(null)
                                      setSelection({ candidate, workKey: work.key })
                                    }}
                                    className="h-8 rounded-lg text-xs"
                                  >
                                    {dLabel} · 确认订阅
                                  </Button>
                                )
                              })}
                            </div>
                          </div>
                        )}

                        {isCompareOpen && comparableEntries.length > 0 && (
                          <div className="mt-3 space-y-2 border-t border-blue-200/70 pt-3">
                            <p className="text-xs text-slate-500">
                              按近期单集统计，码率按每集 24 分钟估算。发布日期来自公开记录。
                            </p>
                            {comparableEntries.map(({ candidate, analysis }, idx) => {
                              const dupTag = dupLabels.get(candidate.candidate_ref)
                              return (
                                <details
                                  key={candidate.candidate_ref}
                                  open={idx === 0}
                                  className="rounded-xl border border-slate-200/80 bg-white px-3 py-2"
                                >
                                  <summary className="grid cursor-pointer grid-cols-[1fr_auto_auto] items-center gap-2 text-xs tabular-nums">
                                    <span className="min-w-0 truncate font-semibold text-slate-900">
                                      {groupName(candidate)} · {candidate.subtitle?.trim() || '字幕未标注'}
                                      {dupTag ? ` (${dupTag})` : ''}
                                      {analysis.recommended && (
                                        <span className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold text-blue-800">推荐</span>
                                      )}
                                    </span>
                                    <span className="text-slate-600">
                                      {analysis.estimated_mbps != null
                                        ? `${analysis.estimated_mbps.toFixed(2)} Mbps`
                                        : formatMiB(analysis.median_bytes) ?? '—'}
                                    </span>
                                    <span className="min-w-[3.5rem] text-right text-slate-500">
                                      {formatDelayShort(analysis.median_delay_days) ?? '—'}
                                    </span>
                                  </summary>

                                  {analysis.samples.length > 0 ? (
                                    <div className="mt-2 overflow-x-auto border-t border-slate-100 pt-2">
                                      <div className="grid min-w-[300px] grid-cols-[0.7fr_1fr_1fr_0.9fr_1.2fr] gap-1 text-[11px] text-slate-600 tabular-nums">
                                        <span className="font-semibold text-slate-500">集数</span>
                                        <span className="font-semibold text-slate-500">播出</span>
                                        <span className="font-semibold text-slate-500">发布</span>
                                        <span className="font-semibold text-slate-500">相隔</span>
                                        <span className="text-right font-semibold text-slate-500">大小</span>
                                        {analysis.samples.map(sample => (
                                          <div key={`${candidate.candidate_ref}-${sample.episode}`} className="contents">
                                            <span>E{String(sample.episode).padStart(2, '0')}</span>
                                            <span>{formatShortDate(sample.air_date)}</span>
                                            <span>{formatShortDate(sample.published_date)}</span>
                                            <span>{sample.delay_days != null ? `${sample.delay_days} 天` : '—'}</span>
                                            <span className="text-right">{formatMiB(sample.bytes) ?? '—'}</span>
                                          </div>
                                        ))}
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="mt-2 border-t border-slate-100 pt-2 text-xs text-slate-500">
                                      {analysis.reason?.trim() || '暂无逐集样本明细。'}
                                    </p>
                                  )}
                                </details>
                              )
                            })}
                          </div>
                        )}
                      </section>
                    )}

                    {expanded && (
                      <section className="mt-3 border-t border-slate-100 pt-3">
                        {panel && (
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <strong className="font-semibold text-slate-900">
                              {panel.group || '全部版本'} · {visible.length}
                            </strong>
                            {work.items.length > 3 && (
                              <button
                                type="button"
                                onClick={() => updatePanel(work.key, null)}
                                className={cn('inline-flex items-center gap-0.5 text-slate-500 hover:text-slate-900', focusClass)}
                              >
                                收起 <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        )}

                        {panel && (showResSelect || showSubSelect) && (
                          <div className="mb-2.5 flex flex-wrap items-center gap-2">
                            {showResSelect && (
                              <SelectControl
                                aria-label="分辨率筛选"
                                value={activeRes}
                                onChange={event => updatePanel(work.key, { ...panel, resolution: event.target.value })}
                                wrapperClassName="w-auto min-w-[118px]"
                                className="h-8 rounded-lg px-2.5 pr-7 text-xs"
                              >
                                <option value="">全部分辨率</option>
                                {resolutions.map(res => (
                                  <option key={res} value={res}>{res}</option>
                                ))}
                              </SelectControl>
                            )}
                            {showSubSelect && (
                              <SelectControl
                                aria-label="字幕筛选"
                                value={activeSub}
                                onChange={event => updatePanel(work.key, { ...panel, subtitle: event.target.value })}
                                wrapperClassName="w-auto min-w-[112px]"
                                className="h-8 rounded-lg px-2.5 pr-7 text-xs"
                              >
                                <option value="">全部字幕</option>
                                {subtitleOptions.map(({ token, label }) => (
                                  <option key={token} value={token}>{label}</option>
                                ))}
                              </SelectControl>
                            )}
                          </div>
                        )}

                        <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                          {visible.length === 0 ? (
                            <p className="py-4 text-center text-xs text-slate-500">
                              没有符合条件的版本。
                              {panel && (
                                <button
                                  type="button"
                                  onClick={() => updatePanel(work.key, { ...panel, resolution: '', subtitle: '' })}
                                  className={cn('ml-2 font-medium text-slate-700 underline', focusClass)}
                                >
                                  清除筛选
                                </button>
                              )}
                            </p>
                          ) : (
                            visible.map(candidate => {
                              const dupTag = dupLabels.get(candidate.candidate_ref)
                              const analysis = analysisByRef[candidate.candidate_ref]
                              const analysisLine = [
                                related[candidate.candidate_ref] ? candidate.original_title + ' · 已计入同组版本' :
                                  relatedTargets.has(candidate.candidate_ref) ? '包含同组不同编码' : '',
                                analysis ? formatRowAnalysisLine(analysis) : '',
                              ].filter(Boolean).join(' · ')
                              const isSelfSubscribed = candidate.subscribed
                              const hasOtherSub = !!subscribedCandidate && !isSelfSubscribed

                              if (isSelfSubscribed && candidate.rule_id) {
                                return (
                                  <Link
                                    key={candidate.candidate_ref}
                                    to={`/anime-follow?rule=${candidate.rule_id}`}
                                    className={cn(
                                      'grid grid-cols-[minmax(0,1.5fr)_0.6fr_1fr_0.8fr_auto] items-center gap-2 rounded-lg bg-emerald-50/70 px-2.5 py-2.5 text-left text-xs text-emerald-800 transition hover:bg-emerald-50 max-sm:grid-cols-[auto_auto_1fr_auto]',
                                      focusClass,
                                    )}
                                  >
                                    <span className="min-w-0 break-words font-semibold text-emerald-900 max-sm:col-span-3">
                                      {groupName(candidate)}
                                      {dupTag && <em className="ml-1.5 rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] not-italic">{dupTag}</em>}
                                    </span>
                                    <span>{resolutionLabel(candidate.resolution) || '—'}</span>
                                    <span className="truncate">{candidate.subtitle?.trim() || '未知'}</span>
                                    <span className="truncate max-sm:hidden">{candidate.source?.trim() || '—'}</span>
                                    <strong className="whitespace-nowrap text-right font-semibold text-emerald-700">查看订阅 ›</strong>
                                    {analysisLine && (
                                      <small className="col-span-full text-[11px] text-emerald-700/80">{analysisLine}</small>
                                    )}
                                  </Link>
                                )
                              }

                              return (
                                <button
                                  key={candidate.candidate_ref}
                                  type="button"
                                  disabled={pending || !candidate.candidate_ref}
                                  aria-pressed={selection?.candidate.candidate_ref === candidate.candidate_ref}
                                  onClick={() => {
                                    setSubmitError(null)
                                    setSelection({ candidate, workKey: work.key })
                                  }}
                                  className={cn(
                                    'grid w-full grid-cols-[minmax(0,1.5fr)_0.6fr_1fr_0.8fr_auto] items-center gap-2 rounded-lg px-2.5 py-2.5 text-left text-xs text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 max-sm:grid-cols-[auto_auto_1fr_auto]',
                                    focusClass,
                                    isSelfSubscribed && 'bg-emerald-50/70 text-emerald-800',
                                  )}
                                >
                                  <span className="min-w-0 break-words font-semibold text-slate-900 max-sm:col-span-3">
                                    {groupName(candidate)}
                                    {dupTag && (
                                      <em className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium not-italic text-slate-600">
                                        {dupTag}
                                      </em>
                                    )}
                                    {analysis?.recommended && (
                                      <em className="ml-1.5 rounded bg-blue-100 px-1.5 py-0.5 text-[10px] font-semibold not-italic text-blue-800">
                                        推荐
                                      </em>
                                    )}
                                  </span>
                                  <span>{resolutionLabel(candidate.resolution) || '—'}</span>
                                  <span className="truncate">{candidate.subtitle?.trim() || '未知'}</span>
                                  <span className="truncate max-sm:hidden">{candidate.source?.trim() || '—'}</span>
                                  <strong className={cn('whitespace-nowrap text-right font-semibold', isSelfSubscribed ? 'text-emerald-700' : 'text-slate-800')}>
                                    {isSelfSubscribed ? '已订阅' : hasOtherSub ? '已有订阅 ›' : '订阅 ›'}
                                  </strong>
                                  {analysisLine && (
                                    <small className="col-span-full text-[11px] text-slate-500 tabular-nums">{analysisLine}</small>
                                  )}
                                </button>
                              )
                            })
                          )}
                        </div>
                      </section>
                    )}
                  </article>
                )
              })}
            </div>
          </>
        )}
      </div>

      {selection && (
        <dialog
          ref={dialogRef}
          aria-labelledby="anime-follow-confirm-title"
          aria-describedby="anime-follow-confirm-warning"
          onCancel={event => {
            event.preventDefault()
            if (!subscriptionRef.current) setSelection(null)
          }}
          className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40 sm:p-6"
        >
          {selection.pack ? (
            <>
              <h2 id="anime-follow-confirm-title" className="text-lg font-semibold">确认整季入库？</h2>
              <p className="mt-4">{selection.candidate.title} · {seasonLabel(selection.pack.season)} · 全 {selection.pack.sizes.length} 集</p>
              <p className="mt-1 text-sm text-slate-600">{groupName(selection.candidate)} · {candidateDetailsText(selection.candidate)}</p>
              {selection.pack.continuous && <p className="mt-2 text-sm text-slate-700">{packNumbering(selection.pack)}</p>}
              <p id="anime-follow-confirm-warning" className="mt-4 text-sm text-slate-600">仅创建本次整季下载任务，不会创建追更订阅或替换已有版本。</p>
              {submitError && <p role="alert" className="mt-3 text-sm text-rose-700">{submitError}</p>}
              <div className="mt-5 flex justify-end gap-2">
                <Button ref={cancelRef} variant="outline" disabled={pending} onClick={() => setSelection(null)}>取消</Button>
                <Button disabled={pending} onClick={() => void confirmSubscription()}>{pending ? '正在核对…' : '确认入库'}</Button>
              </div>
            </>
          ) : existingWorkSub ? (
            <>
              <h2 id="anime-follow-confirm-title" className="text-lg font-semibold">该季已有订阅</h2>
              <p className="mt-3 break-words font-medium">
                {selection.candidate.title} · {seasonLabel(selection.candidate.season)}
              </p>
              <p className="mt-1.5 break-words text-sm text-slate-500">
                当前订阅：{groupName(existingWorkSub)} · {candidateDetailsText(existingWorkSub)}
              </p>
              <p id="anime-follow-confirm-warning" className="mt-4 rounded-xl bg-slate-50 p-4 text-sm leading-6 text-slate-600">
                保留现有订阅。如需换源，请在追更订阅详情中操作。
              </p>
              <div className="mt-6 flex justify-end gap-3">
                <Button ref={cancelRef} type="button" variant="outline" onClick={() => setSelection(null)} className="rounded-xl">
                  关闭
                </Button>
                {existingWorkSub.rule_id && (
                  <Button asChild className="rounded-xl bg-slate-950 text-white hover:bg-slate-800">
                    <Link to={`/anime-follow?rule=${existingWorkSub.rule_id}`}>查看现有订阅</Link>
                  </Button>
                )}
              </div>
            </>
          ) : (
            <>
              <h2 id="anime-follow-confirm-title" className="text-lg font-semibold">确认创建追番订阅？</h2>
              <p className="mt-4 break-words font-medium">
                {selection.candidate.title} · {seasonLabel(selection.candidate.season)}
              </p>
              <p className="mt-1.5 break-words text-sm text-slate-500">
                {site} · {groupName(selection.candidate)}
                {selectionDupLabel ? ` · ${selectionDupLabel}` : ''}
                <br />
                {candidateDetailsText(selection.candidate)}
              </p>
              <p id="anime-follow-confirm-warning" className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                创建订阅后会尝试下载当前 RSS 中已有的发布，并跟随后续更新。订阅创建成功不代表下载或入库已经完成。
              </p>
              {submitError && <p role="alert" className="mt-3 text-sm text-rose-700">{submitError}</p>}
              <div className="mt-6 flex justify-end gap-3">
                <Button ref={cancelRef} type="button" variant="outline" disabled={pending} onClick={() => setSelection(null)} className="rounded-xl">
                  取消
                </Button>
                <Button
                  type="button"
                  disabled={pending}
                  aria-busy={pending}
                  onClick={() => void confirmSubscription()}
                  className="rounded-xl bg-slate-950 text-white hover:bg-slate-800"
                >
                  {pending ? '正在创建…' : '确认订阅'}
                </Button>
              </div>
            </>
          )}
        </dialog>
      )}
    </section>
  )
}
