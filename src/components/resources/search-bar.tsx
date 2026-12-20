import { Search } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type SearchBarProps = {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  className?: string
  placeholder?: string
  isSubmitting?: boolean
  submitDisabled?: boolean
}

export function SearchBar({
  value,
  onChange,
  onSubmit,
  className,
  placeholder = '输入片名，可加空格和年份…',
  isSubmitting = false,
  submitDisabled = false,
}: SearchBarProps) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        if (submitDisabled) {
          return
        }
        onSubmit()
      }}
      className={cn('w-full', className)}
    >
      <div className="group relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400 transition-colors group-focus-within:text-slate-600" />

        <input
          type="search"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          aria-label="搜索资源"
          autoComplete="off"
          placeholder={placeholder}
          className="h-12 w-full rounded-[14px] border border-slate-200 bg-slate-50/85 pl-11 pr-24 text-[14.5px] text-slate-900 outline-none transition focus:border-slate-400 focus:bg-white focus:ring-2 focus:ring-slate-200/70"
        />

        <Button
          type="submit"
          size="sm"
          disabled={submitDisabled}
          aria-busy={isSubmitting}
          className="absolute right-1.5 top-1/2 h-9 -translate-y-1/2 rounded-[10px] bg-slate-950 px-4 text-[13px] font-semibold text-white shadow-none hover:bg-slate-800"
        >
          {isSubmitting ? '搜索中…' : '搜索'}
        </Button>
      </div>
    </form>
  )
}
