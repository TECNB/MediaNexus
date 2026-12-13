import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ImageOff, Loader2, Search } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { getAnimeFollowProviders, searchAnimeFollow, subscribeAnimeFollow } from '@/lib/api/anime-follow'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { AnimeFollowCandidate, AnimeFollowSubscriptionResult } from '@/types/anime-follow'

type AnimeFollowSearchProps = {
  value: string
  onChange: (value: string) => void
  searchRequest: { term: string; id: number } | null
  onSearch: (term: string) => void
}

type Facet = 'group' | 'resolution' | 'subtitle' | 'season'
type Filters = Record<Facet, string[]>
const facets: { key: Facet; label: string }[] = [
  { key: 'group', label: '字幕组' },
  { key: 'resolution', label: '分辨率' },
  { key: 'subtitle', label: '字幕' },
  { key: 'season', label: '季度' },
]
const emptyFilters = (): Filters => ({ group: [], resolution: [], subtitle: [], season: [] })
const focusClass = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 focus-visible:ring-offset-2'

function resolutionLabel(value: string | null) {
  const text = value?.trim().toUpperCase().replace(/\s+/g, '') ?? ''
  if (/2160|3840X2160|^4K$|^UHD$/.test(text)) return '2160p'
  if (/1080|1920X1080|^FHD$|^FULLHD$/.test(text)) return '1080p'
  if (/720|1280X720|^HD$/.test(text)) return '720p'
  if (/480|^SD$/.test(text)) return '480p'
  return value?.trim() || '未知'
}

function facetValue(item: AnimeFollowCandidate, facet: Facet): string {
  if (facet === 'resolution') return resolutionLabel(item.resolution)
  if (facet === 'season') return item.season > 0 ? `第 ${item.season} 季` : item.season === 0 ? '特别篇' : '季度未知'
  return item[facet]?.trim() || '未知'
}

function matchesFilters(item: AnimeFollowCandidate, filters: Filters) {
  return facets.every(({ key }) => filters[key].length === 0 || filters[key].includes(facetValue(item, key)))
}

function groupWorks(items: AnimeFollowCandidate[]) {
  const groups = new Map<string, { key: string; title: string; cover: string | null; season: string; items: AnimeFollowCandidate[] }>()
  for (const item of items) {
    // Candidate IDs identify variants, so group only matching work titles AND seasons.
    const title = item.title.trim() || item.original_title.trim() || item.id
    const identity = title.normalize('NFKC').toLocaleLowerCase().replace(/\s+/g, ' ').trim()
    const key = JSON.stringify([identity, item.season])
    const group = groups.get(key)
    if (group) {
      if (!group.items.some(candidate => candidate.candidate_ref === item.candidate_ref)) group.items.push(item)
      group.cover ||= item.cover
    } else {
      groups.set(key, { key, title, cover: item.cover, season: facetValue(item, 'season'), items: [item] })
    }
  }
  return [...groups.values()]
}

function variantLabel(item: AnimeFollowCandidate) {
  return [facetValue(item, 'group'), facetValue(item, 'resolution'), facetValue(item, 'subtitle'), item.source].filter(Boolean).join(' · ')
}

function Poster({ cover, title }: { cover: string | null; title: string }) {
  const [failed, setFailed] = useState(false)
  return (
    <div className="flex aspect-[2/3] w-20 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-slate-100 text-slate-400 sm:w-28">
      {cover && !failed
        ? <img src={cover} alt={`${title}海报`} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-cover" />
        : <ImageOff aria-label="暂无海报" className="h-7 w-7" />}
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
  const [filters, setFilters] = useState<Filters>(emptyFilters)
  const [selection, setSelection] = useState<AnimeFollowCandidate | null>(null)
  const [pending, setPending] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [notice, setNotice] = useState<AnimeFollowSubscriptionResult | null>(null)
  const searchIdRef = useRef(0)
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
      if (!controller.signal.aborted && !isJavaRequestCanceledError(error)) setProviderError(getJavaErrorMessage(error) ?? '搜索站点加载失败。')
    }).finally(() => {
      if (!controller.signal.aborted) setProvidersLoading(false)
    })
    return () => controller.abort()
  }, [providerAttempt])

  useEffect(() => {
    const requestId = ++searchIdRef.current
    const controller = new AbortController()
    setItems([])
    setFilters(emptyFilters())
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
    }).catch(error => {
      if (controller.signal.aborted || searchIdRef.current !== requestId || isJavaRequestCanceledError(error)) return
      setSearchError(getJavaErrorMessage(error) ?? '追番搜索失败，请重试。')
      setStatus('error')
    })
    return () => controller.abort()
  }, [searchRequest, site, providers, providersLoading, providerError])

  useEffect(() => () => subscriptionRef.current?.abort(), [])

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

  function toggleFacet(facet: Facet, value: string) {
    setFilters(current => ({ ...current, [facet]: current[facet].includes(value)
      ? current[facet].filter(selected => selected !== value)
      : [...current[facet], value] }))
  }

  async function confirmSubscription() {
    if (!selection?.candidate_ref || selection.subscribed || subscriptionRef.current) return
    const candidate = selection
    const requestId = searchIdRef.current
    const controller = new AbortController()
    subscriptionRef.current = controller
    setPending(true)
    setSubmitError(null)
    try {
      const result = await subscribeAnimeFollow(candidate.candidate_ref, controller.signal)
      if (controller.signal.aborted || searchIdRef.current !== requestId) return
      if (result.status === 'added') {
        setItems(current => current.map(item => item.candidate_ref === candidate.candidate_ref
          ? { ...item, subscribed: true, rule_id: result.rule_id } : item))
      }
      setNotice(result)
      setSelection(null)
    } catch (error) {
      if (!controller.signal.aborted && searchIdRef.current === requestId && !isJavaRequestCanceledError(error)) {
        setSubmitError(getJavaErrorMessage(error) ?? '创建订阅失败，请重试。')
      }
    } finally {
      if (subscriptionRef.current === controller) {
        subscriptionRef.current = null
        if (!controller.signal.aborted) setPending(false)
      }
    }
  }

  const visibleItems = items.filter(item => matchesFilters(item, filters))
  const works = groupWorks(visibleItems)
  const hasFilters = facets.some(({ key }) => filters[key].length > 0)

  return (
    <section aria-label="动漫追番搜索" className="mx-auto w-full max-w-7xl space-y-5">
      <form onSubmit={event => { event.preventDefault(); if (value.trim() && !pending && !providersLoading && providers.length && !providerError) onSearch(value.trim()) }} className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:p-5">
        <div className="sm:w-40">
          <label htmlFor="anime-follow-provider" className="mb-2 block text-xs font-semibold text-slate-500">搜索站点</label>
          <select id="anime-follow-provider" value={site} disabled={pending || providersLoading || !providers.length} onChange={event => setSite(event.target.value)} className={cn('h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-900 disabled:opacity-50', focusClass)}>
            {!providers.length && <option value="mikan">{providersLoading ? '加载站点…' : 'mikan'}</option>}
            {providers.map(provider => <option key={provider} value={provider}>{provider}</option>)}
          </select>
        </div>
        <div className="min-w-0 flex-1">
          <label htmlFor="anime-follow-term" className="mb-2 block text-xs font-semibold text-slate-500">番剧名称</label>
          <input id="anime-follow-term" type="search" value={value} disabled={pending} onChange={event => onChange(event.target.value)} placeholder="搜索想追的番剧…" autoComplete="off" className={cn('h-11 w-full rounded-xl border border-slate-200 px-4 text-sm text-slate-900', focusClass)} />
        </div>
        <Button type="submit" disabled={pending || providersLoading || !providers.length || !!providerError || !value.trim()} className="h-11 rounded-xl bg-slate-950 px-6 text-white hover:bg-slate-800">
          {status === 'loading' ? <Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" /> : <Search aria-hidden="true" className="h-4 w-4" />}
          {status === 'loading' ? '重新搜索' : '搜索'}
        </Button>
      </form>

      {providerError && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{providerError}<button type="button" onClick={() => setProviderAttempt(current => current + 1)} className={cn('rounded underline', focusClass)}>重新加载站点</button></div>}

      <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 sm:px-5">
        {facets.map(({ key, label }) => {
          const options = [...new Set(items.map(item => facetValue(item, key)))].sort((a, b) => a.localeCompare(b, 'zh-CN', { numeric: true }))
          return (
            <fieldset key={key} className="flex min-w-0 flex-wrap items-center gap-2 py-3">
              <legend className="sr-only">{label}筛选，可多选</legend>
              <span aria-hidden="true" className="w-16 shrink-0 text-xs font-semibold text-slate-500">{label}</span>
              <button type="button" aria-pressed={filters[key].length === 0} onClick={() => setFilters(current => ({ ...current, [key]: [] }))} className={cn('rounded-lg px-3 py-1.5 text-xs transition', focusClass, !filters[key].length ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-600 hover:bg-slate-100')}>全部</button>
              {options.map(option => <button key={option} type="button" aria-pressed={filters[key].includes(option)} onClick={() => toggleFacet(key, option)} className={cn('max-w-full break-words rounded-lg px-3 py-1.5 text-xs transition', focusClass, filters[key].includes(option) ? 'bg-slate-900 text-white' : 'bg-slate-50 text-slate-600 hover:bg-slate-100')}>{option}</button>)}
            </fieldset>
          )
        })}
      </div>

      {notice && <p role="status" className="rounded-xl bg-emerald-50 p-4 text-sm text-emerald-800">{notice.message}
        {notice.rule_id && <Link className="ml-2 underline" to={`/anime-follow?rule=${notice.rule_id}`}>查看订阅或换源</Link>}
      </p>}
      <div aria-live="polite" aria-busy={status === 'loading'}>
        {status === 'idle' && <p className="py-12 text-center text-sm text-slate-500">输入番剧名称，选择发布版本创建追番订阅。</p>}
        {status === 'loading' && <p role="status" className="flex items-center justify-center gap-2 py-12 text-sm text-slate-500"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />正在搜索 {site}…</p>}
        {status === 'error' && <div role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{searchError}<button type="button" onClick={() => onSearch(searchRequest?.term ?? value)} className={cn('ml-3 rounded underline', focusClass)}>重试搜索</button></div>}
        {status === 'success' && <>
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-500">
            <p>{works.length} 部番剧 · {visibleItems.length} 个版本{total > items.length ? `（站点共 ${total} 个结果）` : ''}</p>
            {hasFilters && <button type="button" onClick={() => setFilters(emptyFilters())} className={cn('rounded text-xs underline', focusClass)}>清除筛选</button>}
          </div>
          {!works.length && <p className="py-12 text-center text-sm text-slate-500">{items.length ? '没有符合筛选条件的版本，请调整筛选。' : '没有找到相关番剧，换个名称试试。'}</p>}
          <div className="grid gap-4 xl:grid-cols-2">
            {works.map(work => <article key={work.key} className="flex min-w-0 items-start gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <Poster key={work.cover} cover={work.cover} title={work.title} />
              <div className="min-w-0 flex-1">
                <h3 className="break-words text-base font-semibold text-slate-950">{work.title}</h3>
                <p className="mb-3 mt-1 text-xs text-slate-500">{work.season} · {work.items.length} 个版本</p>
                <div className="flex flex-wrap gap-2">
                  {work.items.map(item => item.subscribed && item.rule_id
                    ? <Link key={item.candidate_ref} to={`/anime-follow?rule=${item.rule_id}`} className={cn('inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 underline', focusClass)}>
                      <Check aria-hidden="true" className="h-3.5 w-3.5" />{variantLabel(item)} · 查看订阅
                    </Link>
                    : <button key={item.candidate_ref} type="button" disabled={item.subscribed || pending || !item.candidate_ref} aria-pressed={selection?.candidate_ref === item.candidate_ref} aria-label={`${item.title} ${facetValue(item, 'season')} ${variantLabel(item)}${item.subscribed ? '，已订阅' : '，创建订阅'}`} onClick={() => { setSubmitError(null); setSelection(item) }} className={cn('inline-flex max-w-full items-center gap-1.5 rounded-lg border px-3 py-2 text-left text-xs leading-5 transition disabled:cursor-default', focusClass, item.subscribed ? 'border-emerald-100 bg-emerald-50 text-emerald-700' : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-400 hover:bg-slate-100 disabled:opacity-50')}>
                    {item.subscribed && <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />}<span className="min-w-0 break-words">{variantLabel(item)}{item.subscribed ? ' · 已订阅' : ''}</span>
                  </button>)}
                </div>
              </div>
            </article>)}
          </div>
        </>}
      </div>

      {selection && <dialog ref={dialogRef} aria-labelledby="anime-follow-confirm-title" aria-describedby="anime-follow-confirm-warning" onCancel={event => { event.preventDefault(); if (!subscriptionRef.current) setSelection(null) }} className="m-auto max-h-[calc(100dvh-2rem)] w-[calc(100%_-_2rem)] max-w-lg overflow-y-auto rounded-2xl bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40 sm:p-6">
        <h2 id="anime-follow-confirm-title" className="text-lg font-semibold">确认创建追番订阅？</h2>
        <p className="mt-4 break-words font-medium">{selection.title} · {facetValue(selection, 'season')}</p>
        <p className="mt-2 break-words text-sm text-slate-500">{variantLabel(selection)}</p>
        <p id="anime-follow-confirm-warning" className="mt-4 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-800">创建订阅后会尝试下载当前 RSS 中已有的发布，并跟随后续更新。订阅创建成功不代表下载或入库已经完成。</p>
        {submitError && <p role="alert" className="mt-3 text-sm text-rose-700">{submitError}</p>}
        <div className="mt-6 flex justify-end gap-3">
          <Button ref={cancelRef} type="button" variant="outline" disabled={pending} onClick={() => setSelection(null)} className="rounded-xl">取消</Button>
          <Button type="button" disabled={pending} aria-busy={pending} onClick={() => void confirmSubscription()} className="rounded-xl bg-slate-950 text-white hover:bg-slate-800">{pending ? '正在创建…' : '确认订阅'}</Button>
        </div>
      </dialog>}
    </section>
  )
}
