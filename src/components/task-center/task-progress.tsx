import { AlertTriangle, Check, CircleX, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { steps, stepKeys } from './task-display'
import { tones, type Tone } from './execution-format'

export function TaskProgress({ step, tone, captions, compact = false }: { step: number; tone: Tone; captions?: string[]; compact?: boolean }) {
  return <ol className={cn('grid grid-cols-5', compact ? 'w-32' : captions ? 'mt-4 border-t border-slate-100 pt-3' : 'min-w-40 flex-1')} aria-label="五阶段进度">
    {stepKeys.map((key, index) => {
      const current = index === step
      const passed = index < step || tone === 'ok'
      const Icon = passed ? Check : tone === 'bad' ? CircleX : tone === 'warn' ? AlertTriangle : Loader2
      return <li key={key} title={steps[key].label} aria-current={current ? 'step' : undefined} className="relative flex min-w-0 flex-col items-center gap-1 text-center text-xs">
        {index < 4 && <div className={cn('absolute left-1/2 w-full border-t-2', compact ? 'top-2.5' : 'top-3.5', passed ? 'border-emerald-300' : 'border-slate-200')} />}
        <span className={cn('relative z-[1] flex items-center justify-center rounded-full border ring-white transition-colors', compact ? 'size-5 ring-1' : 'size-7 ring-4', passed ? tones.ok : current ? tones[tone] : tones.neutral)}>
          {passed || current ? <Icon className={cn(compact ? "size-3" : "size-4", current && tone === "active" && "motion-safe:animate-spin")} /> : index + 1}
        </span>
        {!compact && <b className="mt-0.5">{steps[key].label}</b>}
        {captions && <span className="text-slate-600">{captions[index]}</span>}
      </li>
    })}
  </ol>
}
