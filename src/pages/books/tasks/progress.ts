import type { BooksItem, BooksStage, BooksTask } from '@/types/books'

export const stages: BooksStage[] = ['DOWNLOAD', 'INSPECT', 'PUBLISH', 'REFRESH']
export const labels = { DOWNLOAD: '获取文件', INSPECT: '检查文件', PUBLISH: '加入书库', REFRESH: '更新书架' }

export function redownloadOffer(task: BooksTask, manualManga: boolean) {
  const item = task.items[0]
  const offer = task.redownload
  if (!manualManga || task.source !== 'KXO' || task.replaceExisting !== false || task.items.length !== 1
    || item.ordinal !== 1 || item.state !== 'VERIFY' || item.stage !== 'DOWNLOAD' || item.pending !== false
    || item.sizeBytes != null || !offer || !/^KXO:[1-9]\d{0,11}:[1-9]\d{0,11}$/.test(offer.itemId)
    || !Number.isSafeInteger(offer.version) || offer.version <= 0) return null
  return offer
}

export function active(item: BooksItem) {
  return item.state === 'QUEUED' || item.state === 'RUNNING'
}

export function progress(item: BooksItem) {
  const { state, stage } = item
  const label = labels[stage]
  if (state === 'DONE') return { tone: 'ok', message: '已入库，书架可见' } as const
  if (state === 'BLOCKED') return { tone: 'warn', message: '提交人已无管理员权限，请恢复权限后继续', action: '继续原任务' } as const
  if (state === 'VERIFY' && item.pending) return { tone: 'active', message: `正在核实${label}结果` } as const
  if (state === 'VERIFY') return { tone: 'warn', message: `${label}结果待核实，不会重复提交`, action: '核实结果' } as const
  if (state === 'REVIEW') return { tone: 'warn', message: '原件已保留，请查看质量详情并处理后再检查', action: '重新检查' } as const
  if (state === 'FAILED') {
    if (stage === 'REFRESH') return { tone: 'warn', message: '已保存，书架尚未确认可见，无需重新下载', action: '只重试刷新' } as const
    return { tone: 'bad', message: `${label}未完成，请核对来源或质量详情`, action: `重试${label}` } as const
  }
  return { tone: 'active', message: `${state === 'QUEUED' ? '等待' : '正在'}${label}` } as const
}

export function representative(items: BooksItem[]) {
  return items.find(item => !active(item) && item.state !== 'DONE') ?? items.find(active) ?? items[0]
}
