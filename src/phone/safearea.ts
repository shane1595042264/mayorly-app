// The room the phone's clock and home bar take, kept true.
//
// The page reads it from env(safe-area-inset-*), and WebKit can lose it: a page that goes to
// another one while its own insets are still on their way leaves the next with none, for as long as
// it lives (WebKit bug 191872). Taking an update at launch did exactly that, and every title sat
// under the clock (MAYOR-68). In a bare web view set up as Capacitor's, 5 of 11 such launches lost
// them. Three answers, each enough alone:
//
//   an update waits until the insets have come before it goes to the new page (insetsReady);
//   a page that has none asks for them again, by taking viewport-fit=cover out of its viewport tag
//   and putting it back, which makes WebKit send them (repair);
//   and until they come, the page uses the ones this phone had last, else an iPhone's usual ones
//   (--kept-t and --kept-b, which phone.css takes the larger of), so nothing is drawn under the clock.

export interface Insets { t: number; b: number }

const KEY = 'mayorly.safe'
/** A page without its insets this long after it looked has lost them, or is about to be told: asking again costs nothing. */
const LOST_MS = 150
/** How often a page asks again before it settles for the kept ones, until it is next shown. */
const TRIES = 4
/** An update waits this long for the insets at most. */
const WAIT_MS = 800

/** An iPhone always has some: its status bar at least. None at all means the page was never told. */
export const known = (i: Insets): boolean => i.t > 0 || i.b > 0

/** The viewport tag's words without viewport-fit=cover, the rest as it was. */
export function withoutCover(content: string): string {
  return content.split(',').map((x) => x.trim()).filter((x) => x && !/^viewport-fit\s*=/i.test(x)).join(', ')
}

/** What an iPhone's insets are when nothing is known: a tall screen has a camera and a home bar, a short one a status bar. */
export function usual(w: number, h: number): Insets {
  return Math.max(w, h) / Math.min(w, h) > 2 ? { t: 54, b: 34 } : { t: 20, b: 0 }
}

/** The insets kept from last time, if they were this screen's (Display Zoom, or a new phone, makes it another). */
export function keptFor(raw: string | null, w: number, h: number): Insets | null {
  try {
    const k = JSON.parse(raw ?? 'null') as (Insets & { w: number; h: number }) | null
    if (!k || k.w !== w || k.h !== h || !Number.isFinite(k.t) || !Number.isFinite(k.b) || k.t < 0 || k.b < 0 || !known(k)) return null
    return { t: k.t, b: k.b }
  } catch {
    return null
  }
}

/** What to keep: the larger of each, since the keyboard takes the bottom one away while it is up. */
export function toKeep(was: Insets | null, now: Insets): Insets {
  return { t: Math.max(was?.t ?? 0, now.t), b: Math.max(was?.b ?? 0, now.b) }
}

let probe: HTMLElement | null = null
function probed(): HTMLElement {
  if (probe?.isConnected) return probe
  probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)'
  document.body.appendChild(probe)
  return probe
}

/** What the page has been told of its safe area. */
export function readInsets(): Insets {
  const c = getComputedStyle(probed())
  return { t: parseFloat(c.paddingTop) || 0, b: parseFloat(c.paddingBottom) || 0 }
}

const later = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))

/** Before going to another page: its insets have come and settled, or `limit` ms have passed. */
export async function insetsReady(limit = WAIT_MS): Promise<void> {
  const until = performance.now() + limit
  while (!known(readInsets()) && performance.now() < until) await later(16)
  await later(34)
}

/** Has WebKit send the insets again. The tag is put back after two frames, or 100 ms where no frame is drawn. */
async function repair(): Promise<void> {
  const tag = [...document.querySelectorAll<HTMLMetaElement>('meta[name=viewport]')].pop()
  if (!tag) return
  const was = tag.content
  tag.content = withoutCover(was)
  await Promise.race([new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))), later(100)])
  tag.content = was
}

/** Keeps the page's safe area true for as long as it lives: once, at boot, on an iPhone. */
export function keepSafeArea(): void {
  const root = document.documentElement
  const w = screen.width
  const h = screen.height
  const stored = () => {
    try {
      return keptFor(localStorage.getItem(KEY), w, h)
    } catch {
      return null
    }
  }
  let tries = 0
  let asking = false
  const look = () => {
    const now = readInsets()
    if (known(now)) {
      root.style.removeProperty('--kept-t')
      root.style.removeProperty('--kept-b')
      const was = stored()
      const keep = toKeep(was, now)
      if (keep.t !== was?.t || keep.b !== was.b) {
        try {
          localStorage.setItem(KEY, JSON.stringify({ ...keep, w, h }))
        } catch {
          // Storage refused: the usual ones do next time.
        }
      }
      return
    }
    const i = stored() ?? usual(w, h)
    root.style.setProperty('--kept-t', `${i.t}px`)
    root.style.setProperty('--kept-b', `${i.b}px`)
    if (!asking) void ask()
  }
  const ask = async () => {
    asking = true
    while (tries < TRIES && document.visibilityState === 'visible') {
      await later(LOST_MS)
      if (known(readInsets())) break
      tries++
      await repair()
      await later(LOST_MS)
      if (!known(readInsets())) continue
      console.log(`[phone] the safe area was lost and came back on try ${tries}`)
      break
    }
    asking = false
    if (known(readInsets())) look()
  }
  // The insets arriving, or changing, change the probe's size.
  new ResizeObserver(look).observe(probed(), { box: 'border-box' })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    tries = 0
    look()
  })
  look()
}
