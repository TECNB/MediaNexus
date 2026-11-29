import { useEffect, useState } from 'react'

import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import { getLtxReplacement, saveLtxReplacement, startLtxReplacement, type LtxReplacementView } from '@/lib/api/ltx-replacement'
import { AutomationNavigation } from './navigation'

const control = 'min-h-11 w-28 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500'

function dayError(daily: string, weekly: string) {
  const left = Number(daily)
  const right = Number(weekly)
  if (!Number.isInteger(left) || !Number.isInteger(right) || left < 1 || left > 365 || right < 1 || right > 365) {
    return '天数必须是 1 到 365 的整数。'
  }
  if (right < left) return '每周补看不能小于每日回看。'
  return ''
}

export function LtxReplacementPage() {
  const [view, setView] = useState<LtxReplacementView | null>(null)
  const [daily, setDaily] = useState('7')
  const [weekly, setWeekly] = useState('30')
  const [enabled, setEnabled] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [working, setWorking] = useState<'save' | 'DAILY' | 'WEEKLY' | ''>('')

  useEffect(() => {
    const controller = new AbortController()
    let timer = 0
    async function load() {
      try {
        const next = await getLtxReplacement(controller.signal)
        if (controller.signal.aborted) return
        setView(next)
        setError('')
        if (!working) {
          setDaily(String(next.daily_days))
          setWeekly(String(next.weekly_days))
          setEnabled(next.enabled)
        }
        if (next.running) timer = window.setTimeout(load, 3000)
      } catch (failure) {
        if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : '读取失败')
      }
    }
    void load()
    return () => { controller.abort(); window.clearTimeout(timer) }
  }, [working, view?.running])

  const invalid = dayError(daily, weekly)

  async function save() {
    if (invalid || working) return
    setWorking('save')
    setNotice('')
    try {
      const next = await saveLtxReplacement({ enabled, daily_days: Number(daily), weekly_days: Number(weekly) })
      setView(next)
      setNotice('已保存。定时仍要打开开关才会跑。')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '保存失败')
    } finally {
      setWorking('')
    }
  }

  async function run(scope: 'DAILY' | 'WEEKLY') {
    if (working || view?.running) return
    setWorking(scope)
    setNotice('')
    try {
      setView(await startLtxReplacement(scope))
      setNotice(scope === 'DAILY' ? '已开始每日窗口。' : '已开始每周补看。')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '启动失败')
    } finally {
      setWorking('')
    }
  }

  return (
    <PageContainer title="LTX 原位替换" description="在原来的 strm 路径上换入单文件 LTX。不改云盘文件名，不发 Emby 删除。定时默认关闭。">
      <AutomationNavigation active="ltx" />
      <section className="rounded-2xl bg-white p-5 shadow-sm">
        <form className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
          <div className="flex flex-wrap gap-4">
            <label className="grid gap-1 text-sm font-medium">每日回看<input className={control} inputMode="numeric" aria-describedby="ltx-day-hint" value={daily} onChange={(event) => setDaily(event.target.value)} /></label>
            <label className="grid gap-1 text-sm font-medium">每周补看<input className={control} inputMode="numeric" aria-describedby="ltx-day-hint" value={weekly} onChange={(event) => setWeekly(event.target.value)} /></label>
            <label className="flex items-end gap-2 pb-2 text-sm font-medium"><input type="checkbox" role="switch" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />启用定时</label>
          </div>
          <p id="ltx-day-hint" className="text-sm text-slate-600">每日看最近这么多天。每周只补每日窗口之外、仍在第二个天数之内的片子。默认 7 和 30。</p>
          {invalid && <p role="alert" className="text-sm text-red-700">{invalid}</p>}
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          {notice && <p role="status" className="text-sm text-slate-700">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" className="min-h-11" disabled={!!invalid || !!working}>保存</Button>
            <Button type="button" className="min-h-11" variant="outline" disabled={!!working || !!view?.running} onClick={() => void run('DAILY')}>跑每日窗口</Button>
            <Button type="button" className="min-h-11" variant="outline" disabled={!!working || !!view?.running} onClick={() => void run('WEEKLY')}>跑每周补看</Button>
          </div>
        </form>
      </section>
      <section className="rounded-2xl bg-white p-5 shadow-sm" aria-live="polite">
        <h2 className="text-lg font-semibold">{view?.running ? '这一轮还在跑' : '最近一轮'}</h2>
        {view?.last_run ? (
          <>
            <p className="mt-2 text-sm text-slate-600">{view.last_run.scope === 'WEEKLY' ? '每周补看' : '每日窗口'} · {view.last_run.status} · 替换 {view.last_run.replaced} · 跳过 {view.last_run.skipped} · 失败 {view.last_run.failed}</p>
            <ul className="mt-3 max-h-80 space-y-1 overflow-auto text-sm text-slate-700">
              {view.last_run.lines.map((line, index) => <li key={`${index}-${line}`}>{line}</li>)}
            </ul>
          </>
        ) : <p className="mt-2 text-sm text-slate-500">还没有跑过。</p>}
      </section>
    </PageContainer>
  )
}
