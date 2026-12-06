import type { ReactNode } from 'react'

type PageContainerProps = {
  title: string
  description: string
  children: ReactNode
  actions?: ReactNode
}

export function PageContainer({
  title,
  description,
  children,
  actions,
}: PageContainerProps) {
  return (
    <section className="space-y-6">
      <div className={actions ? 'flex flex-wrap items-start justify-between gap-4' : undefined}>
        <div className="min-w-0 space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.32em] text-slate-400">
            MediaNexus
          </p>
          <div className="space-y-2">
            <h1 className="text-3xl font-semibold tracking-tight text-slate-950">
              {title}
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-slate-500">
              {description}
            </p>
          </div>
        </div>
        {actions}
      </div>

      {children}
    </section>
  )
}
