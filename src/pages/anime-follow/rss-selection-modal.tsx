import { useEffect, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { getAnimeFollowProviders, searchAnimeFollow } from '@/lib/api/anime-follow'
import { getJavaErrorMessage, isJavaRequestCanceledError } from '@/lib/java-api'
import { cn } from '@/lib/utils'
import type { AnimeFollowCandidate, AnimeFollowSubscription } from '@/types/anime-follow'
import { FollowModal } from './follow-components'

const control = 'h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500 disabled:opacity-50'
export type LocalRssSelection = { rss_url: string; label: string }

export function RssSelectionModal({ subscription, onClose, onConfirm }: { subscription: AnimeFollowSubscription; onClose: () => void; onConfirm: (selection: LocalRssSelection) => void }) {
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
  const [confirming, setConfirming] = useState(false)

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
    setItems([])
    setSelection(null)
    setResolution('')
    setSubtitle('')
    setError(null)
    setConfirming(false)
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

  const rssUrl = mode === 'manual' ? manualUrl.trim() : selection?.rss_url ?? ''
  let validUrl = false
  try { validUrl = ['https:', 'http:'].includes(new URL(rssUrl).protocol) } catch { /* Input is not yet a URL. */ }
  const chosen = { rss_url: rssUrl, label: mode === 'manual' ? '手动 RSS' : [selection?.title, selection?.group, selection?.resolution, selection?.subtitle].filter(Boolean).join(' · ') }
  const visible = items.filter(item => (!resolution || (item.resolution || '未知') === resolution) && (!subtitle || (item.subtitle || '未知') === subtitle))

  function changeMode(next: 'search' | 'manual') {
    setMode(next)
    setConfirming(false)
    setSelection(null)
  }

  return <FollowModal title={`替换 RSS · ${subscription.title}`} description="本轮仅搜索并选择候选，不会保存、修改当前订阅或触发下载。关闭页面后本地选择会丢失。" onClose={onClose}>
    <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm leading-6 text-amber-800">当前第 {subscription.season} 季 · {subscription.group || '字幕组未知'}。季绑定及历史记录保持原样；真正换源尚未开放。</p>
    <div aria-label="RSS 选择方式" className="mb-4 flex flex-wrap gap-2">{([['search', '搜索字幕组'], ['manual', '手动粘贴 RSS 链接']] as const).map(([value, label]) => <Button key={value} type="button" aria-pressed={mode === value} variant={mode === value ? 'default' : 'outline'} onClick={() => changeMode(value)} className="h-11">{label}</Button>)}</div>
    {mode === 'manual' ? <div><label htmlFor="follow-manual-rss" className="mb-2 block text-sm font-medium">RSS 链接</label><input id="follow-manual-rss" type="url" value={manualUrl} onChange={event => { setManualUrl(event.target.value); setConfirming(false) }} placeholder="https://…" className={control} /><p className="mt-2 text-xs text-slate-500">仅接受 HTTP / HTTPS 地址，不会请求或保存该链接。</p></div> : <div className="space-y-4">
      <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={event => { event.preventDefault(); if (term.trim()) setRequest(current => ({ term: term.trim(), attempt: current.attempt + 1 })) }}>
        <div className="sm:w-32"><label htmlFor="follow-rss-site" className="mb-2 block text-xs font-medium">搜索站点</label><select id="follow-rss-site" value={site} disabled={!providers.length} onChange={event => setSite(event.target.value)} className={control}>{!providers.length && <option value="mikan">加载站点…</option>}{providers.map(provider => <option key={provider}>{provider}</option>)}</select></div>
        <div className="flex-1"><label htmlFor="follow-rss-term" className="mb-2 block text-xs font-medium">番剧名称</label><input id="follow-rss-term" type="search" value={term} onChange={event => setTerm(event.target.value)} className={control} /></div>
        <Button type="submit" disabled={!term.trim() || !providers.length} className="h-11"><Search aria-hidden="true" className="mr-2 h-4 w-4" />搜索</Button>
      </form>
      {providerError && <p role="alert" className="text-sm text-rose-700">{providerError}<Button type="button" variant="outline" onClick={() => setProviderAttempt(value => value + 1)} className="ml-3 h-11">重试站点</Button></p>}
      <div className="grid grid-cols-2 gap-3">{([['resolution', '分辨率', resolution, setResolution], ['subtitle', '字幕', subtitle, setSubtitle]] as const).map(([field, label, value, setValue]) => <div key={field}><label htmlFor={`follow-rss-${field}`} className="mb-2 block text-xs font-medium">{label}</label><select id={`follow-rss-${field}`} value={value} onChange={event => { setValue(event.target.value); setSelection(null); setConfirming(false) }} className={control}><option value="">全部</option>{[...new Set(items.map(item => item[field] || '未知'))].sort().map(option => <option key={option}>{option}</option>)}</select></div>)}</div>
      <div aria-live="polite" aria-busy={loading} className="max-h-72 space-y-2 overflow-y-auto">
        {loading ? <p role="status" className="flex items-center justify-center gap-2 py-8 text-sm text-slate-500"><Loader2 aria-hidden="true" className="h-4 w-4 animate-spin" />正在搜索候选…</p> : error ? <p role="alert" className="text-sm text-rose-700">{error}<Button type="button" variant="outline" onClick={() => setRequest(current => ({ ...current, attempt: current.attempt + 1 }))} className="ml-3 h-11">重试</Button></p> : providers.length > 0 && !visible.length ? <p className="py-8 text-center text-sm text-slate-500">没有符合条件的候选，调整名称、站点或筛选，也可手动输入 RSS。</p> : visible.map((item, index) => <button key={`${item.candidate_ref}:${index}`} type="button" aria-pressed={selection === item} onClick={() => { setSelection(item); setConfirming(false) }} className={cn('w-full rounded-lg border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500', selection === item ? 'border-slate-900 bg-slate-100' : 'border-slate-200 hover:bg-slate-50')}><span className="block break-words text-sm font-semibold">{item.title} · 第 {item.season} 季</span><span className="mt-1 block break-words text-xs text-slate-500">{[item.group || '字幕组未知', item.resolution, item.subtitle, item.source].filter(Boolean).join(' · ')}{item.subscribed ? ' · 已有订阅' : ''}</span></button>)}
      </div>
    </div>}
    {confirming && <div role="status" className="mt-5 space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900"><h3 className="font-semibold">确认仅在本地选择此 RSS？</h3><p className="break-words">{chosen.label}</p><p className="break-all text-xs">{chosen.rss_url}</p><p>尚未保存。确认不会替换当前 RSS，也不会创建订阅。</p></div>}
    <div className="mt-5 flex flex-wrap justify-end gap-3"><Button type="button" variant="outline" onClick={onClose} className="h-11">取消</Button><Button type="button" disabled={!validUrl || loading} onClick={() => { if (!validUrl) return; if (confirming) onConfirm(chosen); else setConfirming(true) }} className="h-11">{confirming ? '确认本地选择（未保存）' : '预览选择'}</Button></div>
  </FollowModal>
}
