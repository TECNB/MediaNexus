import type { Preview } from '@/types/local-subtitles'

export const keyOf = (file: Preview['files'][number]) =>
  file.video + ':' + file.target.replace(/\.[^.]+$/, '')

export function suggestedSubhd(plan: Preview) {
  const selected = new Map<string, number>()
  for (const language of ['zh-CN', 'zh', 'zh-TW']) {
    for (const file of plan.files) {
      if (file.reason || !file.video || selected.has(file.video)) continue
      if (file.target.split('.').slice(-2)[0] === language) selected.set(file.video, file.index)
    }
  }
  return [...selected.values()]
}

export function validSelection(plan: Preview, picked: number[], replacing: boolean) {
  if (!picked.length || (replacing && picked.length !== 1)) return false
  const used = new Set<string>()
  return picked.every((index) => {
    const row = plan.files.find((file) => file.index === index)
    if (!row || row.reason || !row.target || !row.video || used.has(keyOf(row))) return false
    used.add(keyOf(row))
    return true
  })
}
