import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { changeFollowState, inspectFollowState } from '@/lib/api/anime-follow'
import { getJavaErrorMessage } from '@/lib/java-api'
import type { AnimeFollowSubscription } from '@/types/anime-follow'

type Props = {
  subscription: Pick<AnimeFollowSubscription, 'rule_id' | 'current_enabled'>
  onChanged: (message: string) => void
  onLocate: (ruleId: number) => void
  onRss: () => void
}

function requestUuid() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

function pendingOperation(key: string) {
  try { return sessionStorage.getItem(key) } catch { return null }
}

export function SubscriptionActions({ subscription, onChanged, onLocate, onRss }: Props) {
  const storageKey = `anime-follow:state:${subscription.rule_id}`
  const [operation, setOperation] = useState(() => pendingOperation(storageKey))
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [existing, setExisting] = useState<number | null>(null)
  const busy = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  function remember(id: string | null) {
    setOperation(id)
    try {
      if (id) sessionStorage.setItem(storageKey, id)
      else sessionStorage.removeItem(storageKey)
    } catch { /* The open dialog still retains the pending operation. */ }
  }

  async function change() {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setMessage(null)
    setExisting(null)
    try {
      const id = operation ?? requestUuid()
      remember(id)
      const result = operation ? await inspectFollowState(id)
        : await changeFollowState(subscription.rule_id, !subscription.current_enabled, id)
      if (!mounted.current) return
      if (result.status === 'CONFLICT') {
        remember(null)
        setExisting(result.rule_id)
      } else if (result.status === 'CANCELLED' || result.status === 'NOT_FOUND') {
        remember(null)
      } else if (result.status === 'CONFIRMED' && result.rule_id === subscription.rule_id) {
        remember(null)
        onChanged(result.message)
        return
      }
      setMessage(result.message)
    } catch (cause) {
      if (mounted.current) setMessage(getJavaErrorMessage(cause) ?? '结果待核实，请查询原操作。')
    } finally {
      busy.current = false
      if (mounted.current) setPending(false)
    }
  }

  return <div className="space-y-2">
    <div className="flex flex-wrap gap-2">
      <Button type="button" variant="outline" className="h-11" disabled={pending} onClick={() => void change()}>
        {pending ? '正在核实…' : operation ? '查询原操作' : subscription.current_enabled ? '暂停订阅' : '恢复订阅'}
      </Button>
      <Button type="button" variant="outline" className="h-11" disabled={pending || !!operation} onClick={onRss}>替换 RSS</Button>
      {existing && <Button type="button" className="h-11" onClick={() => onLocate(existing)}>查看原订阅 #{existing}</Button>}
    </div>
    {message && <p role="status" className="break-words text-sm text-amber-800">{message}</p>}
  </div>
}
