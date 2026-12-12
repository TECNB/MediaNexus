import type { Sidecar, Video } from '@/types/local-subtitles'

export const categories = { all: '全部', movies: '电影', tv: '电视剧', anime: '动漫' }
export const languages: Record<string, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁体中文',
  zh: '中文',
  en: '英文',
  ja: '日文',
  ko: '韩文',
  und: '未知语言',
}
export const episodeCode = (v: Video) =>
  'S' + String(v.season).padStart(2, '0') + 'E' + String(v.episode).padStart(2, '0')
export const label = (f: Sidecar) => languages[f.language] ?? f.language
export const size = (f: Sidecar) =>
  (f.size / 1024).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) + ' KB'
export const card = 'min-w-0 rounded-2xl bg-white shadow-shell ring-1 ring-slate-200'
