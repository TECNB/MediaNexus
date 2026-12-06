export type LogFollowState = { following: boolean; hasNewLogs: boolean }
export type LogFollowEvent =
  | { type: 'user-scroll'; distance: number }
  | { type: 'snapshot' | 'pause' | 'resume' | 'reset' }

export const initialLogFollowState: LogFollowState = { following: true, hasNewLogs: false }

export function logFollowReducer(state: LogFollowState, event: LogFollowEvent): LogFollowState {
  switch (event.type) {
    case 'reset':
    case 'resume':
      return initialLogFollowState
    case 'pause':
      return { ...state, following: false }
    case 'snapshot':
      return state.following ? state : { ...state, hasNewLogs: true }
    case 'user-scroll':
      return event.distance > 28 ? { ...state, following: false } : initialLogFollowState
  }
}

export type LogMatch = { start: number; end: number }
export function findLogMatches(text: string, query: string): LogMatch[] {
  if (!query) return []
  // Escape each code point so matching stays literal and offsets refer to the original string.
  const pattern = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return Array.from(text.matchAll(new RegExp(pattern, 'giu')), match => ({
    start: match.index, end: match.index + match[0].length,
  }))
}

export function rawLogTokens(text: string): Array<{ text: string; kind: 'text' | 'timestamp' | 'redacted'; start: number }> {
  const pattern = /\[链接已隐藏\]|\[(?:\d{4}[-/]\d{2}[-/]\d{2}[ T])?\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\]|^(?:\d{4}[-/])?\d{2}[-/]\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?/gm
  const tokens: ReturnType<typeof rawLogTokens> = []
  let cursor = 0
  for (const match of text.matchAll(pattern)) {
    if (match.index > cursor) tokens.push({ text: text.slice(cursor, match.index), kind: 'text', start: cursor })
    tokens.push({ text: match[0], kind: match[0] === '[链接已隐藏]' ? 'redacted' : 'timestamp', start: match.index })
    cursor = match.index + match[0].length
  }
  if (cursor < text.length) tokens.push({ text: text.slice(cursor), kind: 'text', start: cursor })
  return tokens
}
