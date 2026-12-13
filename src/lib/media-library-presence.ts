import { checkMediaLibraryPresence } from '@/lib/api/resources'
import type { MediaLibraryPresenceParams } from '@/types/resources'

export async function checkMediaLibraryIngestAllowed(
  params: MediaLibraryPresenceParams,
  fallbackTitle: string,
) {
  try {
    const presence = await checkMediaLibraryPresence(params)
    if (presence.replacement_conflict) {
      window.alert(presence.replacement_conflict)
      return false
    }
    if (!presence.check_available || !presence.exists) {
      return true
    }

    const title = presence.matched_title?.trim() || fallbackTitle.trim()
    const target =
      params.media_type === 'series' && presence.season_number
        ? `《${title}》第 ${presence.season_number} 季`
        : `《${title}》`

    if (params.manual_category && presence.manual_replacement_enabled) {
      return window.confirm(`同盘已有${target}。继续下载到暂存目录？\n\n旧版会保留，只有你在任务详情中确认后才会替换${params.media_type === 'series' ? '整季。缺集时还需再次确认。' : '整部电影。'}`)
    }

    window.alert(
      `Emby 媒体库中已存在${target}，禁止重复入库。\n\n当前按作品与季度判断，不支持多质量版本。`,
    )
    return false
  } catch {
    return true
  }
}
