import { App as CapApp } from '@capacitor/app'
import { LocalNotifications } from '@capacitor/local-notifications'
import { useEffect, useSyncExternalStore } from 'react'
import { native } from './platform'

// Whether iOS lets Mayorly ring at all. It asks once, as the first block or reminder is set (notify.ts, rings.ts), and a No
// said then is a No for good: every end of a block and every reminder would stay silent with nothing on the screen saying so.
// Read, never asked for here.

/** `unasked` is before iOS has put its question; `unknown` is a browser, or a phone that would not say. */
export type Allowed = 'yes' | 'no' | 'unasked' | 'unknown'

/** ?refused in a browser shows what a phone says that was refused. */
const played = !native && typeof location !== 'undefined' && new URLSearchParams(location.search).has('refused')
let allowed: Allowed = played ? 'no' : 'unknown'
const subs = new Set<() => void>()

/** The sitting it was said in on the Desk, or that it was put away; kept until iOS says yes, so it is said once. */
const TOLD = 'mayorly.silent'
let told: string | null = kept()
function kept(): string | null {
  try {
    return played ? null : localStorage.getItem(TOLD)
  } catch {
    return null
  }
}
function keep(what: string | null) {
  if (told === what) return
  told = what
  try {
    if (played) return
    if (what === null) localStorage.removeItem(TOLD)
    else localStorage.setItem(TOLD, what)
  } catch {
    // Said again at the next block, then.
  }
}
const emit = () => subs.forEach((f) => f())

/** Whether the Desk says it in this sitting: refused, and neither said in one before nor put away. */
export const saysSo = (is: Allowed, said: string | null, sitting: string | null): boolean => is === 'no' && sitting !== null && (said === null || said === sitting)

async function look(): Promise<void> {
  if (!native) return
  try {
    const { display } = await LocalNotifications.checkPermissions()
    const is: Allowed = display === 'granted' ? 'yes' : display === 'denied' ? 'no' : 'unasked'
    // Allowed once more, it is worth saying again should it ever be taken back.
    if (is === 'yes') keep(null)
    if (is === allowed) return
    allowed = is
    emit()
  } catch {
    // Nobody can tell: nothing is said.
  }
}

/** How it stands, looked at as the screen that asks comes up and as Mayorly comes back: from iOS's settings, or from under its question. */
export function useAllowed(): Allowed {
  const is = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => allowed)
  useEffect(() => {
    void look()
    const again = () => void (document.visibilityState === 'visible' && look())
    document.addEventListener('visibilitychange', again)
    const back = native ? CapApp.addListener('appStateChange', ({ isActive }) => { if (isActive) void look() }) : null
    return () => {
      document.removeEventListener('visibilitychange', again)
      void back?.then((h) => h.remove())
    }
  }, [])
  return is
}

/** The Desk's word about it, for the sitting that runs, and the ways out of it. */
export function useSilent(sitting: string | null): { show: boolean; away: () => void } {
  const is = useAllowed()
  const said = useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => told)
  const show = saysSo(is, said, sitting)
  // The first block is what has iOS ask: what was answered is looked for while it runs.
  const waits = is === 'unasked' && sitting !== null
  useEffect(() => {
    if (!waits) return
    const t = setInterval(() => void look(), 3000)
    return () => clearInterval(t)
  }, [waits])
  useEffect(() => {
    if (!show || said !== null) return
    keep(sitting)
    emit()
  }, [show, said, sitting])
  return { show, away: () => { keep('away'); emit() } }
}
