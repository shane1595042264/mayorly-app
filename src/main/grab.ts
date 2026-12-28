import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app, systemPreferences } from 'electron'
import { takenFrom, type Taken } from '../shared/source'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
import { log } from './log'
import SCRIPT from './grab.ps1?raw'

// What is selected in the app somebody is in becomes a task: one key, and Capture opens with the words in it, and whose
// they are and the page's address on their way to its notes. The words are read by a helper of each system, never by way
// of the clipboard: grab.swift on a Mac, through Accessibility, which Mayorly has where its app watcher runs and which is
// never asked for here; grab.ps1 on Windows, through UI Automation. What of it all is the line, src/shared/source.ts says.
// The words are in no log.

/** A helper that says nothing for so long has fallen over: an app that does not answer is given up on long before. */
const LATE_MS = 4_000
/** Windows' own takes a second or two to start, so it stays for a while after a press. */
const START_MS = 15_000
const STAYS_MS = 10 * 60_000

export interface Grabbed extends Taken {
  /** Why there is nothing in it, for the pet to say; null when there is something, or when Mayorly itself was in use. */
  why: string | null
}
const nothing = (why: string | null): Grabbed => ({ line: '', notes: '', why })
export const NOT_ALLOWED = 'macOS has not let Mayorly read what is selected: System Settings, Privacy & Security, Accessibility'
const FAILED = 'Mayorly could not read what is selected'

/** What the helper said, as a line and its notes, or why there is none (pure). */
export function grabbed(said: unknown): Grabbed {
  const j = (said && typeof said === 'object' ? said : {}) as Record<string, unknown>
  const s = (k: string) => (typeof j[k] === 'string' ? j[k].trim() : '')
  const name = s('app').slice(0, 60)
  if (j.no === 'own') return nothing(null)
  if (j.no === 'access') return nothing(NOT_ALLOWED)
  if (j.no === 'password') return nothing('That is a password box, so nothing of it was read')
  if (j.no === 'admin') return nothing(`${name || 'That app'} runs as administrator, and Windows lets nobody read what is in it`)
  // A browser puts its own name behind the page's: "Ferns indoors - Google Chrome", with the profile after it.
  const at = name ? [' - ', ' – ', ' — '].map((dash) => s('title').lastIndexOf(dash + name)).reduce((a, b) => Math.max(a, b), -1) : -1
  const title = at > 0 ? s('title').slice(0, at) : s('title')
  const taken = takenFrom({ text: s('text'), app: name, title, url: s('url') })
  if (taken.line) return { ...taken, why: null }
  if (j.late === true) return nothing(`${name || 'That app'} was not ready to say what is selected: press it once more`)
  return nothing(typeof j.why === 'string' ? FAILED : `Nothing is selected in ${name || 'that app'}, or it does not say so`)
}

const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'grab') : join(app.getAppPath(), 'build', 'mac', 'grab'))

/** The helper for this system, or null when this build has none. */
function start(): ChildProcess | null {
  const own = String(process.pid)
  if (process.platform === 'darwin') return existsSync(macBin()) ? spawn(macBin(), ['--not', own], { stdio: ['pipe', 'pipe', 'ignore'] }) : null
  if (process.platform !== 'win32') return null
  const file = join(AGENT_DIR, 'grab.ps1')
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) {
    mkdirSync(AGENT_DIR, { recursive: true })
    writeFileSync(file, text)
  }
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file, '-Not', own], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
}

export interface GrabberDeps {
  mac: boolean
  /** Whether macOS lets Mayorly read other apps, asked without asking the person. */
  allowed(): boolean
  start(): ChildProcess | null
  staysMs: number
}
export interface Grabber {
  /** What is selected at this moment. Ask before Mayorly shows anything, or it is Mayorly that is in use. */
  grab(): Promise<Grabbed>
  stop(): void
}

export function grabber(given: Partial<GrabberDeps> = {}): Grabber {
  const o: GrabberDeps = { mac: process.platform === 'darwin', allowed: () => systemPreferences.isTrustedAccessibilityClient(false), start, staysMs: STAYS_MS, ...given }
  let helper: { child: ChildProcess; next(): Promise<unknown> } | null = null
  let rest: ReturnType<typeof setTimeout> | null = null
  let going: Promise<Grabbed> | null = null
  // Never given up: each press starts one where there is none.
  const at = helpers.known('grab', () => at.rests())

  function open() {
    if (helper) return helper
    const child = o.start()
    if (!child) return null
    at.runs()
    const said: unknown[] = []
    let waits: ((x: unknown) => void) | null = null
    let over = false
    const hear = (x: unknown) => {
      if (!waits) return void said.push(x)
      const f = waits
      waits = null
      f(x)
    }
    createInterface({ input: child.stdout! }).on('line', (line) => {
      try {
        hear(JSON.parse(line))
      } catch {
        // Whatever it was, it is no answer.
      }
    })
    const gone = () => {
      if (over) return
      over = true
      if (helper?.child === child) {
        helper = null
        at.falls('it stopped by itself')
      }
      hear(undefined)
    }
    child.on('exit', gone).on('error', gone)
    // One that has just gone is told so by its exit, not by a write that throws.
    child.stdin!.on('error', () => {})
    return (helper = { child, next: () => (said.length ? Promise.resolve(said.shift()) : over ? Promise.resolve(undefined) : new Promise((yes) => { waits = yes })) })
  }
  function stop() {
    if (rest) clearTimeout(rest)
    rest = null
    const h = helper
    helper = null
    if (h) at.rests()
    h?.child.stdin?.end()
    h?.child.kill()
  }
  const within = <T>(p: Promise<T>, ms: number) => {
    let t: ReturnType<typeof setTimeout>
    return Promise.race([p, new Promise<undefined>((yes) => { t = setTimeout(() => yes(undefined), ms) })]).finally(() => clearTimeout(t))
  }

  async function read(): Promise<Grabbed> {
    if (o.mac && !o.allowed()) return nothing(NOT_ALLOWED)
    if (rest) clearTimeout(rest)
    const from = Date.now()
    const fresh = !helper
    const h = open()
    if (!h) return nothing(FAILED)
    // Its first line says that it can, or why it never will.
    const first = fresh ? ((await within(h.next(), START_MS)) as { ready?: boolean; no?: string } | undefined) : { ready: true }
    if (first?.ready) h.child.stdin!.write('\n')
    const said = first?.ready ? await within(h.next(), LATE_MS) : first
    if (said === undefined) {
      log.warn('[grab]', `the helper said nothing after ${Date.now() - from} ms`)
      stop()
      return nothing(FAILED)
    }
    // A Mac's is up in a moment, so it need not wait for the next press.
    if (o.mac) stop()
    else rest = setTimeout(stop, o.staysMs)
    const is = grabbed(said)
    log.info('[grab]', `${is.line ? `${is.line.length} letters${is.notes.includes('://') ? ' and an address' : ''}` : 'nothing'} from ${String((said as { app?: unknown }).app ?? 'nowhere').slice(0, 60)} after ${Date.now() - from} ms`)
    return is
  }

  return {
    // A key held down is one press.
    grab: () => (going ??= read().catch((err: Error) => {
      log.warn('[grab]', err.message)
      stop()
      return nothing(FAILED)
    }).finally(() => { going = null })),
    stop,
  }
}
