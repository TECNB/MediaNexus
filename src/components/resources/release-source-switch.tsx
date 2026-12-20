import { cn } from '@/lib/utils'
import type { ResourceReleaseSource } from '@/types/resources'

type ReleaseSourceSwitchProps = {
  value: ResourceReleaseSource
  onChange: (value: ResourceReleaseSource) => void
  className?: string
}

const sourceOptions: Array<{
  label: string
  value: ResourceReleaseSource
}> = [
  { label: '磁力', value: 'prowlarr' },
  { label: '夸克分享', value: 'quark' },
]

export function ReleaseSourceSwitch({
  value,
  onChange,
  className,
}: ReleaseSourceSwitchProps) {
  return (
    <div
      role="tablist"
      aria-label="来源"
      className={cn(
        'inline-flex items-center gap-0.5 rounded-xl border border-slate-200/80 bg-slate-100/90 p-1',
        className,
      )}
    >
      {sourceOptions.map((option) => {
        const isActive = option.value === value

        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={cn(
              'min-h-[34px] rounded-[9px] px-3.5 py-1.5 text-center text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500',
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
