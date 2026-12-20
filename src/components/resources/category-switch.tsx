import { cn } from '@/lib/utils'
import type { ResourceReleaseSource } from '@/types/resources'

export type ResourceCategoryValue = 'movie' | 'tv' | 'anime' | 'variety'

type CategorySwitchProps = {
  source: ResourceReleaseSource
  value: ResourceCategoryValue
  onChange: (value: ResourceCategoryValue) => void
  className?: string
}

const prowlarrCategoryOptions: Array<{
  label: string
  value: ResourceCategoryValue
}> = [
  { label: '电影', value: 'movie' },
  { label: '电视剧', value: 'tv' },
  { label: '动漫', value: 'anime' },
]

const quarkCategoryOptions: Array<{
  label: string
  value: ResourceCategoryValue
}> = [
  { label: '电影', value: 'movie' },
  { label: '电视剧', value: 'tv' },
  { label: '动漫', value: 'anime' },
  { label: '综艺', value: 'variety' },
]

export function CategorySwitch({
  source,
  value,
  onChange,
  className,
}: CategorySwitchProps) {
  const categoryOptions =
    source === 'quark' ? quarkCategoryOptions : prowlarrCategoryOptions

  return (
    <div
      role="tablist"
      aria-label="资源分类"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-slate-200/80 bg-slate-100/90 p-1',
        className,
      )}
    >
      {categoryOptions.map((option) => {
        const isActive = option.value === value

        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-[34px] rounded-[9px] px-3.5 py-1.5 text-[13px] text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500',
              isActive
                ? 'bg-white font-semibold text-slate-950 shadow-[0_2px_8px_rgba(15,23,42,0.07)]'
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
