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

export type Pick = Record<number, string>
export type Mode = '仅补充缺失' | '替换同语言' | '手动选择'
type Row = Preview['files'][number]

export function originalCount(rows: Row[]) {
  return new Set(rows.map((row) => row.originalIndex ?? row.index)).size
}

export function chooseRow(current: Pick, plan: Preview, row: Row, original?: string) {
  const next = { ...current }
  delete next[row.index]
  if (original === undefined) return next
  for (const file of plan.files) {
    if (keyOf(file) === keyOf(row)) delete next[file.index]
  }
  next[row.index] = original
  return next
}

export function recommended(plan: Preview, mode: Mode): Pick {
  if (mode === '手动选择') return {}
  const eligible = plan.files.filter(
    (row) =>
      !row.reason ||
      (mode === '替换同语言' &&
        row.autoReplace &&
        row.replaceIds.length === 1 &&
        plan.files.filter((other) => keyOf(other) === keyOf(row)).length === 1),
  )
  const indexes = suggestedSubhd({
    ...plan,
    files: eligible.map((row) => ({ ...row, reason: '' })),
  })
  return Object.fromEntries(
    eligible
      .filter((row) => indexes.includes(row.index))
      .map((row) => [row.index, row.reason ? row.replaceIds[0] : '']),
  )
}
