import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import type { AgentApp, AgentPrompt } from '../shared/aiswitch'
import { MAC_APPS, MAC_BOXES, MAC_BROWSERS, MAC_MENU_APPS, MAC_PANELS, MAC_SITES, SCREEN_EVERY_MS, menuStep, menuWatch, panelStep, panelWatch, readingStep, screenLine, screenWatch } from '../shared/screenwatch'
import { helpers } from './helpers'
import { log } from './log'
import { pace as here, type Pace } from './pace'

// macOS: ChatGPT's app, the Claude app's chat, Gemini's app and Claude Duet tell no hook of a prompt typed in them, and
// neither does an AI's page in a browser without the Mayorly extension, nor the browser Aside's own AI, so
// a small helper (ai-watch.swift, built into the app's Resources by scripts/mac-watch.mjs) reads the app
// in front for its Stop button, or Claude Duet's menu bar for its Stop items, and reports each reading;
// the rule that makes a reading a prompt is shared/screenwatch.ts. It reads other apps through the
// Accessibility API, which macOS lets it do only once the person turns Mayorly on in System Settings,
// Privacy & Security, Accessibility; until then it reads nothing and says so. One at a time, gone when
// Mayorly is, and while the screen is locked or off, when nobody types (pace.ts); started again a few times if it
// falls over.

/** The helper: inside the app, or built in the checkout for `npm run dev` (node scripts/mac-watch.mjs). */
export function macWatchBin(): string {
  return app.isPackaged ? join(process.resourcesPath, 'ai-watch') : join(app.getAppPath(), 'build', 'mac', 'ai-watch')
}

export interface MacWatch {
  stop(): void
  /** Whether Mayorly may read other apps, as the helper last said; null before it has. */
  trusted(): boolean | null
  /** Which of its apps are on this computer; null before it has said. */
  installed(): AgentApp[] | null
  /** And which of the browsers it looks at, by the names people know. */
  browsers(): string[]
}

export interface MacWatchEvents {
  /** The helper started: its apps on this computer, and whether it may read them. */
  hello?: (installed: AgentApp[], trusted: boolean, browsers: string[]) => void
  /** Accessibility was turned on or off for Mayorly while it ran. */
  trust?: (trusted: boolean) => void
  /**
   * One of its apps came to the front while Mayorly may not read it: said each time it comes from
   * another app, never for the app already in front when the helper started (at launch).
   */
  untrusted?: (app: AgentApp) => void
}

/** How long ago that was, for the log. */
const ago = (ms: number | null) => (ms === null ? 'unknown' : `${Math.round(ms / 1000)} s ago`)

/** Starts the helper, with the browsers it is to look at; null when this build has none. */
export function startMacWatch(onPrompt: (e: AgentPrompt) => void, on: MacWatchEvents = {}, bin = macWatchBin(), browsers = MAC_BROWSERS, pace: Pace = here): MacWatch | null {
  if (!existsSync(bin)) {
    console.warn('[agents] no app watcher in this build:', bin)
    return null
  }
  let child: ChildProcess | null = null
  /** Somebody can be there, so it is to run. */
  let wanted = false
  let restarts = 0
  /** Fallen over too often: left alone until it is tried again (helpers.ts). */
  let over = false
  const at = helpers.known('apps', () => {
    over = false
    restarts = 0
    if (wanted) run()
    else at.rests()
  })
  let trusted: boolean | null = null
  let installed: AgentApp[] | null = null
  let there: string[] = []
  const watch = screenWatch()
  const menus = menuWatch()
  const panels = panelWatch()
  // The watched app in front at the last reading (null: another app); undefined before the first.
  let front: AgentApp | null | undefined
  const config = JSON.stringify({ parent: process.pid, every: SCREEN_EVERY_MS, apps: MAC_APPS, menus: MAC_MENU_APPS, browsers, sites: MAC_SITES, panels: MAC_PANELS, boxes: MAC_BOXES })
  const hear = (line: string) => {
    const r = screenLine(line)
    if (!r) return
    if ('menu' in r) {
      const started = menuStep(menus, r)
      if (started === 'typed') onPrompt({ at: r.t, app: r.app, manual: true, session: r.part === 'session' })
      else if (started) log.info('[agents]', `${r.app} started by itself in its ${r.part}: nothing pressed for ${Math.round((r.hand ?? 0) / 1000)} s`)
      return
    }
    if ('panel' in r) {
      const started = panelStep(panels, r)
      if (started === 'typed') onPrompt({ at: r.t, app: r.app, manual: true })
      else if (started === 'came') log.info('[agents]', `${r.app} came up answering, ${Math.round((r.key ?? 0) / 1000)} s after a key: taken for a chat that was going`)
      else if (started) log.info('[agents]', `${r.app} started by itself: nothing typed there (the last key ${ago(r.key)}, the last key or click ${ago(r.hand)})`)
      return
    }
    if ('hello' in r) {
      // It says so again at each unlock, mostly the same.
      const news = trusted !== r.trusted || installed?.join() !== r.installed.join() || there.join() !== r.browsers.join()
      installed = r.installed
      there = r.browsers
      trusted = r.trusted
      front = undefined
      if (news) on.hello?.(r.installed, r.trusted, r.browsers)
      return
    }
    if (trusted !== null && r.trusted !== trusted) on.trust?.(r.trusted)
    trusted = r.trusted
    if (r.app && !r.trusted && front !== undefined && front !== r.app) on.untrusted?.(r.app)
    front = r.app
    const started = readingStep(watch, r)
    if (started === 'typed') onPrompt({ at: r.t, app: r.app!, manual: true })
    else if (started) log.info('[agents]', `${r.app} started by itself: nothing pressed for ${Math.round((r.hand ?? 0) / 1000)} s`)
  }
  const run = () => {
    if (!wanted || over || child) return
    let c: ChildProcess
    try {
      c = spawn(bin, [config], { stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      // A file that is there but cannot be run (a broken build, another processor): Node throws
      // rather than saying so in 'error', and it will not run better in half a minute.
      const why = err instanceof Error ? err.message : String(err)
      console.warn('[agents] the app watcher cannot run:', why)
      over = true
      at.over(why)
      return
    }
    child = c
    at.runs()
    let rest = ''
    c.stdout?.setEncoding('utf8')
    c.stdout?.on('data', (chunk: string) => {
      if (!wanted) return
      rest += chunk
      for (let i = rest.indexOf('\n'); i >= 0; i = rest.indexOf('\n')) {
        hear(rest.slice(0, i))
        rest = rest.slice(i + 1)
      }
      // A line never ends: drop it rather than keep it growing.
      if (rest.length > 65536) rest = ''
    })
    c.stderr?.setEncoding('utf8')
    c.stderr?.on('data', (chunk: string) => console.warn('[agents] the app watcher:', chunk.trim().slice(0, 300)))
    const gone = (how: string) => {
      if (child !== c) return
      child = null
      if (restarts >= 5) {
        // Nothing reads any more, and Settings must not say that something does.
        console.warn(`[agents] the app watcher stopped (${how}) once too often: left alone for a while`)
        over = true
        at.over(how)
        installed = []
        there = []
        return
      }
      restarts++
      console.warn(`[agents] the app watcher stopped (${how}); starting it again`)
      at.falls(how)
      setTimeout(run, 30_000)
    }
    // One that never started says so here, and has no exit.
    c.on('error', (err) => gone(err.message))
    c.on('exit', (code, signal) => gone(String(code ?? signal)))
  }
  const stop = pace.whileHere(
    () => {
      wanted = true
      run()
    },
    () => {
      wanted = false
      const c = child
      child = null
      if (!over) at.rests()
      c?.kill()
    },
  )
  return {
    // The rule was turned off: whatever became of it, nothing is missing.
    stop: () => (stop(), at.rests()),
    trusted: () => trusted,
    installed: () => installed,
    browsers: () => there,
  }
}
