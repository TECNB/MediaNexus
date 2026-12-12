import type { Preview } from '@/types/local-subtitles'

export const keyOf = (file: Preview['files'][number]) =>
  file.video + ':' + file.target.replace(/\.[^.]+$/, '')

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
