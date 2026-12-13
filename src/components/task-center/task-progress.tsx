import { AlertTriangle, Check, CircleX, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { steps, stepKeys } from './task-display'
import { tones, type Tone } from './execution-format'

export function TaskProgress({ step, tone, captions }: { step: number; tone: Tone; captions: string[] }) {
  return <ol className="mt-4 grid grid-cols-5 border-t border-slate-100 pt-3" aria-label="五阶段进度">
    {stepKeys.map((key, index) => {
      const current = index === step
      const passed = index < step || tone === 'ok'
      const Icon = passed ? Check : tone === 'bad' ? CircleX : tone === 'warn' ? AlertTriangle : Loader2
      return <li key={key} aria-current={current ? 'step' : undefined} className="relative flex min-w-0 flex-col items-center gap-1 text-center text-xs">
        {index < 4 && <div className={cn('absolute left-1/2 top-3.5 w-full border-t-2', passed ? 'border-emerald-300' : 'border-slate-200')} />}
        <span className={cn('relative flex h-7 w-7 items-center justify-center rounded-full border ring-4 ring-white', passed ? tones.ok : current ? tones[tone] : tones.neutral)}>
          {passed || current ? <Icon className={cn("h-4 w-4", current && tone === "active" && "motion-safe:animate-spin")} /> : index + 1}
        </span>
        <b className="mt-0.5">{steps[key].label}</b>
        <span className="text-slate-600">{captions[index]}</span>
      </li>
    })}
  </ol>
}
