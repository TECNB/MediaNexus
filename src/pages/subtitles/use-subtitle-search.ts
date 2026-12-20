import axios from 'axios'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as api from '@/lib/api/local-subtitles'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { Preview, Video, Work } from '@/types/local-subtitles'

export function useSubtitleSearch(work: Work, video: Video) {
  const request = useRef<AbortController>()
  const searchTitle = useRef('')
  const [error, setError] = useState('')
  const [retryable, setRetryable] = useState(false)
  const [plan, setPlan] = useState<Preview>()
  // 仅保留本弹窗最近两份预览，重新搜索或关闭时主动释放暂存。
  const previews = useRef(new Map<string, { plan: Preview; expires: number }>())
  const release = useCallback((id?: string) => {
    for (const [key, entry] of previews.current) {
      if (id && key !== id) continue
      previews.current.delete(key)
      void api.discard(entry.plan.id).catch(() => undefined)
    }
  }, [])

  const [provider, setProvider] = useState<api.Provider>('assrt')
  const [sources, setSources] = useState<api.SubtitleSource[]>([])
  const [source, setSource] = useState<api.SubtitleSource>()
  const [fallbackReason, setFallbackReason] = useState('')
  const [progress, setProgress] = useState('')
  const [skippedFormats, setSkippedFormats] = useState<string[]>([])
  const fetchSource = useCallback(
    async (selected?: api.Provider, chosen?: api.SubtitleSource, confirmDownload = false, keyword?: string) => {
      if (keyword !== undefined) searchTitle.current = keyword.trim()
      request.current?.abort()
      const controller = new AbortController()
      request.current = controller
      const { signal } = controller
      setPlan(undefined)
      if (chosen) {
        const cached = previews.current.get(chosen.id)
        if (cached && cached.expires > Date.now()) {
          setSource(chosen)
          setPlan(cached.plan)
          setError('')
          setProgress('')
          setSkippedFormats([])
          return
        }
        release(chosen.id)
      } else release()
      setSource(undefined)
      setError('')
      setRetryable(false)
      if (!chosen) setFallbackReason('')
      const providers: api.Provider[] = selected ? [selected] : ['assrt', 'subhd']
      try {
        for (const site of providers) {
          const label = site === 'assrt' ? '伪射手' : 'SubHD'
          const canFallback = !selected && site === 'assrt'
          setProvider(site)
          setSource(chosen)
          setSkippedFormats([])
          try {
            let candidates: api.SubtitleSource[]
            if (chosen) candidates = [chosen]
            else {
              setSources([])
              setProgress(`正在搜索${label}字幕…`)
              const matches = await api.searchSources(work, video.id, site, signal, searchTitle.current)
              if (signal.aborted) return
              setSources(matches)
              candidates = matches.slice(0, 2)
              if (!candidates.length) {
                if (canFallback) {
                  setFallbackReason('伪射手暂无匹配的中文字幕')
                  continue
                }
                setError(`${label} 暂无匹配的中文字幕。可试用其他片名、切换来源或本地上传。`)
                return
              }
            }
            for (const [index, next] of candidates.entries()) {
              setSource(next)
              // 切站、回退、重搜和选择候选均不消耗 SubHD 下载额度。
              if (site === 'subhd' && (!chosen || !confirmDownload)) return
              setProgress(
                `正在下载并解析${label}字幕 · 第 ${index + 1}/${candidates.length} 个候选…`,
              )
              try {
                const preview = await api.previewSource(
                  work,
                  video.id,
                  site,
                  next.id,
                  !chosen,
                  signal,
                )
                if (signal.aborted) {
                  void api.discard(preview.id).catch(() => undefined)
                  return
                }
                if (canFallback && !preview.files.some((row) => row.video)) {
                  void api.discard(preview.id).catch(() => undefined)
                  setFallbackReason('伪射手首选包未匹配到目标视频')
                  break
                }

                if (previews.current.size >= 2) release(previews.current.keys().next().value)
                previews.current.set(next.id, { plan: preview, expires: Date.now() + 5 * 60_000 })
                setPlan(preview)
                return
              } catch (err) {
                if (signal.aborted) return
                if (
                  !axios.isAxiosError(err) ||
                  err.response?.status !== 415 ||
                  index + 1 === candidates.length
                )
                  throw err
                const reason = getJavaErrorMessage(err) || '格式不支持'
                setSkippedFormats((previous) => [...previous, reason])
              }
            }
          } catch (err) {
            if (signal.aborted) return
            if (
              !canFallback ||
              !axios.isAxiosError(err) ||
              ![415, 429, 502].includes(err.response?.status ?? 0)
            )
              throw err
            setFallbackReason(getJavaErrorMessage(err) || '伪射手暂不可用')
          }
        }
      } catch (err) {
        if (signal.aborted) return
        const status = axios.isAxiosError(err) ? err.response?.status : undefined
        const timeout = axios.isAxiosError(err) && err.code === 'ECONNABORTED'
        setError(
          timeout
            ? '请求超时，请重试或切换来源。'
            : getJavaErrorMessage(err) || '无法取得字幕，请稍后重试',
        )
        setRetryable(status !== 409 && status !== 415 && status !== 403 && status !== 401)
      } finally {
        if (!signal.aborted) setProgress('')
      }
    },
    [work, video.id, release],
  )

  useEffect(() => {
    const timer = window.setTimeout(() => void fetchSource(), 0)
    return () => {
      window.clearTimeout(timer)
      request.current?.abort()
      release()
    }
  }, [fetchSource, release])

  return {
    provider,
    sources,
    source,
    fallbackReason,
    progress,
    skippedFormats,
    fetchSource,
    error,
    plan,
    retryable,
  }
}
