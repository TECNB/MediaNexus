import type { SubtitleCommitFile, SubtitlePreparation, SubtitlePreparedFile } from '@/types/subtitles'

export function isRemoteSubtitleConflict(file: SubtitlePreparedFile) {
  return file.status === 'CONFLICT' && file.conflict_reason === 'REMOTE_EXISTS'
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
  return files.every((selected) => {
    const file = preparation.files.find((candidate) => candidate.id === selected.id)
    if (!file || ids.has(selected.id)) return false
    ids.add(selected.id)

    const language = selected.language ?? file.language
    const video = selected.video_name ?? file.video_name
    const replacing = selected.overwrite === true
    if (replacing) {
      if (!isRemoteSubtitleConflict(file) || !file.final_name || !file.video_name
        || language !== file.language || video !== file.video_name) return false
    } else if (file.status !== 'READY' && file.conflict_reason !== 'DUPLICATE_CANDIDATE') {
      return false
    }

    const target = `${video}\u0000${language}\u0000${file.extension}`
    if (targets.has(target)) return false
    targets.add(target)
    return true
  })
}
