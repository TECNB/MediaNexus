import { cn } from '@/lib/utils'

export type AnimeResourceMode = 'season-ingest' | 'follow-subscription'

type AnimeModeSwitchProps = {
  value: AnimeResourceMode
  onChange: (value: AnimeResourceMode) => void
  className?: string
}

const animeModeOptions: Array<{
  label: string
  value: AnimeResourceMode
}> = [
  { label: '整季入库', value: 'season-ingest' },
  { label: '追更订阅', value: 'follow-subscription' },
]

export function AnimeModeSwitch({
  value,
  onChange,
  className,
}: AnimeModeSwitchProps) {
  return (
    <div
      role="tablist"
      aria-label="动漫处理模式"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-slate-200/80 bg-slate-100/90 p-1',
        className,
      )}
    >
      {animeModeOptions.map((option) => {
        const isActive = option.value === value

        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-[34px] rounded-[9px] px-3 py-1.5 text-center text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500',
              isActive
                ? 'bg-slate-950 font-semibold text-white shadow-[0_2px_8px_rgba(15,23,42,0.12)]'
                : 'font-medium text-slate-500 hover:text-slate-900',
            )}
          >
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
