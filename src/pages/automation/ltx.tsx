import { useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'

import { PageContainer } from '@/components/layout/page-container'
import { Button } from '@/components/ui/button'
import {
  pauseLtxReplacement, getLtxReplacement, LtxConflict, scopes, saveLtxReplacement, startLtxReplacement,
  type LtxReplacementView, type LtxRun,
} from '@/lib/api/ltx-replacement'
import { Badge, RunFeedback } from './ltx-report'
import { AutomationNavigation } from './navigation'
import './ltx.css'

function dayError(daily: string, weekly: string) {
  if (!/^\d+$/.test(daily.trim()) || !/^\d+$/.test(weekly.trim()) || Number(daily) < 1 || Number(daily) > 365 || Number(weekly) < 1 || Number(weekly) > 365) return '天数必须是 1 到 365 之间的整数。'
  return Number(weekly) < Number(daily) ? '每周补看天数不能小于每日回看天数。' : ''
}

export function LtxReplacementPage() {
  const [params, setParams] = useSearchParams()
  const selected = params.get('run') ?? ''
  const page = /^[1-9]\d{0,8}$/.test(params.get('page') ?? '') ? Number(params.get('page')) : 1
  function navigateRound(id: string, nextPage: number) {
    const next = new URLSearchParams()
    if (id) next.set('run', id)
    if (nextPage > 1) next.set('page', String(nextPage))
    setParams(next, { replace: true, preventScrollReset: true })
  }
  const [started, setStarted] = useState('')
  const [view, setView] = useState<LtxReplacementView | null>(null)
  const [draft, setDraft] = useState({ daily: '', weekly: '', enabled: false })
  const [drawer, setDrawer] = useState(false)
  const [error, setError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(true)
  const [working, setWorking] = useState<'save' | 'DAILY' | 'WEEKLY' | ''>('')
  const [uncertain, setUncertain] = useState(false)
  const [refresh, setRefresh] = useState(0)
  const initialized = useRef(false)
  const busy = useRef(false)
  const readController = useRef<AbortController | null>(null)
  const actionController = useRef<AbortController | null>(null)
  const mounted = useRef(true)
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; actionController.current?.abort() } }, [])
  useEffect(() => {
    const controller = new AbortController()
    readController.current = controller
    let pollRunning = false
    let timer = 0
    async function load() {
      if (controller.signal.aborted) return
      try {
        const next = await getLtxReplacement(controller.signal)
        if (controller.signal.aborted) return
        pollRunning = next.running
        setView(next)
        setLoading(false)
        setUncertain(false)
        setError('')
        if (!initialized.current) { initialized.current = true; setDraft({ daily: String(next.daily_days), weekly: String(next.weekly_days), enabled: next.enabled }) }
        timer = window.setTimeout(load, next.running ? 2000 : 15000)
      } catch (failure) {
        if (!controller.signal.aborted) {
          setLoading(false)
          setError(failure instanceof Error ? failure.message : '读取失败')
          // Read failures may retry polling; writes are never replayed.
          if (initialized.current) timer = window.setTimeout(load, pollRunning ? 3000 : 15000)
        }
      }
    }
    void load()
    return () => { controller.abort(); window.clearTimeout(timer) }
    // Only explicit reconciliation and completed mutations create a new read generation.
  }, [refresh])
  const invalid = dayError(draft.daily, draft.weekly)
  const dirty = !!view && (draft.daily.trim() !== String(view.daily_days) || draft.weekly.trim() !== String(view.weekly_days) || draft.enabled !== view.enabled)
  function resetDraft() {
    if (view) setDraft({ daily: String(view.daily_days), weekly: String(view.weekly_days), enabled: view.enabled })
  }
  function blocked(scope: LtxRun['scope']) {
    return !!working || !!selected || !!view?.running || uncertain || (!!view?.current_run && view.current_run.scope !== scope)
  }
  function actionLabel(scope: LtxRun['scope']) {
    if (working === scope) return '正在确认…'
    if (view?.current_run?.scope === scope) return view.running ? scopes[scope] + '执行中' : '继续核实' + scopes[scope]
    return '执行' + scopes[scope]
  }
  async function mutate(action: 'save' | 'DAILY' | 'WEEKLY') {
    if (!view || busy.current || selected || (action !== 'save' && blocked(action)) || (action === 'save' && (invalid || !dirty))) return
    busy.current = true
    readController.current?.abort()
    const controller = new AbortController()
    actionController.current = controller
    setWorking(action)
    setError('')
    setNotice('')
    setSaveError('')
    try {
      const next = action === 'save'
        ? await saveLtxReplacement({ enabled: draft.enabled, daily_days: Number(draft.daily), weekly_days: Number(draft.weekly) }, controller.signal)
        : await startLtxReplacement(action, controller.signal)
      if (!mounted.current || controller.signal.aborted) return
      setView(next)
      if (action === 'save') {
        setDraft({ daily: String(next.daily_days), weekly: String(next.weekly_days), enabled: next.enabled })
        setNotice(next.enabled ? '设置已保存（定时已开启：每日 03:40 / 每周一 04:40 北京时间）。' : '设置已保存（定时处于关闭状态，仅手动运行生效）。')
      } else {
        if (view.current_run) setNotice('已按原范围继续核实' + scopes[action] + '，沿用原任务。')
        setStarted(view.current_run ? '' : next.current_run?.id ?? '')
        navigateRound('', 1)
      }
      setRefresh(value => value + 1)
    } catch (failure) {
      if (!mounted.current || controller.signal.aborted) return
      if (action !== 'save' && failure instanceof LtxConflict) {
        setStarted('')
        setUncertain(true)
        try {
          const current = await getLtxReplacement(controller.signal)
          if (controller.signal.aborted) return
          setView(current)
          const reason = current.running && current.current_run
            ? '当前已有' + scopes[current.current_run.scope] + '任务运行'
            : failure.message
          setNotice('本次未启动「' + scopes[action] + '」，' + reason)
          setUncertain(false)
        } catch {
          if (controller.signal.aborted) return
          setNotice('本次未启动「' + scopes[action] + '」，' + failure.message)
        }
        setRefresh(value => value + 1)
        return
      }
      const message = failure instanceof Error ? failure.message : '请求失败'
      if (action !== 'save') {
        setError(message + '；启动结果尚未确认，请先重新读取状态，勿重复提交。')
        setUncertain(true)
      } else {
        setSaveError(message)
        setRefresh(value => value + 1)
      }
    } finally {
      busy.current = false
      if (mounted.current) setWorking('')
    }
  }
  async function pause() {
    if (!view?.current_run || busy.current || selected) return
    busy.current = true
    readController.current?.abort()
    const controller = new AbortController()
    actionController.current = controller
    try {
      const next = await pauseLtxReplacement(view.current_run.id, controller.signal)
      if (mounted.current) { setView(next); setNotice('已申请暂停，当前项核实结束后停止领取。') }
    } catch {
      if (mounted.current) setNotice('暂停结果待核实，请查看当前轮次。')
    } finally {
      busy.current = false
      if (mounted.current) setRefresh(n => n + 1)
    }
  }
  return <PageContainer title="LTX 原位替换" description="在原来的 STRM 路径上换入单文件 LTX。不改云盘文件名，不发送 Emby 删除请求。" actions={<Link className="ltx-task-link" to="/tasks?source=LTX">前往任务中心查看 LTX 任务 →</Link>}>
    <AutomationNavigation active="ltx" />
    <div className="ltx-page">
      {!view ? <section className="ltx-card">{loading ? <p role="status" className="ltx-muted">正在读取 LTX 替换配置与状态…</p> : <div className="ltx-banner ltx-rose" role="alert"><div><strong>无法读取 LTX 替换配置与状态</strong><p className="mt-2">{error}</p><p className="ltx-small mt-2">未取得服务端配置前，不展示默认值，也不允许发起写操作。</p><Button className="mt-3" size="sm" variant="outline" onClick={() => { setLoading(true); setRefresh(value => value + 1) }}>重新读取（只读）</Button></div></div>}</section> : <>
        <section className="ltx-card">
          <div className="ltx-between"><div className="ltx-inline"><Badge tone={view.enabled ? 'emerald' : 'slate'}>{view.enabled ? '定时已开启' : '定时未开启'}</Badge><div className="text-sm"><strong>每日近 {view.daily_days} 天</strong><span className="ltx-muted"> · </span><strong>每周补 {view.daily_days === view.weekly_days ? '空窗口' : `${view.daily_days}–${view.weekly_days} 天`}</strong><span className="ltx-small ltx-muted ml-2">定时 03:40 / 周一 04:40（北京时间）</span></div></div>
            <div className="ltx-inline"><Button size="sm" variant="outline" disabled={!!selected} aria-expanded={drawer || dirty} aria-controls="ltx-policy" onClick={() => setDrawer(value => !value)}>{drawer || dirty ? '收起策略设置' : '调整策略设置'}{dirty ? ' · 未保存' : ''}</Button>{(['DAILY', 'WEEKLY'] as const).map(scope =>
              <Button key={scope} size="sm" variant={scope === 'DAILY' ? 'default' : 'outline'} disabled={blocked(scope)} onClick={() => void mutate(scope)}>{actionLabel(scope)}</Button>)}
              {view.running && view.current_run && !selected && <Button variant="outline" disabled={!!working || view.pause_requested} onClick={() => void pause()}>{view.pause_requested ? '正在安全暂停…' : '暂停后续领取'}</Button>}</div>
          </div>
          {(drawer || dirty) && <form id="ltx-policy" className="ltx-policy" onSubmit={event => { event.preventDefault(); void mutate('save') }}>
            <fieldset disabled={!!working || !!selected} className="ltx-policy-fields"><label className="ltx-day">每日回看（天）<input inputMode="numeric" aria-describedby="ltx-day-hint" aria-invalid={!!invalid} value={draft.daily} onChange={event => setDraft(current => ({ ...current, daily: event.target.value }))} /></label><label className="ltx-day">每周补看（天）<input inputMode="numeric" aria-describedby="ltx-day-hint" aria-invalid={!!invalid} value={draft.weekly} onChange={event => setDraft(current => ({ ...current, weekly: event.target.value }))} /></label>
              <label className="ltx-switch-wrap"><button type="button" role="switch" aria-label="启用定时任务" aria-checked={draft.enabled} className="ltx-switch" onClick={() => setDraft(current => ({ ...current, enabled: !current.enabled }))}><span /></button><span>启用定时任务</span></label>
              <div className="ltx-inline sm:ml-auto">{dirty && <Button size="sm" variant="ghost" type="button" onClick={resetDraft}>放弃修改</Button>}<Button size="sm" type="submit" disabled={!!invalid || !dirty || !!working}>{working === 'save' ? '保存中…' : '保存设置'}</Button></div>
            </fieldset>
            <p id="ltx-day-hint" className="ltx-small ltx-muted mt-2">按 Adult/JAV 月.日目录计算（非 Emby 入库日）；手动执行始终使用服务端已保存配置。</p>
            {!invalid && Number(draft.daily) === Number(draft.weekly) && <p className="ltx-banner ltx-amber mt-2">每日与每周天数相等时，每周补看窗口为空。</p>}
            {invalid && <p className="ltx-banner ltx-rose mt-2" role="alert">{invalid}</p>}
          </form>}
          {error && <div className="ltx-banner ltx-rose mt-3" role="alert"><span>{error}</span><Button size="sm" variant="outline" disabled={!!working} onClick={() => setRefresh(value => value + 1)}>重新读取状态（只读）</Button></div>}
          {saveError && <p className="ltx-banner ltx-rose mt-3" role="alert">{saveError}</p>}
          {notice && <p className="ltx-banner ltx-slate mt-3" role="status">{notice}</p>}
        </section>
        <RunFeedback view={view} selected={selected} page={page} started={started}
          submitting={working === 'DAILY' || working === 'WEEKLY' ? working : null}
          select={id => navigateRound(id, page)} changePage={nextPage => navigateRound(selected, nextPage)} />
      </>}
    </div>
  </PageContainer>
}
