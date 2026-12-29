// The room the phone's clock, camera and home bar take, kept true.
//
// It is at any edge: an iPhone Duo has its clock, its camera and its battery in a strip down one side while it is closed or lies
// open on its side, and nothing at the top; held open and upright it is the other way round. Each edge is read for itself, and
// what was last seen is kept for each width of the page, since one phone has three.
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
//   (--kept-t and the other three, which phone.css takes the larger of), so nothing is drawn under the clock.

export interface Insets { t: number; r: number; b: number; l: number }
const EDGES = ['t', 'r', 'b', 'l'] as const

const KEY = 'mayorly.safe'
/** A page without its insets this long after it looked has lost them, or is about to be told: asking again costs nothing. */
const LOST_MS = 150
/** How often a page asks again before it settles for the kept ones, until it is next shown. */
const TRIES = 4
/** An update waits this long for the insets at most. */
const WAIT_MS = 800
/** On its way from one shape to another a page is told more than one set. The one that stands this long is kept. */
const STANDS_MS = 1000
/** For how many widths they are kept: a Duo's three, and as many again for Display Zoom. */
const WIDTHS = 6

/** An iPhone always has some: its status bar at least. None at all means the page was never told. */
export const known = (i: Insets): boolean => EDGES.some((e) => i[e] > 0)

/** The viewport tag's words without viewport-fit=cover, the rest as it was. */
export function withoutCover(content: string): string {
  return content.split(',').map((x) => x.trim()).filter((x) => x && !/^viewport-fit\s*=/i.test(x)).join(', ')
}

/** What an iPhone's insets are when nothing is known: a tall screen has a camera and a home bar, a short one a status bar. */
export function usual(w: number, h: number): Insets {
  return Math.max(w, h) / Math.min(w, h) > 2 ? { t: 54, r: 0, b: 34, l: 0 } : { t: 20, r: 0, b: 0, l: 0 }
}

type Kept = Insets & { w: number }
const sound = (k: Partial<Kept> | null): k is Kept => !!k && [k.w, k.t, k.r, k.b, k.l].every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0) && known(k as Kept)

function allKept(raw: string | null): Kept[] {
  try {
    const all = JSON.parse(raw ?? 'null') as unknown
    return Array.isArray(all) ? all.filter(sound) : []
  } catch {
    return []
  }
}

/** The insets kept from last time, if a page as wide as this one had some: a new phone, or Display Zoom, makes it another. */
export function keptFor(raw: string | null, w: number): Insets | null {
  const k = allKept(raw).find((x) => x.w === w)
  return k ? { t: k.t, r: k.r, b: k.b, l: k.l } : null
}

/** What to keep now, the newest first. Of the bottom the larger, since the keyboard takes it away while it is up. */
export function keepNow(raw: string | null, w: number, now: Insets): string {
  const all = allKept(raw)
  const b = Math.max(all.find((x) => x.w === w)?.b ?? 0, now.b)
  return JSON.stringify([{ w, ...now, b }, ...all.filter((x) => x.w !== w)].slice(0, WIDTHS))
}

let probe: HTMLElement | null = null
function probed(): HTMLElement {
  if (probe?.isConnected) return probe
  probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
  document.body.appendChild(probe)
  return probe
}

/** What the page has been told of its safe area. */
export function readInsets(): Insets {
  const c = getComputedStyle(probed())
  return { t: parseFloat(c.paddingTop) || 0, r: parseFloat(c.paddingRight) || 0, b: parseFloat(c.paddingBottom) || 0, l: parseFloat(c.paddingLeft) || 0 }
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
  const stored = () => {
    try {
      return localStorage.getItem(KEY)
    } catch {
      return null
    }
  }
  const keep = () => {
    const now = readInsets()
    if (!known(now)) return
    const was = stored()
    const is = keepNow(was, innerWidth, now)
    if (is === was) return
    try {
      localStorage.setItem(KEY, is)
    } catch {
      // Storage refused: the usual ones do next time.
    }
  }
  let tries = 0
  let asking = false
  let stands: ReturnType<typeof setTimeout> | undefined
  const look = () => {
    if (known(readInsets())) {
      for (const e of EDGES) root.style.removeProperty(`--kept-${e}`)
      clearTimeout(stands)
      stands = setTimeout(keep, STANDS_MS)
      return
    }
    const i = keptFor(stored(), innerWidth) ?? usual(screen.width, screen.height)
    for (const e of EDGES) root.style.setProperty(`--kept-${e}`, `${i[e]}px`)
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
  // The insets arriving, or changing, change the probe's size. A phone that is unfolded may have the same ones at another width.
  new ResizeObserver(look).observe(probed(), { box: 'border-box' })
  addEventListener('resize', look)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    tries = 0
    look()
  })
  look()
}
