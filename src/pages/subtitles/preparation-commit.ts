import type { SubtitleCommitFile, SubtitlePreparation, SubtitlePreparedFile } from '@/types/subtitles'

export function isRemoteSubtitleConflict(file: SubtitlePreparedFile) {
  return file.status === 'CONFLICT' && file.conflict_reason === 'REMOTE_EXISTS'
}

export function subtitleReplacementCandidates(file: SubtitlePreparedFile) {
  return file.replacement_candidates?.length
    ? [...new Set(file.replacement_candidates)]
    : file.final_name ? [file.final_name] : []
}

export function canCommitSubtitleFiles(
  preparation: SubtitlePreparation,
  files: SubtitleCommitFile[],
  pending = false,
  now = Date.now(),
) {
  const expiresAt = new Date(preparation.expires_at).getTime()
  if (pending || !Number.isFinite(expiresAt) || now >= expiresAt || files.length === 0) return false

  const ids = new Set<string>()
  const targets = new Set<string>()
  const newNames = new Set<string>()
  const oldNames = new Set<string>()
  return files.every((selected) => {
    const file = preparation.files.find((candidate) => candidate.id === selected.id)
    if (!file || ids.has(selected.id)) return false
    ids.add(selected.id)

    const language = selected.language ?? file.language
    const video = selected.video_name ?? file.video_name
    const replacing = selected.overwrite === true
    let replaceName: string | undefined
    if (replacing) {
      if (!isRemoteSubtitleConflict(file) || !file.final_name || !file.video_name
        || language !== file.language || video !== file.video_name) return false
      const candidates = subtitleReplacementCandidates(file)
      // Legacy same-name requests may omit replace_name; other targets require explicit consent.
      replaceName = selected.replace_name ?? (candidates.length === 1 && candidates[0] === file.final_name ? file.final_name : undefined)
      if (!replaceName || !candidates.includes(replaceName)) return false
    } else if (selected.replace_name !== undefined
      || (file.status !== 'READY' && file.conflict_reason !== 'DUPLICATE_CANDIDATE')) {
      return false
    }

    const target = `${video}\u0000${language}\u0000${file.extension}`.toLowerCase()
    if (targets.has(target)) return false
    targets.add(target)

    // Language edits are named again by the server; use the same suffixes for batch collisions.
    const suffix = language === 'chs' ? 'zh-CN' : language === 'cht' ? 'zh-TW' : 'und'
    const finalName = language === file.language && video === file.video_name
      ? file.final_name
      : video ? `${video.replace(/\.[^.]+$/, '')}.${suffix}.${file.extension}` : null
    const newName = finalName?.toLowerCase()
    const oldName = replaceName?.toLowerCase()
    if (newName && (newNames.has(newName) || oldNames.has(newName))) return false
    if (oldName && (oldNames.has(oldName) || newNames.has(oldName))) return false
    if (newName) newNames.add(newName)
    if (oldName) oldNames.add(oldName)
    return true
  })
}
