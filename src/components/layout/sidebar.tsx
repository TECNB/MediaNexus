import type { LucideIcon } from 'lucide-react'
import {
  Activity,
  BookOpen,
  Bot,
  CalendarDays,
  Captions,
  CircleHelp,
  LibraryBig,
  LayoutGrid,
  Search,
  Settings,
  SquareCheckBig,
  Tv,
  Users,
  Zap,
} from 'lucide-react'
import { useLayoutEffect, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'

import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { useAutomationAccess } from '@/lib/automation-access'
import { useAuth } from '@/lib/use-auth'
import { cn } from '@/lib/utils'

import { SidebarBrand } from './sidebar-brand'

type NavigationItem = {
  icon: LucideIcon
  label: string
  to: string
}

const primaryItems: NavigationItem[] = [
  { icon: Search, label: '资源搜索', to: '/resources' },
  { icon: Zap, label: '手动链接入库', to: '/magnet-ingest' },
  { icon: SquareCheckBig, label: '任务中心', to: '/tasks' },
  { icon: Captions, label: '字幕管理', to: '/subtitles' },
]

const adminPrimaryItems: NavigationItem[] = [
  { icon: LayoutGrid, label: '控制台', to: '/dashboard' },
  { icon: LibraryBig, label: '媒体库', to: '/media-library' },
  { icon: BookOpen, label: '书库管理', to: '/books' },
  { icon: CalendarDays, label: '动漫追更', to: '/anime-follow' },
  { icon: Tv, label: '电视剧追更', to: '/tv-follow' },
]

const secondaryItems: NavigationItem[] = [
  { icon: CircleHelp, label: '帮助', to: '/help' },
]

const adminItems: NavigationItem[] = [
  { icon: Activity, label: '观看统计', to: '/emby-watch-rankings' },
  { icon: Users, label: '用户管理', to: '/users' },
  { icon: Bot, label: '自动化', to: '/automation' },
  { icon: Settings, label: '设置', to: '/settings' },
]

function SidebarLink({ icon: Icon, label, to }: NavigationItem) {
  return (
    <NavLink
      to={to}
      className={({ isActive }) =>
        cn(
          'flex items-center gap-3 rounded-xl border-l-2 px-4 py-3 text-sm font-medium transition-all',
          isActive
            ? 'border-slate-950 bg-white text-slate-950 shadow-shell ring-1 ring-slate-200'
            : 'border-transparent text-slate-500 hover:bg-white/70 hover:text-slate-900',
        )
      }
    >
      <Icon className="h-4 w-4 shrink-0" strokeWidth={2} />
      <span>{label}</span>
    </NavLink>
  )
}

export function Sidebar() {
  const { user } = useAuth()
  const { key } = useLocation()
  const [navOpen, setNavOpen] = useState(false)
  useLayoutEffect(() => setNavOpen(false), [key])
  const { visible } = useAutomationAccess()
  const memberAutomation = visible('bgm') ? '/automation/bgm-wishlist'
    : visible('douban') ? '/automation/douban-wishlist' : visible('wecom') ? '/automation/wecom' : visible('charts') ? '/automation/douban-charts' : null
  const visiblePrimaryItems =
    user?.role === 'ADMIN'
      ? [...adminPrimaryItems, ...primaryItems]
      : primaryItems
  const visibleSecondaryItems =
    user?.role === 'ADMIN' ? [...adminItems, ...secondaryItems]
      : [...(memberAutomation ? [{ icon: Bot, label: '自动化', to: memberAutomation }] : []), ...secondaryItems]

  return (
    <aside className="border-b border-slate-200 bg-slate-50 md:sticky md:top-0 md:h-screen md:border-b-0 md:border-r">
      <button type="button" aria-expanded={navOpen} aria-controls="admin-navigation"
        className="min-h-11 w-full px-4 text-left text-sm font-medium text-slate-700 md:hidden"
        onClick={() => setNavOpen(open => !open)}>{navOpen ? '收起导航' : '展开导航'}</button>
      <div id="admin-navigation" className={cn('h-full flex-col', navOpen ? 'flex' : 'hidden md:flex')}>
        <SidebarBrand />

        <ScrollArea className="flex-1">
          <div className="flex h-full flex-col justify-between px-3 pb-4">
            <nav className="space-y-1">
              {visiblePrimaryItems.map((item) => (
                <SidebarLink key={item.to} {...item} />
              ))}
            </nav>

            <div className="mt-8 space-y-4">
              <Separator className="bg-slate-200" />

              <nav className="space-y-1">
                {visibleSecondaryItems.map((item) => (
                  <SidebarLink key={item.to} {...item} />
                ))}
              </nav>
            </div>
          </div>
        </ScrollArea>
      </div>
    </aside>
  )
}
