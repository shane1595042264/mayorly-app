import { useCallback, useEffect, useState } from 'react'

// What was typed into a box that closed before it was done with: Mayorly's boxes close as you look at another app, so a
// line begun, an address looked up elsewhere and the box opened again finds the line there. It comes back selected:
// typing begins a new one, an arrow key goes on with it. Kept in the page's memory alone, for an hour.

const KEEP_MS = 60 * 60_000
const kept = new Map<string, { value: unknown; at: number }>()

/** What is kept of a box by now; for a test, and for a form that is more than one line. */
export function draftOf<T>(key: string, now = Date.now()): T | null {
  const k = kept.get(key)
  return k && now - k.at < KEEP_MS ? (k.value as T) : null
}
export function keepDraft(key: string, value: unknown, now = Date.now()): void {
  if (value === null || value === '') kept.delete(key)
  else kept.set(key, { value, at: now })
}

/** As useState for a line of text, over a closing. `input`: the id of the box, whose old words are selected as it opens. Set it to '' once the line is used. */
export function useDraft(key: string, input?: string): [string, (text: string) => void] {
  const [text, set] = useState(() => draftOf<string>(key) ?? '')
  useEffect(() => {
    if (!input || !draftOf(key)) return
    const el = document.getElementById(input)
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.select()
  }, [key, input])
  const put = useCallback((t: string) => {
    keepDraft(key, t)
    set(t)
  }, [key])
  return [text, put]
}
