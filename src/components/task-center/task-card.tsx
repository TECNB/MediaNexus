import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Clock3, Film } from 'lucide-react'
import { sanitizeLogText } from '@/lib/task-log'
import { taskPoster } from '@/lib/api/task-center'
import type { OpenListTaskCenterItem } from '@/types/task-center'
import { workTitle } from './execution-format'
import { presentation, sourceLabel, updateTime } from './task-display'
import './task-card.css'

const products = { MOVIE: '电影', SERIES: '剧集', ANIME: '动漫', ADULT: 'Adult' }

export function Poster({ item, compact }: { item: OpenListTaskCenterItem; compact?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [poster, setPoster] = useState<string | null>(null)
  const { task_type, has_artwork } = item
  const id = item.packages?.[0]?.id ?? item.id
  useEffect(() => {
    if (!has_artwork || !ref.current) return
    const controller = new AbortController()
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        taskPoster(task_type, id, controller.signal)
          .then((url) => {
            if (!controller.signal.aborted) setPoster(url)
          })
          .catch(() => {
            /* 封面不可用时保留占位 */
          })
      },
      { rootMargin: '240px' },
    )
    observer.observe(ref.current)
    return () => {
      observer.disconnect()
      controller.abort()
    }
  }, [task_type, id, has_artwork])
  return (
    <span ref={ref} className={compact ? 'grid h-[49px] w-[34px] shrink-0 place-items-center overflow-hidden rounded-md bg-slate-100 text-slate-400 shadow-sm' : 'ingest-cover overflow-hidden bg-slate-100 text-slate-400'}>
      {poster ? (
        <img
          src={poster}
          width={60}
          height={90}
          alt=""
          className="h-full w-full object-cover"
          onError={() => setPoster(null)}
        />
      ) : (
        <Film className={compact ? "size-4" : "mx-auto mt-[33px]"} aria-label="暂无封面" />
      )}
    </span>
  )
}

export function TaskCard({
  item,
  relative,
  now,
  paths,
  remember,
  packageOpen,
  onPackageToggle,
}: {
  item: OpenListTaskCenterItem
  relative: boolean
  now: number
  paths: string[]
  remember: () => void
  packageOpen: boolean
  onPackageToggle: (id: string, open: boolean) => void
}) {
  const { icon: Icon, stage, label, color } = presentation(item.display)
  const meta = [
    products[item.product_type] ?? '其他类型',
    sourceLabel(item.source_type),
    item.attempt_count > 1 && `第 ${item.attempt_count} 次尝试`,
  ]
    .filter(Boolean)
    .join(' · ')
  const updated = item.updated_at ?? item.created_at
  const time = <time dateTime={updated ?? undefined} title={updateTime(updated, false, now)}>
    <Clock3 size={13} />
    {updateTime(updated, relative, now)}
  </time>
  if (item.packages?.length) return <details className="group rounded-xl border bg-card" open={packageOpen}
    onToggle={event => onPackageToggle(item.id, event.currentTarget.open)}>
    <summary className="ingest-card cursor-pointer">
      <Poster item={item} />
      <span className="ingest-copy">
        <strong className="ingest-name">{workTitle(sanitizeLogText(item.title), item.season)} · 第 {item.season} 季</strong>
        <span className="ingest-state"><span className={color}><Icon className="inline size-4" /> {label}</span> 组合入库</span>
        <span className="ingest-meta"><span>{item.progress_summary}</span>{time}</span>
      </span>
      <ChevronRight size={18} className="ingest-arrow shrink-0 group-open:rotate-90 motion-safe:transition-transform" />
    </summary>
    {item.packages.map(part => {
      const state = presentation(part.display)
      return <Link className="block break-words border-t p-3 text-sm hover:bg-muted" key={part.id}
        to={part.detail_path} state={{ paths: item.packages!.map(p => p.detail_path) }} onClick={remember}>
        <strong>第 {part.episodes} 集 · {state.label} · {state.stage.label}</strong>
        <div>{sanitizeLogText(part.title)}</div>
        {part.error && <div className="text-rose-600">{sanitizeLogText(part.error)}</div>}
      </Link>
    })}
  </details>
  return (
    <Link to={item.detail_path} state={{ paths }} onClick={remember} className="ingest-card">
      <Poster item={item} />
      <span className="ingest-copy">
        <span className="ingest-name">
          {workTitle(sanitizeLogText(item.title), item.season)}
          {item.season != null && <span className="season"> 第 {item.season} 季</span>}
        </span>
        <span className="ingest-state">
          <span className={`badge inline-flex items-center whitespace-nowrap ${color}`}>
            <Icon />
            {label}
          </span>
          {item.display?.state !== 'DONE' && (
            <span className="ingest-stage">
              <stage.icon size={16} />
              {stage.label}
            </span>
          )}
        </span>
        <span className="ingest-meta">
          <span>{meta}</span>
          {time}
        </span>
      </span>
      <ChevronRight size={18} className="ingest-arrow shrink-0" />
    </Link>
  )
}
