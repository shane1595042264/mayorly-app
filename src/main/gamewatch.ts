import { desktopCapturer, screen, type DesktopCapturerSource } from 'electron'
import { onDeskId, type Id } from '@core/index'
import type { ClerkNotice } from '../shared/bridge'
import { BG3_POLL_MS, BG3_WINDOW, isLoadingScreen, LOOK, loadStep, loadWatch, lookOf, NO_LOAD, onBg3, windowSize, type LoadLook, type LoadMemory } from '../shared/gameload'
import type { Engine } from './engine'
import { log } from './log'

// A Baldur's Gate 3 loading screen, seen on the screen (Windows only; a Mac would ask for Screen
// Recording). Every BG3_POLL_MS, and only while the rule is on and the desk is on the task named
// Baldur's Gate 3 (or a loading screen it saw is still on): the list of windows, without pictures,
// says whether the game is open and at what size; then one 480x270 copy of the screen it fills,
// Mayorly's own windows left out, is read by shared/gameload.ts and dropped. Never kept, never sent.

export interface Bg3Rule {
  start(): void
  stop(): void
  /** The loading screen that switched you away still shows. */
  holding(): boolean
}

const fmt = (l: LoadLook) => `bar ${l.band.toFixed(1)} lit ${(l.bandLit * 100).toFixed(1)}%, corner ${(l.corner * 100).toFixed(2)}%, top ${(l.top * 100).toFixed(0)}%`
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

export function bg3Rule(o: {
  engine: Engine
  say: (n: ClerkNotice) => void
  /** The name of a task, short, for a notice. */
  title: (id: Id | null) => string
  /** When an automatic rule last switched the desk. */
  auto: { at: number }
  /** Leave Mayorly's own windows out of screen captures, or put them back. */
  hide: (on: boolean) => void
}): Bg3Rule {
  const { engine } = o
  let memory: LoadMemory = NO_LOAD
  let switched = false
  let timer: NodeJS.Timeout | null = null
  let asking = false
  let stopped = false
  let looking = false
  let sampleAt = 0
  let nearAt = 0
  let failAt = 0

  /** The game's window, and a look at the screen it fills: loading or not, with the numbers. */
  const look = async (): Promise<{ game: string | null; loading: boolean; look: LoadLook | null }> => {
    const wins = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 }, fetchWindowIcons: false })
    const game = wins.find((w) => BG3_WINDOW.test(w.name))
    if (!game) return { game: null, loading: false, look: null }
    const size = windowSize(game.name)
    const fits = size ? screen.getAllDisplays().filter((d) => Math.round(d.size.width * d.scaleFactor) === size.width && Math.round(d.size.height * d.scaleFactor) === size.height) : []
    let shots: DesktopCapturerSource[]
    o.hide(true)
    try {
      // A frame composed after the windows left the capture.
      await wait(50)
      shots = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: 480, height: 270 } })
    } finally {
      o.hide(false)
    }
    const ids = new Set(fits.map((d) => String(d.id)))
    const on = shots.filter((s) => ids.has(s.display_id))
    let first: LoadLook | null = null
    for (const s of on.length ? on : shots) {
      const { width, height } = s.thumbnail.getSize()
      if (!width || !height) continue
      const l = lookOf(s.thumbnail.toBitmap(), width, height)
      if (isLoadingScreen(l)) return { game: game.name, loading: true, look: l }
      first ??= l
    }
    return { game: game.name, loading: false, look: first }
  }

  const started = (now: number, l: LoadLook) => {
    const step = loadStep(engine.state)
    log.info('[bg3]', `loading screen: ${step.why}${step.from ? ` (${step.from})` : ''}; ${fmt(l)}`)
    if (!step.act) return
    o.auto.at = now
    switched = true
    engine.act(step.act, { cause: 'game', via: "Baldur's Gate 3 is loading", detail: fmt(l) })
    o.say({ phase: 'done', text: `Baldur's Gate 3 loading: on ${o.title(onDeskId(engine.state))}` })
  }

  const poll = async () => {
    if (asking || stopped) return
    const s = engine.state
    if (!s.settings.autoSwitch.bg3Loading || (!memory.on && !onBg3(s))) {
      if (looking) log.info('[bg3]', 'stopped looking: the desk left the game')
      looking = false
      memory = NO_LOAD
      switched = false
      return
    }
    asking = true
    try {
      const seen = await look()
      if (stopped) return
      const now = Date.now()
      if (!seen.game) {
        if (looking) log.info('[bg3]', 'stopped looking: the game closed')
        looking = false
      } else if (!looking) {
        looking = true
        log.info('[bg3]', `looking at ${seen.game}${seen.look ? `: ${fmt(seen.look)}` : ''}`)
        sampleAt = now
      }
      const since = memory.since
      const step = loadWatch(memory, seen.loading, now)
      memory = step.memory
      if (step.ended) {
        log.info('[bg3]', `loading screen over${since ? ` after ${Math.round((now - since) / 1000)} s` : ''}`)
        switched = false
      }
      if (step.started && seen.look) started(now, seen.look)
      // For tuning: a look a minute, and the looks that came close (the bar black) at most every 10 s.
      const l = seen.look
      if (l && !seen.loading && l.band < LOOK.bandMax && now - nearAt > 10_000) {
        nearAt = now
        log.info('[bg3]', `close, not a loading screen: ${fmt(l)}`)
      } else if (l && now - sampleAt > 60_000) {
        sampleAt = now
        log.info('[bg3]', `${seen.loading ? 'loading' : 'playing'}: ${fmt(l)}`)
      }
    } catch (err) {
      if (Date.now() - failAt > 60_000) log.warn('[bg3]', `could not look: ${err instanceof Error ? err.message : String(err)}`)
      failAt = Date.now()
    } finally {
      asking = false
    }
  }

  return {
    start() {
      if (timer || stopped || process.platform !== 'win32') return
      timer = setInterval(() => void poll(), BG3_POLL_MS)
    },
    stop() {
      stopped = true
      if (timer) clearInterval(timer)
      timer = null
    },
    holding: () => switched && memory.on,
  }
}
