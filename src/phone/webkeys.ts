import { web } from './platform'

// Only the door to the keys is in the first script. The preference belongs to this browser even
// when another account takes over the page.
export type WebKey = 'new' | 'find' | 'go' | 'settings' | 'desk' | 'ledgers' | 'calendar' | 'couch' | 'keys'
const fine = web && typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)')
let pressed = false
let on = true
const name = 'mayorly.keys'
const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
export const onKeys = (f: () => void) => { subs.add(f); return () => void subs.delete(f) }
export const keyboard = () => pressed || !!(fine && fine.matches)
export const keysOn = () => on
export function setKeys(value: boolean) {
  on = value
  try { localStorage.setItem(name, on ? 'on' : 'off') } catch { /* Still changed for this visit. */ }
  tell()
}

let help: (() => void) | undefined
export const openKeys = () => help?.()

export function onWebKey(fn: (key: WebKey) => void): () => void {
  if (!web) return () => {}
  try { on = localStorage.getItem(name) !== 'off' } catch { /* Private browsing. */ }
  help = () => fn('keys')
  let layer: ReturnType<typeof import('./keylayer').listen> | undefined
  let loading = false
  let gone = false
  const waiting: KeyboardEvent[] = []
  const load = () => {
    if (gone || loading || layer || !on) return
    loading = true
    void import('./keylayer').then(({ listen }) => {
      loading = false
      if (gone) return
      layer = listen(fn)
      for (const e of waiting.splice(0)) layer.key(e)
    }, () => { loading = false; waiting.length = 0 })
  }
  const ready = () => {
    tell()
    if (keyboard()) load()
  }
  const later = window.setTimeout(() => {
    if (window.requestIdleCallback) window.requestIdleCallback(ready, { timeout: 3000 })
    else ready()
  }, 2400)
  const off = onKeys(() => { if (keyboard() && on) load() })
  const heard = (e: KeyboardEvent) => {
    if (e.type === 'keydown' && !pressed) { pressed = true; tell() }
    if (e.defaultPrevented) return
    if (e.isComposing || e.keyCode === 229 || e.metaKey || e.ctrlKey || e.altKey) {
      // Escape also has listeners of its own, on the sheets and search boxes.
      if (e.key === 'Escape') e.stopPropagation()
      return
    }
    if (!on) return
    if (layer) return layer.key(e)
    if (!loading && e.type === 'keydown') load()
    if (!loading) return
    // Keep the releases too: the first press may already be a counted step.
    const at = e.target instanceof Element ? e.target : null
    const box = at?.closest('input, textarea, select, [contenteditable]')
    if (e.type === 'keydown') {
      if (box) {
        if (e.key === 'Escape' && !box.closest('.picker-sheet, .capture-sheet') && !(box.matches('[data-esc-clears]') && (box as HTMLInputElement).value)) e.preventDefault()
        else if (e.key === 'ArrowDown' && box.matches('input[type=search], .search-field input, .capture-field')) e.preventDefault()
        else return
      } else if (e.key === 'Escape' && !waiting.length && document.querySelector('[role=dialog], .mark-bar')) return
      else if (e.key === 'Escape' || e.key.startsWith('Arrow') || e.key === '/' || (e.key === ' ' && !at?.closest('button, a'))) e.preventDefault()
    }
    waiting.push(e)
  }
  document.addEventListener('keydown', heard, true)
  document.addEventListener('keyup', heard, true)
  if (fine) fine.addEventListener('change', ready)
  return () => {
    gone = true
    help = undefined
    clearTimeout(later)
    off()
    layer?.stop()
    document.removeEventListener('keydown', heard, true)
    document.removeEventListener('keyup', heard, true)
    if (fine) fine.removeEventListener('change', ready)
  }
}
