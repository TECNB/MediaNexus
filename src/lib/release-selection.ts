import type { ProwlarrRelease } from '@/types/resources'

export function isReleaseSelectionDisabled(release: ProwlarrRelease | null | undefined, manual = false) {
  return !release || (!manual && release.evidence?.status === 'NEEDS_PROCESSING') || release.evidence?.status === 'UNSUITABLE'
}

export function requiresUnverifiedRisk(release: ProwlarrRelease) {
  return !release.evidence || release.evidence.status === 'UNVERIFIED'
}

export const unverifiedReleaseWarning = '未取得可信文件表，无法确认目标内容、容量与可整理性。仍要承担未核验风险并提交？'

// Only a definitive pre-acceptance rejection permits a second submission.
export async function submitManualMagnet<T>(submit: (risk: { accept_unverified_risk?: boolean }) => Promise<T>) {
  try {
    return await submit({})
  } catch (error) {
    if (!(error instanceof Error) || !error.message.includes('须显式 accept_unverified_risk=true')) throw error
    if (!window.confirm(unverifiedReleaseWarning)) return null
    return submit({ accept_unverified_risk: true })
  }
}
