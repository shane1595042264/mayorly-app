import { web } from './platform'
import { anySheet } from './sheets'

// A browser on a computer has a keyboard: a few keys on the page, by where they are on it, as in the computers' own app.

export type WebKey = 'new' | 'find' | 'go' | 'settings' | 'desk' | 'ledgers' | 'calendar' | 'couch' | 'keys'
const KEYS: Record<string, WebKey> = { KeyN: 'new', Slash: 'find', KeyF: 'find', Space: 'go', Comma: 'settings', Digit1: 'desk', Digit2: 'ledgers', Digit3: 'calendar', Digit4: 'couch' }
/** What they do, as Settings and the ? key say it. */
export const WEB_KEYS: [string, string][] = [['N', 'a new task'], ['/', 'find or start one'], ['Space', 'start, pause or go on'], ['1 to 4', 'the four places'], [',', 'Settings'], ['Esc', 'close what is open']]

export function onWebKey(fn: (key: WebKey) => void): () => void {
  if (!web) return () => {}
  const heard = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat || e.defaultPrevented || anySheet()) return
    const at = e.target as HTMLElement | null
    if (at?.closest('input, textarea, select, [contenteditable]')) return
    // A button reached with Tab keeps its own Space.
    if (e.code === 'Space' && at?.closest('button, a, [role="button"]') && at.matches(':focus-visible')) return
    const key = e.key === '?' ? 'keys' : e.shiftKey ? undefined : KEYS[e.code]
    if (!key) return
    e.preventDefault()
    fn(key)
  }
  window.addEventListener('keydown', heard)
  return () => window.removeEventListener('keydown', heard)
}
