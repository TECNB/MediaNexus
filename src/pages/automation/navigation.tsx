import { Link } from 'react-router-dom'

import { useAutomationAccess } from '@/lib/automation-access'
import { Button } from '@/components/ui/button'

export function AutomationNavigation({ active }: { active: 'javdb' | 'forum95' | 'metadata' | 'telegram' | 'bgm' | 'douban' | 'wecom' | 'charts' | 'ltx' }) {
  const { visible } = useAutomationAccess()
  return (
    <nav className="flex flex-wrap gap-2" aria-label="自动化功能">
      {([
        ['javdb', '/automation', 'JAVDB 自动化'],
        ['telegram', '/automation/telegram', 'Telegram 自动化'],
        ['forum95', '/automation/forum95', '色花堂自动化'],
        ['metadata', '/automation/metadata', '元数据补全'],
        ['bgm', '/automation/bgm-wishlist', 'BGM 想看'],
        ['douban', '/automation/douban-wishlist', '豆瓣想看'],
        ['charts', '/automation/douban-charts', '榜单入库'],
        ['wecom', '/automation/wecom', '微信自动化'],
        ['ltx', '/automation/ltx', 'LTX 替换'],
      ] as const).filter(([key]) => visible(key)).map(([key, path, label]) => key === active ? (
        <Button key={key} type="button" size="sm" aria-current="page">{label}</Button>
      ) : (
        <Button key={key} asChild size="sm" variant="outline"><Link to={path}>{label}</Link></Button>
      ))}
    </nav>
  )
}
