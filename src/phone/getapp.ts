import { useSyncExternalStore } from 'react'
import { download, type DownloadChoice } from '../shared/download'
import { web } from './platform'

// In a browser on a computer Mayorly offers itself as the app for that computer (MAYOR-196): beside the gear on the Desk
// until it is put away here, and in Settings for good. Never on a phone or a tablet, and never in the apps themselves.

/** Put away in this browser. */
export const GETAPP_KEY = 'mayorly.getapp'
/** As wide as web.css's own. */
const WIDE = '(min-width: 700px)'

export interface GetApp {
  /** The computer this browser runs on; null on a phone, a tablet and wherever there is no app to download. */
  choice: DownloadChoice | null
  dismissed: boolean
  wide: boolean
}

/** Whether the Desk offers it. */
export const offered = (s: GetApp): boolean => !!s.choice && !s.dismissed && s.wide

export function isPutAway(storage: Pick<Storage, 'getItem'> | null): boolean {
  try { return storage?.getItem(GETAPP_KEY) === '1' } catch { return false }
}

const NONE: GetApp = { choice: null, dismissed: true, wide: false }
const subs = new Set<() => void>()
const wideAt = web && typeof matchMedia === 'function' ? matchMedia(WIDE) : null
const touch = web ? navigator.maxTouchPoints ?? 0 : 0
let asked = false
let state: GetApp = web ? { choice: download(navigator.userAgent, '', touch), dismissed: isPutAway(typeof localStorage === 'undefined' ? null : localStorage), wide: !!wideAt?.matches } : NONE

const now = (patch: Partial<GetApp>) => { state = { ...state, ...patch }; for (const f of subs) f() }
wideAt?.addEventListener('change', () => now({ wide: wideAt.matches }))

/** Which chip it has: Chrome's kin say so when they are asked, the others never do. */
function askChip() {
  if (asked || !state.choice) return
  asked = true
  const hints = (navigator as Navigator & { userAgentData?: { getHighEntropyValues(keys: string[]): Promise<{ architecture?: string }> } }).userAgentData
  void hints?.getHighEntropyValues(['architecture']).then((x) => now({ choice: download(navigator.userAgent, x?.architecture, touch) }), () => {})
}

function subscribe(f: () => void) {
  subs.add(f)
  askChip()
  return () => { subs.delete(f) }
}

function dismiss() {
  try { localStorage.setItem(GETAPP_KEY, '1') } catch { /* A browser that keeps nothing: away until it is opened again. */ }
  now({ dismissed: true })
}

export const useGetApp = (): GetApp & { dismiss: () => void } => ({ ...useSyncExternalStore(subscribe, () => state, () => NONE), dismiss })
