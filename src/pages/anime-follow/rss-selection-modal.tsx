import { useEffect, useRef, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { confirmAnimeFollowRss, getAnimeFollowProviders, previewAnimeFollowRss, searchAnimeFollow } from '@/lib/api/anime-follow'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { AnimeFollowCandidate, AnimeFollowRssChange, AnimeFollowRssParser, AnimeFollowSubscription } from '@/types/anime-follow'
import { FollowModal } from './follow-components'

const control = 'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 disabled:opacity-50'
type PendingOperation = Pick<AnimeFollowRssChange, 'operation_id' | 'rule_id'> & { fill?: boolean }
const storageKey = (ruleId: number) => `anime-follow:rss-change:${ruleId}`

// Only describe explicit subtitle tags. Audio tracks, file extensions and the group are not evidence.
function subtitleSpec(subtitle: string | null, title: string) {
  const raw = (subtitle ?? '').trim()
  const tags = [raw, title].join(' ').replace(/_/g, ' ')
  if (/[无無]字(?:幕|版|\]|】)|\bno[ -]?subs?\b/i.test(tags) || /^[无無]字$/.test(raw)) return '无字幕'

  const languages = []
  if (/[简簡][体體中繁日英内內外]|[繁中][简簡]|\b(?:CHS|SC|ZH[ -]?(?:CN|HANS))\b/i.test(tags) || /^[简簡]$/.test(raw)) languages.push('简中')
  if (/繁[体體中简簡日英内內外]|[简簡中]繁|\b(?:CHT|TC|ZH[ -]?(?:TW|HANT))\b/i.test(tags) || raw === '繁') languages.push('繁中')
  if (!languages.length && /中文|中字|中[日英][双雙][语語]|\bCHI\b/i.test(tags)) languages.push('中文')
  if (/[中简簡繁]日[双雙][语語]|日[语語文]字幕|日字|\b(?:jpn|japanese) subs?\b/i.test(tags) || /日[语語文]|\b(?:jpn|japanese)\b/i.test(raw)) languages.push('日文')
  if (/[中简簡繁]英[双雙][语語]|英[语語文]字幕|英字|\b(?:eng|english) subs?\b/i.test(tags) || /英[语語文]|\b(?:eng|english)\b/i.test(raw)) languages.push('英文')

  const modes = []
  if (/[内內]嵌|硬字幕|\bhard[ -]?subs?\b/i.test(tags)) modes.push('内嵌')
  if (/[内內]封|封装字幕|\bmuxed subs?\b/i.test(tags)) modes.push('内封')
  if (/外[挂掛]|\bexternal subs?\b/i.test(tags)) modes.push('外挂')
  return [languages.length ? '字幕 ' + languages.join(' / ') : '字幕语言未知', modes.join(' / ') || '字幕方式未知'].join(' · ')
}

function readOperation(ruleId: number): PendingOperation | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey(ruleId)) ?? 'null')
    return value?.rule_id === ruleId && typeof value.operation_id === 'string' && value.operation_id.trim()
      ? { operation_id: value.operation_id, rule_id: ruleId, fill: value.fill } : null
  } catch { return null }
}

function rememberOperation(ruleId: number, operation: PendingOperation | null) {
  try {
    if (operation) sessionStorage.setItem(storageKey(ruleId), JSON.stringify({ operation_id: operation.operation_id, rule_id: ruleId, fill: operation.fill }))
    else sessionStorage.removeItem(storageKey(ruleId))
  } catch { /* Storage can be unavailable; the open modal still retains the operation. */ }
}

export function RssSelectionModal({ subscription, onClose, onConfirmed }: { subscription: AnimeFollowSubscription; onClose: () => void; onConfirmed: (result: AnimeFollowRssChange) => void }) {
  const [mode, setMode] = useState<'search' | 'manual'>('search')
  const [term, setTerm] = useState(subscription.title)
  const [request, setRequest] = useState({ term: subscription.title, attempt: 0 })
  const [providers, setProviders] = useState<string[]>([])
  const [providerError, setProviderError] = useState<string | null>(null)
  const [providerAttempt, setProviderAttempt] = useState(0)
  const [site, setSite] = useState('mikan')
  const [items, setItems] = useState<AnimeFollowCandidate[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resolution, setResolution] = useState('')
  const [subtitle, setSubtitle] = useState('')
  const [selection, setSelection] = useState<AnimeFollowCandidate | null>(null)
  const [manualUrl, setManualUrl] = useState('')
  const [parser, setParser] = useState<AnimeFollowRssParser>('mikan')
  const [operation, setOperation] = useState<PendingOperation | null>(() => readOperation(subscription.rule_id))
  const [preview, setPreview] = useState<AnimeFollowRssChange | null>(null)
  const [unresolved, setUnresolved] = useState(Boolean(operation))
  const [previewing, setPreviewing] = useState(false)
  const [includeExceptions, setIncludeExceptions] = useState(true)
  const count = preview?.plan?.resources.filter(row => row.selected && (includeExceptions || !row.exception)).length ?? 0
  const [saving, setSaving] = useState(false)
  const [operationError, setOperationError] = useState<string | null>(null)
  const previewController = useRef<AbortController | null>(null)
  const searchController = useRef<AbortController | null>(null)
  const actionLock = useRef(false)
  const confirmStarted = useRef(Boolean(operation))
  const mounted = useRef(true)
  const locked = previewing || saving || unresolved

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      previewController.current?.abort()
      searchController.current?.abort()
      // Confirmation is deliberately not aborted or automatically replayed.
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    setProviderError(null)
    void getAnimeFollowProviders(controller.signal).then(result => {
      if (controller.signal.aborted) return
      const available = [...new Set(result.filter(Boolean))]
      setProviders(available)
      if (!available.length) setProviderError('暂无搜索站点，可手动输入 RSS。')
      setSite(current => available.includes(current) ? current : available[0] ?? 'mikan')
    }).catch(cause => {
      if (!controller.signal.aborted && !isJavaRequestCanceledError(cause)) setProviderError(getJavaErrorMessage(cause) ?? '搜索站点加载失败。')
    })
    return () => controller.abort()
  }, [providerAttempt])

  useEffect(() => {
    const controller = new AbortController()
    searchController.current = controller
    setItems([])
    setSelection(null)
    setResolution('')
    setSubtitle('')
    setError(null)
    if (mode !== 'search' || !providers.includes(site) || !request.term.trim()) {
      setLoading(false)
      return () => controller.abort()
    }
    setLoading(true)
    void searchAnimeFollow(request.term, site, controller.signal).then(result => {
      if (!controller.signal.aborted) setItems(result.items)
    }).catch(cause => {
      if (!controller.signal.aborted && !isJavaRequestCanceledError(cause)) setError(getJavaErrorMessage(cause) ?? '候选搜索失败。')
    }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [mode, providers, request, site])

  function invalidate(clearItems = false) {
    if (actionLock.current || confirmStarted.current) return false
    searchController.current?.abort()
    previewController.current?.abort()
    setLoading(false)
    setSelection(null)
    setPreview(null)
    setOperation(null)
    setOperationError(null)
    rememberOperation(subscription.rule_id, null)
    if (clearItems) setItems([])
    return true
  }

  function close() {
    if (actionLock.current) {
      setOperationError(saving ? '正在保存，请等待结果后关闭。' : '正在生成预览，请等待结果后关闭。')
      return
    }
    // Closing only hides the dialog; an unresolved operation remains recoverable.
    onClose()
  }

  const rssUrl = manualUrl.trim()
  let validUrl = false
  try { validUrl = ['https:', 'http:'].includes(new URL(rssUrl).protocol) } catch { /* Input is not yet a URL. */ }
  const canPreview = mode === 'manual' ? validUrl : Boolean(selection?.candidate_ref && term.trim() === request.term.trim())
  const visible = items.filter(item => (!resolution || (item.resolution || '未知') === resolution) && (!subtitle || (item.subtitle || '未知') === subtitle))

  async function createPreview() {
    if (actionLock.current || confirmStarted.current || !canPreview || loading) return
    actionLock.current = true
    setPreviewing(true)
    setOperationError(null)
    const controller = new AbortController()
    previewController.current = controller
    try {
      const body = mode === 'manual' ? { rss_url: rssUrl, parser } : { candidate_ref: selection!.candidate_ref }
      const result = await previewAnimeFollowRss(subscription.rule_id, body, controller.signal)
      if (controller.signal.aborted || !mounted.current) return
      if (result.rule_id !== subscription.rule_id || !result.operation_id || result.status !== 'PREVIEW') throw new Error('预览响应不匹配，请重新预览。')
      setPreview(result)
      setOperation(result)
      setIncludeExceptions(true)
    } catch (cause) {
      if (!controller.signal.aborted && mounted.current) setOperationError(getJavaErrorMessage(cause) ?? 'RSS 预览失败。')
    } finally {
      actionLock.current = false
      if (mounted.current) setPreviewing(false)
    }
  }

  async function confirm(fill?: boolean) {
    if (actionLock.current || !operation) return
    actionLock.current = true
    confirmStarted.current = true
    setSaving(true)
    setUnresolved(true)
    setOperationError(null)
    const pending = { operation_id: operation.operation_id, rule_id: operation.rule_id, fill }
    setOperation(pending)
    rememberOperation(subscription.rule_id, pending)
    try {
      const result = await (fill === undefined ? confirmAnimeFollowRss(operation.operation_id)
        : confirmAnimeFollowRss(operation.operation_id, fill))
      if (result.rule_id === subscription.rule_id && result.operation_id === operation.operation_id && result.status === 'CANCELLED') {
        rememberOperation(subscription.rule_id, null)
        confirmStarted.current = false
        if (mounted.current) {
          setUnresolved(false)
          setOperation(null)
          setPreview(null)
          setOperationError(result.message || '原规则已变化，请重新预览。')
        }
        return
      }
      if (result.rule_id !== subscription.rule_id || result.operation_id !== operation.operation_id || result.status !== 'CONFIRMED') throw new Error(result.message || '保存结果暂未确认。')
      rememberOperation(subscription.rule_id, null)
      if (mounted.current) onConfirmed(result)
    } catch (cause) {
      if (mounted.current) setOperationError('正在核实换源结果，请继续确认原操作。')
    } finally {
      actionLock.current = false
      if (mounted.current) setSaving(false)
    }
  }

  let previewHost = preview?.rss_url || ''
  if (previewHost.includes('://')) {
    try { previewHost = new URL(previewHost).hostname } catch { previewHost = '来源待核实' }
  }

  return <FollowModal title={`替换 RSS · ${subscription.title}`} description={`第 ${subscription.season} 季 · ${subscription.group || '字幕组未知'}${preview ? ' → ' + (preview.group || '字幕组未知') : ' · 选择字幕组后预览实际资源'}`} onClose={close}>
    <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-1 [scrollbar-width:thin]" key={preview ? 'resources' : 'search'}>
    {!preview && !unresolved && (<fieldset disabled={locked} className="min-w-0 space-y-4">
      <legend className="sr-only">RSS 来源</legend>
      <div aria-label="RSS 选择方式" className="mb-4 flex flex-wrap gap-2">{([['search', '搜索字幕组'], ['manual', '手动粘贴 RSS 链接']] as const).map(([value, label]) => <Button key={value} type="button" disabled={locked} aria-pressed={mode === value} variant={mode === value ? 'default' : 'outline'} onClick={() => { if (value !== mode && invalidate(true)) setMode(value) }} className="h-11">{label}</Button>)}</div>
      {mode === 'manual' ? <div>
        <label htmlFor="follow-manual-rss" className="mb-2 block text-sm font-medium">RSS 链接</label><input id="follow-manual-rss" type="url" value={manualUrl} onChange={event => { if (invalidate()) setManualUrl(event.target.value) }} placeholder="https://…" className={control} />
        <label htmlFor="follow-rss-parser" className="mb-2 mt-3 block text-sm font-medium">解析方式</label><select id="follow-rss-parser" value={parser} onChange={event => { if (invalidate()) setParser(event.target.value as AnimeFollowRssParser) }} className={control}><option value="mikan">Mikan</option><option value="parser">通用</option></select>
        <p className="mt-2 text-xs text-slate-500">仅接受可从站点搜索结果核实作品和季度的 HTTP / HTTPS 地址。填写时不会自动访问链接。</p>
      </div> : <div className="space-y-4">
        <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={event => { event.preventDefault(); if (term.trim() && invalidate(true)) setRequest(current => ({ term: term.trim(), attempt: current.attempt + 1 })) }}>
          <div className="sm:w-32"><label htmlFor="follow-rss-site" className="mb-2 block text-xs font-medium">搜索站点</label><select id="follow-rss-site" value={site} disabled={locked || !providers.length} onChange={event => { if (invalidate(true)) setSite(event.target.value) }} className={control}>{!providers.length && <option value="mikan">加载站点…</option>}{providers.map(provider => <option key={provider}>{provider}</option>)}</select></div>
          <div className="flex-1"><label htmlFor="follow-rss-term" className="mb-2 block text-xs font-medium">番剧名称</label><input id="follow-rss-term" type="search" value={term} onChange={event => { if (invalidate(true)) setTerm(event.target.value) }} className={control} /></div>
          <Button type="submit" disabled={locked || !term.trim() || !providers.length} className="h-11"><Search aria-hidden="true" className="mr-2 h-4 w-4" />搜索</Button>
        </form>
        {providerError && <p role="alert" className="text-sm text-rose-700">{providerError}<Button type="button" variant="outline" onClick={() => { if (invalidate(true)) setProviderAttempt(value => value + 1) }} className="ml-3 h-11">重试站点</Button></p>}
        <div className="grid grid-cols-2 gap-3">{([['resolution', '分辨率', resolution, setResolution], ['subtitle', '字幕', subtitle, setSubtitle]] as const).map(([field, label, value, setValue]) => <div key={field}><label htmlFor={`follow-rss-${field}`} className="mb-2 block text-xs font-medium">{label}</label><select id={`follow-rss-${field}`} value={value} onChange={event => { if (invalidate()) setValue(event.target.value) }} className={control}><option value="">全部</option>{[...new Set(items.map(item => item[field] || '未知'))].sort().map(option => <option key={option}>{option}</option>)}</select></div>)}</div>
        <div aria-live="polite" aria-busy={loading} className="space-y-2">
          {loading ? <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />正在搜索候选…</p> : error ? <p role="alert" className="text-sm text-rose-700">{error}<Button type="button" variant="outline" onClick={() => { if (invalidate(true)) setRequest(current => ({ ...current, attempt: current.attempt + 1 })) }} className="ml-3 h-11">重试</Button></p> : providers.length > 0 && !visible.length ? <p className="py-8 text-center text-sm text-slate-500">没有符合条件的候选，调整名称、站点或筛选，也可手动输入 RSS。</p> : visible.map((item, index) => <button key={`${item.candidate_ref}:${index}`} type="button" disabled={locked || !item.candidate_ref} aria-pressed={selection === item} onClick={() => { if (invalidate()) setSelection(item) }} className={cn('w-full rounded-lg border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500', selection === item ? 'border-slate-900 bg-slate-100' : 'border-slate-200 hover:bg-slate-50')}>
            <span className="block break-words text-sm font-semibold">{item.title} · 第 {item.season} 季</span>
            {item.season !== subscription.season && <span className="mt-1 block text-xs font-medium text-amber-800">
              与目标第 {subscription.season} 季不符，预览时将核实季度和偏移。
            </span>}
            <span className="mt-1 block break-words text-xs text-slate-500">{[item.group || '字幕组未知', item.resolution || '画质未知', item.source].filter(Boolean).join(' · ')}{item.subscribed ? ' · 已有订阅' : ''}</span>
            <span className="mt-1 block break-words text-xs text-slate-700">{subtitleSpec(item.subtitle, item.original_title || item.title)}</span>
          </button>)}
        </div>
      </div>}
    </fieldset>)}
    {preview && <section className="space-y-3 text-sm">
      <p className="text-xs text-slate-500">{previewHost} · {preview.message}</p>
      {preview.plan && <>
        <div className="space-y-2 rounded-xl bg-slate-50 p-3">
          <strong>RSS 共 {preview.plan.count} 条 · 可补 {count} 集 · 保留已收录 {preview.plan.collected} 集</strong>
          <p className="text-xs text-slate-600">{preview.plan.notice || '优先新源，缺少的集数会尝试同组历史和其他字幕组。'}</p>
          <label className="flex items-center gap-2"><input type="checkbox" checked={includeExceptions} disabled={locked}
            onChange={event => setIncludeExceptions(event.target.checked)} />同时补异常集</label>
        </div>
        <ol className="divide-y divide-slate-100">{preview.plan.resources.map((row, index) => {
          const selected = row.selected && (includeExceptions || !row.exception)
          const reason = row.selected && !selected ? '未选择异常集' : row.reason
          return <li key={index} className="space-y-1 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <strong>{row.episode ? 'E' + String(row.episode).padStart(2, '0') : '集号未知'} · {row.group || '字幕组未知'}</strong>
              <span className={cn('rounded-md px-2 py-1 text-xs', selected ? 'bg-blue-50 text-blue-800' : reason === '已收录' ? 'bg-emerald-50 text-emerald-800' : 'bg-slate-100 text-slate-600')}>
                {selected || reason === '已收录' ? reason : '跳过 · ' + reason}</span>
            </div>
            <p className="break-words">{row.title}</p>
            <p className="text-xs text-slate-500">{[{ CURRENT: '新 RSS', HISTORY: '同组历史', OTHER: '其他字幕组兜底' }[row.source], row.resolution || '画质未知', subtitleSpec(row.subtitle, row.title), row.exception && '异常集'].filter(Boolean).join(' · ')}</p>
          </li>
        })}</ol>
      </>}
    </section>}
    </div>
    {unresolved && !saving && <p role="status" className="py-2 text-sm text-amber-800">已保留原操作，核实前不会重复提交。</p>}
    {operationError && <p role="alert" className="py-2 text-sm text-rose-700">{operationError}</p>}
    <footer className="mt-3 flex shrink-0 flex-wrap justify-end gap-2 border-t pt-3">
      {unresolved ? <Button disabled={saving} onClick={() => void confirm(operation?.fill)}>{saving ? '正在保存…' : '重新确认同一操作'}</Button>
        : preview ? <>
          <Button variant="ghost" className="mr-auto" onClick={() => { setPreview(null); setOperation(null) }}>上一步</Button>
          <Button variant="outline" onClick={() => void confirm()}>仅保存 RSS</Button>
          <Button disabled={!count} onClick={() => void confirm(includeExceptions)}>保存并补集</Button>
        </> : <>
          <Button variant="outline" disabled={previewing} onClick={close}>关闭</Button>
          <Button disabled={previewing || !canPreview || loading} onClick={() => void createPreview()}>{previewing ? '正在预览…' : '预览 RSS'}</Button>
        </>}
    </footer>
  </FollowModal>
}
