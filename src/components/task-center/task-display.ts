import {
  CircleAlert,
  CircleCheck,
  CircleHelp,
  CircleStop,
  ClipboardList,
  Database,
  Download,
  FolderClosed,
  LoaderCircle,
} from 'lucide-react'
import type { TaskDisplay, TaskState, TaskStep } from '@/types/task-center'

export const states = {
  RUNNING: { label: '进行中', tone: 'active', icon: LoaderCircle, color: 'bg-[#e9f6ff] text-[#0369a1]' },
  WAITING: { label: '待确认', tone: 'warn', icon: CircleHelp, color: 'bg-[#fff3d7] text-[#935000]' },
  ERROR: { label: '异常', tone: 'bad', icon: CircleAlert, color: 'bg-[#ffedf0] text-[#bd2445]' },
  DONE: { label: '已完成', tone: 'ok', icon: CircleCheck, color: 'bg-[#e2f8ef] text-[#047554]' },
  STOPPED: { label: '已停止', tone: 'neutral', icon: CircleStop, color: 'bg-[#eef2f7] text-[#52647a]' },
} as const
export const steps = {
  CREATE: { label: '创建', icon: ClipboardList },
  DOWNLOAD: { label: '下载', icon: Download },
  ORGANIZE: { label: '整理', icon: FolderClosed },
  DELIVER: { label: '入库', icon: Database },
  FINISH: { label: '完成', icon: CircleCheck },
}
export const stateKeys = Object.keys(states) as TaskState[]
export const stepKeys = Object.keys(steps) as TaskStep[]

export function presentation(display: TaskDisplay) {
  const state = states[display?.state] ?? states.ERROR
  const step = stepKeys.indexOf(display?.step as TaskStep)
  const stage = steps[stepKeys[step]] ?? { label: '阶段待核实', icon: CircleHelp }
  const label = display?.state === 'STOPPED' && display.step === 'DOWNLOAD' ? '已取消' : state.label
  return { ...state, label, stage, step }
}

const sources: Record<string, string> = {
  MANUAL_MAGNET: '手动磁力',
  PROWLARR_RELEASE: '发布资源',
  PANSOU: '盘搜磁力',
  ADULT_RCLONE_PILOT: '成人媒体试点',
  JAVDB_AUTOMATION: 'JAVDB 自动化',
  LTX: 'LTX 原位替换',
  SEHUATANG: '色花堂自动化',
  AUTOBANGUMI: '动漫追更',
}
export const sourceLabel = (key: string) => sources[key] ?? '其他来源'

export function updateTime(value: string | null, relative: boolean, now: number) {
  if (!value || !Number.isFinite(Date.parse(value))) return '更新时间未知'
  const date = new Date(value)
  const minutes = Math.floor((now - date.getTime()) / 60000)
  if (relative && minutes >= 0) {
    if (minutes < 1) return '刚刚'
    if (minutes < 60) return `${minutes} 分钟前`
    if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`
    return `${Math.floor(minutes / 1440)} 天前`
  }
  const day = date.toDateString() === new Date(now).toDateString() ? '今天' : date.toLocaleDateString('zh-CN')
  return (
    day +
    ' ' +
    date.toLocaleTimeString('zh-CN', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' })
  )
}
