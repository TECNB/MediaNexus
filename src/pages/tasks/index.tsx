import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Loader2,
  RefreshCw,
  Search,
  SlidersHorizontal,
} from 'lucide-react'

import { TaskCard } from '@/components/task-center/task-card'
import { states, steps, stateKeys, stepKeys } from '@/components/task-center/task-display'
import { QuarkTaskCenterPanel } from '@/components/task-center/quark-task-center-panel'
import { Button } from '@/components/ui/button'
import { SelectControl } from '@/components/ui/form-control'
import { listOpenListTaskCenterItems } from '@/lib/api/task-center'
import { isJavaRequestCanceledError } from '@/lib/java-api'
import { useAuth } from '@/lib/use-auth'
import { cn } from '@/lib/utils'
import type {
  TaskState,
  TaskStep,
  OpenListTaskCenterListData,
  OpenListTaskCenterProductFilter,
  OpenListTaskCenterSourceFilter,
  OpenListTaskCenterView,
} from '@/types/task-center'

type PageStatus = 'loading' | 'success' | 'empty' | 'error'

type PageState = {
  status: PageStatus
  data: OpenListTaskCenterListData | null
  message: string | null
}

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

const productFilterOptions: Array<{
  value: OpenListTaskCenterProductFilter
  label: string
}> = [
  { value: 'ALL', label: '全部类别' },
  { value: 'MOVIE', label: '电影' },
  { value: 'SERIES', label: '剧集' },
  { value: 'ANIME', label: '动漫' },
  { value: 'ADULT', label: 'Adult' },
]

const sourceFilterOptions: Array<{
  value: OpenListTaskCenterSourceFilter
  label: string
}> = [
  { value: 'ALL', label: '全部来源' },
  { value: 'MANUAL_MAGNET', label: '起点为手动磁力' },
  { value: 'PROWLARR_RELEASE', label: '起点为发布资源' },
  { value: 'PANSOU', label: '起点为盘搜磁力' },
  { value: 'JAVDB_AUTOMATION', label: 'JAVDB 自动化' },
  { value: 'LTX', label: 'LTX 原位替换' },
  { value: 'AUTOBANGUMI', label: '动漫追更' },
]

const views = [
  ['ALL', '全部', 'all_count'],
  ['IN_PROGRESS', '进行中', 'in_progress_count'],
  ['NEEDS_ATTENTION', '需要处理', 'needs_attention_count'],
  ['SUCCEEDED', '已完成', 'succeeded_count'],
] as const

// 只在原列表历史条目恢复筛选，不将搜索词和任务内容持久化。
let saved:
  | {
      key: string
      userId?: number
      view: OpenListTaskCenterView
      state?: TaskState
      step?: TaskStep
      productFilter: OpenListTaskCenterProductFilter
      sourceFilter: OpenListTaskCenterSourceFilter
      search: string
      page: number
      pageSize: number
      relative: boolean
      expanded: boolean
      openPackages: string[]
      y: number
    }
  | undefined

export function TaskCenterPage() {
  const { user } = useAuth()
  const { key } = useLocation()
  const [initial] = useState(() => (saved?.key === key && saved.userId === user?.id ? saved : undefined))
  const [state, setState] = useState<TaskState | undefined>(initial?.state)
  const [step, setStep] = useState<TaskStep | undefined>(initial?.step)
  const [relative, setRelative] = useState(initial?.relative ?? true)
  const [now, setNow] = useState(Date.now)
  const restoreY = useRef(initial?.y)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30000)
    return () => window.clearInterval(timer)
  }, [])
  const [activeTab, setActiveTab] = useState<'magnet' | 'quark'>('magnet')
  const [view, setView] = useState<OpenListTaskCenterView>(initial?.view ?? 'ALL')
  const [searchParams] = useSearchParams()
  const productFromUrl = searchParams.get('product_type')
  const sourceFromUrl = searchParams.get('source_type') ?? searchParams.get('source')
  const [productFilter, setProductFilter] = useState<OpenListTaskCenterProductFilter>(
    () =>
      initial?.productFilter ??
      productFilterOptions.find((option) => option.value === productFromUrl)?.value ??
      'ALL',
  )
  const [sourceFilter, setSourceFilter] = useState<OpenListTaskCenterSourceFilter>(
    () =>
      initial?.sourceFilter ??
      sourceFilterOptions.find((option) => option.value === sourceFromUrl)?.value ??
      'ALL',
  )
  const previousUrl = useRef(searchParams.toString())
  useEffect(() => {
    if (previousUrl.current === searchParams.toString()) return
    previousUrl.current = searchParams.toString()
    setProductFilter(productFilterOptions.find((option) => option.value === productFromUrl)?.value ?? 'ALL')
    setSourceFilter(sourceFilterOptions.find((option) => option.value === sourceFromUrl)?.value ?? 'ALL')
    if (sourceFromUrl || productFromUrl) setActiveTab('magnet')
    setPage(1)
  }, [productFromUrl, sourceFromUrl, searchParams])
  const [search, setSearch] = useState(initial?.search ?? '')
  const [debouncedSearch, setDebouncedSearch] = useState(initial?.search ?? '')
  const [page, setPage] = useState(initial?.page ?? 1)
  const [pageSize, setPageSize] = useState(initial?.pageSize ?? 10)
  const [pageState, setPageState] = useState<PageState>({
    status: 'loading',
    data: null,
    message: null,
  })
  const activeLoadControllerRef = useRef<AbortController | null>(null)
  const latestLoadRequestIdRef = useRef(0)
  const showCreator = user?.role === 'ADMIN'
  const isAdultProductFilter = productFilter === 'ADULT'
  const effectiveProductFilter = showCreator || !isAdultProductFilter ? productFilter : 'ALL'
  const effectiveSourceFilter = sourceFilter

  const loadTasks = useCallback(
    async (silent = false) => {
      activeLoadControllerRef.current?.abort()
      const controller = new AbortController()
      activeLoadControllerRef.current = controller
      latestLoadRequestIdRef.current += 1
      const requestId = latestLoadRequestIdRef.current

      setPageState((current) => ({
        status: silent && current.data ? current.status : 'loading',
        data: current.data,
        message: null,
      }))

      try {
        const data = await listOpenListTaskCenterItems(
          {
            view,
            state,
            step,
            product_type: effectiveProductFilter,
            source_type: effectiveSourceFilter,
            keyword: debouncedSearch,
            page,
            page_size: pageSize,
          },
          controller.signal,
        )
        if (latestLoadRequestIdRef.current !== requestId) {
          return
        }
        setPageState({
          status: data.items.length > 0 ? 'success' : 'empty',
          data,
          message: null,
        })
        setNow(Date.now())
        if (data.page !== page) {
          setPage(data.page)
        }
      } catch (error) {
        if (isJavaRequestCanceledError(error) || latestLoadRequestIdRef.current !== requestId) {
          return
        }
        setPageState({
          status: 'error',
          data: null,
          message:
            error instanceof Error && error.message.trim()
              ? error.message.trim()
              : '任务中心加载失败，请稍后重试。',
        })
      } finally {
        if (latestLoadRequestIdRef.current === requestId) {
          activeLoadControllerRef.current = null
        }
      }
    },
    [debouncedSearch, effectiveProductFilter, effectiveSourceFilter, page, pageSize, view, state, step],
  )

  useEffect(() => {
    const timeoutId: ReturnType<typeof setTimeout> = setTimeout(() => {
      setDebouncedSearch(search.trim())
    }, 300)

    return () => clearTimeout(timeoutId)
  }, [search])

  const filters = JSON.stringify([debouncedSearch, pageSize, productFilter, sourceFilter, view, state, step])
  const previousFilters = useRef(filters)
  useEffect(() => {
    if (previousFilters.current !== filters) setPage(1)
    previousFilters.current = filters
  }, [filters])

  useLayoutEffect(() => {
    if (pageState.status !== 'success' || restoreY.current == null) return
    window.scrollTo(0, restoreY.current)
    restoreY.current = undefined
  }, [pageState.status])

  useEffect(() => {
    void loadTasks()

    return () => {
      latestLoadRequestIdRef.current += 1
      activeLoadControllerRef.current?.abort()
      activeLoadControllerRef.current = null
    }
  }, [loadTasks])

  const data = pageState.data
  const total = data?.total ?? 0
  const currentPage = data?.page ?? page
  const currentPageSize = data?.page_size ?? pageSize
  const maxPage = Math.max(1, Math.ceil(total / currentPageSize))
  const rangeStart = total === 0 ? 0 : (currentPage - 1) * currentPageSize + 1
  const rangeEnd = Math.min(total, currentPage * currentPageSize)
  const availableProductFilterOptions = showCreator
    ? productFilterOptions
    : productFilterOptions.filter((option) => option.value !== 'ADULT')
  const availableSourceFilterOptions = isAdultProductFilter
    ? sourceFilterOptions.filter(
        (option) => option.value === 'ALL' || option.value === 'JAVDB_AUTOMATION' || option.value === 'LTX',
      )
    : sourceFilterOptions
  const isLoading = pageState.status === 'loading'
  const controlClassName =
    'h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none transition-colors focus:border-primary focus:ring-2 focus:ring-primary/20'

  useEffect(() => {
    if (!showCreator && productFilter === 'ADULT') {
      setProductFilter('ALL')
    }
  }, [productFilter, showCreator])

  const options: TaskState[] =
    view === 'ALL' ? stateKeys : view === 'NEEDS_ATTENTION' ? ['WAITING', 'ERROR'] : []
  const [expanded, setExpanded] = useState(
    initial?.expanded ?? (productFilter !== 'ALL' || sourceFilter !== 'ALL'),
  )
  const [openPackages, setOpenPackages] = useState<string[]>(initial?.openPackages ?? [])
  function onPackageToggle(id: string, open: boolean) {
    setOpenPackages(ids => {
      if (ids.includes(id) === open) return ids
      return open ? [...ids, id] : ids.filter(value => value !== id)
    })
  }
  const paths = data?.items.map((item) => item.detail_path) ?? []
  const remember = () => {
    saved = {
      key,
      userId: user?.id,
      view,
      state,
      step,
      productFilter,
      sourceFilter,
      search,
      page,
      pageSize,
      relative,
      expanded,
      openPackages,
      y: window.scrollY,
    }
  }
  const changeView = (value: OpenListTaskCenterView) => {
    setView(value)
    setState(undefined)
    setStep(undefined)
  }
  const cards = (group?: TaskState) =>
    data?.items
      .filter((item) => !group || item.display?.state === group)
      .map((item) => <TaskCard key={item.packages?.length ? item.id : item.detail_path}
        packageOpen={openPackages.includes(item.id)} {...{ item, relative, now, paths, remember, onPackageToggle }} />)

  return (
    <section className="mx-auto max-w-[1240px] [container-type:inline-size]">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[10px] font-bold tracking-[3px] text-[#778ca8]">MEDIANEXUS</div>
          <h1 className="text-[25px] font-bold tracking-tight text-slate-900">任务中心</h1>
        </div>
        <div role="tablist" aria-label="入库任务类型" className="flex gap-1 rounded-xl bg-slate-100 p-1">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'magnet'}
            onClick={() => setActiveTab('magnet')}
            className={cn(
              'rounded-lg px-2 py-2 text-xs sm:px-4 sm:text-sm font-semibold transition-colors',
              activeTab === 'magnet'
                ? 'bg-white text-slate-950 shadow-sm'
                : 'text-slate-500 hover:text-slate-800',
            )}
          >
            磁力入库
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'quark'}
            onClick={() => setActiveTab('quark')}
            className={cn(
              'rounded-lg px-2 py-2 text-xs sm:px-4 sm:text-sm font-semibold transition-colors',
              activeTab === 'quark'
                ? 'bg-white text-slate-950 shadow-sm'
                : 'text-slate-500 hover:text-slate-800',
            )}
          >
            Quark 入库
          </button>
        </div>
      </header>

      {activeTab === 'quark' ? (
        <QuarkTaskCenterPanel showCreator={user?.role === 'ADMIN'} />
      ) : (
        <>
          <div className="mt-4 flex gap-1 rounded-xl bg-[#e8eef6] p-1">
            {views.map(([value, label, count]) => (
              <button
                type="button"
                key={value}
                aria-pressed={view === value}
                className="flex min-h-10 flex-1 flex-wrap items-center justify-center gap-x-1 rounded-[10px] px-0.5 py-1 text-xs font-medium text-[#475b77] aria-pressed:bg-white aria-pressed:text-slate-950 aria-pressed:shadow-sm sm:text-sm max-sm:[&:nth-child(3)]:flex-[1.4]"
                onClick={() => changeView(value)}
              >
                {label}
                <span
                  className={cn(
                    'text-xs font-semibold tabular-nums',
                    value === 'NEEDS_ATTENTION'
                      ? 'text-amber-700'
                      : value === 'IN_PROGRESS'
                        ? 'text-sky-700'
                        : 'text-slate-500',
                  )}
                >
                  {data?.[count] ?? '–'}
                </span>
              </button>
            ))}
          </div>
          <div className="task-bar flex min-h-[38px] items-center justify-between gap-2 pt-2">
            <button
              type="button"
              title="切换相对时间和准确时刻"
              className="time-toggle inline-flex items-center gap-1"
              onClick={() => setRelative(!relative)}
            >
              <Clock3 size={14} />
              {total} 条 · {relative ? '相对时间' : '更新时间'}
              <ArrowLeftRight size={11} />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-700">
              <select
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"
                aria-label="筛选业务阶段"
                value={step ?? ''}
                onChange={(e) => setStep((e.target.value as TaskStep) || undefined)}
              >
                <option value="">全部阶段</option>
                {stepKeys.map((key) => (
                  <option key={key} value={key}>
                    {steps[key].label}
                  </option>
                ))}
              </select>
              {options.length > 0 && (
                <select
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5"
                  aria-label="按状态筛选"
                  value={state ?? ''}
                  onChange={(e) => setState((e.target.value as TaskState) || undefined)}
                >
                  <option value="">全部状态</option>
                  {options.map((key) => (
                    <option key={key} value={key}>
                      {states[key].label} ({data?.state_counts?.[key] ?? 0})
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                title="搜索与更多筛选"
                aria-label="搜索与更多筛选"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
                className={cn(
                  'rounded-lg border bg-white p-2',
                  (search || productFilter !== 'ALL' || sourceFilter !== 'ALL') &&
                    'border-blue-500 text-blue-700',
                )}
              >
                <Search size={14} />
              </button>
              <button
                type="button"
                aria-label="刷新"
                disabled={isLoading}
                onClick={() => void loadTasks()}
                className="rounded-lg border bg-white p-2"
              >
                <RefreshCw size={14} className={cn(isLoading && 'animate-spin')} />
              </button>
            </div>
          </div>
          {expanded && (
            <section className="mt-2 rounded-lg border border-slate-200 bg-white p-3">
              <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(220px,1fr)_minmax(150px,180px)_minmax(170px,200px)_minmax(96px,120px)]">
                <label className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="搜索标题、发布标题或 magnet hash"
                    className={cn(controlClassName, 'w-full pl-9')}
                  />
                </label>
                <SelectControl
                  value={productFilter}
                  onChange={(event) => {
                    const nextProductFilter = event.target.value as OpenListTaskCenterProductFilter
                    setProductFilter(nextProductFilter)
                    if (nextProductFilter === 'ADULT') {
                      setSourceFilter('ALL')
                    }
                  }}
                  leadingIcon={<SlidersHorizontal className="h-4 w-4" />}
                  className="rounded-lg bg-white text-slate-700 shadow-none"
                >
                  {availableProductFilterOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectControl>
                <SelectControl
                  value={sourceFilter}
                  onChange={(event) => setSourceFilter(event.target.value as OpenListTaskCenterSourceFilter)}
                  disabled={isAdultProductFilter}
                  className="rounded-lg bg-white text-slate-700 shadow-none"
                >
                  {availableSourceFilterOptions.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </SelectControl>
                <SelectControl
                  value={pageSize}
                  onChange={(event) => setPageSize(Number(event.target.value))}
                  className="rounded-lg bg-white text-slate-700 shadow-none"
                >
                  {PAGE_SIZE_OPTIONS.map((option) => (
                    <option key={option} value={option}>
                      {option} 条
                    </option>
                  ))}
                </SelectControl>
              </div>
            </section>
          )}
          {isLoading && <Loader2 role="status" aria-label="正在加载" className="mx-auto my-8 animate-spin" />}
          {pageState.status === 'error' && (
            <p role="alert" className="mt-4 text-sm text-rose-700">
              {pageState.message}
            </p>
          )}
          {pageState.status === 'empty' ? (
            <section className="rounded-lg border border-dashed border-slate-300 bg-white px-8 py-12">
              <p>当前没有符合条件的任务</p>
              <Button
                variant="outline"
                className="mt-3"
                onClick={() => {
                  changeView('ALL')
                  setProductFilter('ALL')
                  setSourceFilter('ALL')
                  setSearch('')
                  setDebouncedSearch('')
                }}
              >
                查看全部任务
              </Button>
            </section>
          ) : null}

          {pageState.status === 'success' && data ? (
            <>
              {view === 'NEEDS_ATTENTION'
                ? options.map((key) => {
                    const rows = cards(key)
                    return rows?.length ? (
                      <section key={key}>
                        <h2 className="mt-4 text-[15px] font-semibold">
                          {key === 'WAITING' ? '等待你确认' : '需要排查'}{' '}
                          <small className="font-normal text-slate-500">{rows.length}</small>
                        </h2>
                        {rows}
                      </section>
                    ) : null
                  })
                : cards()}

              <section className="mt-4 flex flex-col gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm text-slate-600">
                  显示 {rangeStart}-{rangeEnd} / {total}
                </p>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage <= 1 || isLoading}
                    onClick={() => setPage((current) => Math.max(1, current - 1))}
                  >
                    <ChevronLeft className="h-4 w-4" />
                    上一页
                  </Button>
                  <span className="min-w-20 text-center text-sm font-medium text-slate-700">
                    {currentPage} / {maxPage}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={currentPage >= maxPage || isLoading}
                    onClick={() => setPage((current) => Math.min(maxPage, current + 1))}
                  >
                    下一页
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
    </section>
  )
}
