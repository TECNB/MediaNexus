export function strmCompletionMarker(text: string) {
  const completions = Array.from(text.matchAll(/(?:\d{2}-\d{2} \d{2}:\d{2}:\d{2} )?任务完成/g), match => match[0])
  return completions.length ? `${completions.length}:${completions[completions.length - 1]}` : ''
}

export function hasNewStrmCompletion(before: string, text: string) {
  const current = strmCompletionMarker(text)
  return current !== '' && current !== before
}
