import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { app, Notification, type WebContents } from 'electron'

// One log a user could send: userData/logs/mayorly.log, rotated at 1 MB with one older
// file kept. console.error and console.warn are teed into it, and an uncaught error in
// the main process is written down instead of taking the menu bar app with it.
//
// And a page that dies or hangs comes back. The state lives in the main process, so nothing is
// lost with one. The first three times that is at once; one that goes on dying is tried again
// more and more slowly, for as long as Mayorly runs, since a tomato that stays gone is no app at
// all, and the person is told once.

const MAX_BYTES = 1024 * 1024
let file: string | null = null

function line(level: string, args: unknown[]): string {
  const text = args
    .map((a) => (a instanceof Error ? (a.stack ?? a.message) : typeof a === 'string' ? a : JSON.stringify(a)))
    .join(' ')
  return `${new Date().toISOString()} ${level.padEnd(5)} ${text}\n`
}

function write(level: string, args: unknown[]) {
  if (!file) return
  try {
    appendFileSync(file, line(level, args))
    if (statSync(file).size > MAX_BYTES) renameSync(file, `${file}.1`)
  } catch {
    // A full disk or a read-only folder: the console still has it.
  }
}

export const log = {
  info: (...args: unknown[]) => write('info', args),
  warn: (...args: unknown[]) => write('warn', args),
  error: (...args: unknown[]) => write('error', args),
}

/** What fell over, for whoever makes a crash report of it (crashes.ts). */
export type Fault =
  /** An error in the main process that nothing caught. `down`: thrown, and not a promise nobody waited for. */
  | { kind: 'error'; error: unknown; down: boolean }
  | { kind: 'page'; page: string; reason: string }
  | { kind: 'hung'; page: string }
  | { kind: 'child'; type: string; reason: string }

let hears: ((f: Fault) => void) | null = null
/** Those from before anybody listened: the log is up first of all. */
const early: Fault[] = []

export function onFault(fn: (f: Fault) => void) {
  hears = fn
  for (const f of early.splice(0)) fn(f)
}

function fault(f: Fault) {
  if (!hears) return void (early.length < 10 && early.push(f))
  try {
    hears(f)
  } catch (err) {
    write('error', ['[log] could not hand on what fell over:', err])
  }
}

/** So many times a page comes back at once. */
const AT_ONCE = 3
/** Up for this long, it counts as well again. */
const WELL_MS = 5 * 60_000
/** How long a page may answer nothing before it is ended and loaded anew, from when Chromium says that it hangs, some seconds in. */
const HUNG_MS = 15_000

/** How long until a page that has gone down for the nth time, without a good while in between, is loaded again. */
export const comeback = (n: number): number => (n <= AT_ONCE ? 0 : Math.min(10, 2 ** (n - AT_ONCE - 1)) * 60_000)

/** Which of our pages it is, by the word it is opened with (main.tsx); the tomato's own has none. */
export function pageOf(url: string): string {
  try {
    const u = new URL(url)
    if (u.pathname.endsWith('/mic.html')) return 'mic'
    const word = [...u.searchParams.keys()][0] ?? ''
    return /^[a-z]{1,20}$/i.test(word) ? word : 'hud'
  } catch {
    return 'hud'
  }
}

const GONE_FOR_NOW = 'Part of Mayorly stopped drawing three times. It is started again by itself, so give it a minute. Your tasks are as you left them.'

function tell() {
  try {
    // The page that would say it on the tomato may be the one that is gone.
    if (Notification.isSupported()) new Notification({ title: 'Mayorly', body: GONE_FOR_NOW, silent: true }).show()
  } catch (err) {
    write('error', ['[log] could not say that a page is gone:', err])
  }
}

function watchPages() {
  /** How often each page went down lately, and since when it has been up again. */
  const pages = new Map<number, { n: number; up: number; hung: boolean }>()
  const of = (wc: WebContents) => {
    let p = pages.get(wc.id)
    if (!p) {
      pages.set(wc.id, (p = { n: 0, up: Date.now(), hung: false }))
      const { id } = wc
      wc.once('destroyed', () => pages.delete(id))
    }
    return p
  }

  app.on('render-process-gone', (_e, wc, d) => {
    write('error', ['render-process-gone', d])
    if (d.reason === 'clean-exit' || wc.isDestroyed()) return
    const p = of(wc)
    const page = pageOf(wc.getURL())
    // One that hung was told of as that, and ended here.
    if (!p.hung) fault({ kind: 'page', page, reason: d.reason })
    p.hung = false
    if (Date.now() - p.up > WELL_MS) p.n = 0
    p.n++
    const load = () => {
      if (wc.isDestroyed()) return
      p.up = Date.now()
      wc.reload()
    }
    const wait = comeback(p.n)
    if (!wait) return load()
    write('warn', [`[log] ${page} went down ${p.n} times: again in ${wait / 60_000} min`])
    if (p.n === AT_ONCE + 1) tell()
    setTimeout(load, wait)
  })

  app.on('web-contents-created', (_e, wc) => {
    let timer: NodeJS.Timeout | null = null
    const over = () => {
      if (timer) clearTimeout(timer)
      timer = null
    }
    wc.on('unresponsive', () => {
      // Held at a breakpoint it answers nothing either.
      if (timer || wc.isDevToolsOpened()) return
      timer = setTimeout(() => {
        timer = null
        if (wc.isDestroyed() || wc.isDevToolsOpened()) return
        const page = pageOf(wc.getURL())
        write('error', [`[log] ${page} hangs: ended and loaded again`])
        of(wc).hung = true
        fault({ kind: 'hung', page })
        // Told of as a page that is gone, which is what brings it back.
        wc.forcefullyCrashRenderer()
      }, HUNG_MS)
    })
    wc.on('responsive', over)
    wc.once('destroyed', over)
  })
}

export function installLog(dataDir: string) {
  const dir = join(dataDir, 'logs')
  try {
    mkdirSync(dir, { recursive: true })
    file = join(dir, 'mayorly.log')
  } catch (err) {
    console.error('[log] no log folder:', err)
    return
  }
  for (const level of ['error', 'warn'] as const) {
    const orig = console[level].bind(console)
    console[level] = (...args: unknown[]) => {
      orig(...args)
      write(level, args)
    }
  }
  process.on('uncaughtException', (err) => {
    write('fatal', ['uncaughtException', err])
    fault({ kind: 'error', error: err, down: true })
  })
  process.on('unhandledRejection', (reason) => {
    write('error', ['unhandledRejection', reason instanceof Error ? reason : String(reason)])
    fault({ kind: 'error', error: reason, down: false })
  })
  app.on('child-process-gone', (_e, d) => {
    write('error', ['child-process-gone', d])
    fault({ kind: 'child', type: d.type, reason: d.reason })
  })
  watchPages()
  write('info', [`Mayorly ${app.getVersion()} ${process.platform} ${process.arch} electron ${process.versions.electron} packaged=${app.isPackaged}`])
}
