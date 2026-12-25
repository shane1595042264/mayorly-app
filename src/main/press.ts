import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app, systemPreferences } from 'electron'
import { pressOf } from '../shared/accelerator'
import { leading, piecesOf, type Led, type Look } from '../shared/pressing'
import { AGENT_DIR } from './agents'
import { log } from './log'
import SCRIPT from './press.ps1?raw'

// Presses a shortcut for words of the person's own (MAYOR-89), in whatever app has it, and types what they said after them
// where that led. Where that is, shared/pressing.ts decides from what the helper sees, the same for both systems: the
// Mac's helper is press.swift, one run a press; Windows' is press.ps1, which takes a second to start and so runs for as
// long as somebody has such words.

const mac = process.platform === 'darwin'
/** A helper that says nothing for so long has fallen over. The first look at Chrome's kin on Windows takes a second. */
const LATE_MS = 4_000
const START_MS = 15_000
/** Enter comes so long after the last letter: a box may still be at work on what was written. */
const ENTER_MS = 150
/** It could not be started so often: it is left alone until somebody asks for a press. */
const FALLS = 3

/** Why nothing was pressed or typed, as the helpers say it, and as the pet does. */
const WHY: Record<string, string> = {
  access: 'macOS lets Mayorly press no keys yet: allow it in Settings, Voice',
  key: 'That shortcut has no such key: set it again in Settings, Voice',
  // Nobody can tell whose guard it is, nor that it is for a password (index.ts, Beside a password box).
  guard: 'Not pressed: some app guards the keyboard, as for a password, and macOS holds that shortcut back meanwhile',
  guarded: 'Nothing was typed: some app guards the keyboard, as for a password',
  admin: 'Windows lets nobody press keys in an app that runs as administrator',
  nowhere: 'Nothing to type in came up, so nothing was typed',
  password: 'That is a password box, so nothing was typed',
  moved: 'Something else came up in the middle of it, so not all of it was typed and nothing was sent',
}
const FAILED = 'The shortcut was not pressed: Mayorly could not do it'

interface Said extends Partial<Look> { id?: number; ready?: boolean; own?: string; ok?: boolean; no?: string; why?: string }
/** A helper that runs: each thing asked of it is answered, or it is over. */
interface Helper {
  /** It can press by now, or why it never will. */
  ready: Promise<Said>
  own(): string | null
  ask(x: object): Promise<Said>
  end(): void
}

export interface Presser {
  /** Whether this computer lets Mayorly press keys: false until somebody allows it in macOS's settings, null in a build that has nothing to press them with. */
  may(): boolean | null
  /** There are words that need it. */
  ready(on: boolean): void
  /**
   * `at`: which key it was when it was pressed into Settings, by its place on the keyboard; one that was written goes by
   * what it types. `text`: typed where the shortcut led, and sent with Enter where `enter`. Why not, or null when it did.
   */
  press(keys: string, at?: string, text?: string, enter?: boolean): Promise<string | null>
}

const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'press') : join(app.getAppPath(), 'build', 'mac', 'press'))

/** The helper for this system, or null when this build has none. */
function start(): ChildProcess | null {
  const own = String(process.pid)
  if (mac) return existsSync(macBin()) ? spawn(macBin(), ['--parent', own], { stdio: ['pipe', 'pipe', 'ignore'] }) : null
  if (process.platform !== 'win32') return null
  const file = join(AGENT_DIR, 'press.ps1')
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(file) || readFileSync(file, 'utf8') !== text) {
    mkdirSync(AGENT_DIR, { recursive: true })
    writeFileSync(file, text)
  }
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file, '-Parent', own], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] })
}
/** macOS has said that this app may press keys. Asking so shows no question. */
const allowed = () => !mac || systemPreferences.isTrustedAccessibilityClient(false)
/** Nothing but ASCII: a PowerShell reads its input in whatever code page the computer has. */
const plain = (x: unknown) => JSON.stringify(x).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))
function within<T>(p: Promise<T>, ms: number, otherwise: T): Promise<T> {
  return new Promise((yes) => {
    const t = setTimeout(() => yes(otherwise), ms)
    void p.then((x) => (clearTimeout(t), yes(x)))
  })
}

export interface PresserDeps {
  start(): ChildProcess | null
  allowed(): boolean
  mac: boolean
  there?(): boolean
  lateMs?: number
  startMs?: number
}

export function presser(o: PresserDeps = { start, allowed, mac, there: () => (mac ? existsSync(macBin()) : process.platform === 'win32') }): Presser {
  const late = o.lateMs ?? LATE_MS
  /** Windows': kept, since it takes a second to start. `falls`: how often it went without having been told to. */
  let kept: Helper | null = null
  let falls = 0
  let line: Promise<unknown> = Promise.resolve()
  /** Where each shortcut led the last time, for as long as Mayorly runs. */
  const led = new Map<string, Led>()

  /** Null when this build has none, or it cannot be started: why is in the log. */
  function run(gone: () => void = () => {}): Helper | null {
    let h: ChildProcess | null
    try {
      h = o.start()
    } catch (err) {
      log.warn('[keys]', 'what presses a shortcut could not be started:', err instanceof Error ? err.message : err)
      return null
    }
    if (!h) return null
    const { stdin, stdout } = h
    const waiting = new Map<number, (s: Said) => void>()
    let [ids, own, over]: [number, string | null, Said | null] = [0, null, null]
    let go = (_: Said) => {}
    const ready = new Promise<Said>((yes) => (go = yes))
    let left = false
    /** Nothing more is asked of it: whoever comes next starts another. */
    const leave = () => {
      if (left) return
      left = true
      gone()
    }
    const end = (why: Said) => {
      if (over) return
      over = why
      go(why)
      for (const done of [...waiting.values()]) done(why)
      leave()
    }
    stdin!.on('error', () => {})
    createInterface({ input: stdout! }).on('line', (x) => {
      let s: Said
      try {
        s = JSON.parse(x) as Said
      } catch {
        // Not one of its lines.
        return
      }
      if (s.id !== undefined) return waiting.get(s.id)?.(s)
      if (s.no) return end(s)
      if (!s.ready) return
      own = s.own || null
      go(s)
    })
    h.on('error', (err) => end({ no: 'helper', why: err.message }))
    h.on('exit', (code) => {
      leave()
      // What it said last may still be on its way.
      setTimeout(() => end({ no: 'helper', why: `it stopped (${code})` }), 50)
    })
    return {
      ready,
      own: () => own,
      ask: (x) =>
        new Promise<Said>((yes) => {
          if (over) return yes(over)
          const id = ++ids
          const slow = setTimeout(() => {
            end({ no: 'helper', why: 'it took too long' })
            h.kill()
          }, late)
          waiting.set(id, (s) => {
            clearTimeout(slow)
            waiting.delete(id)
            yes(s)
          })
          stdin!.write(`${plain({ id, ...x })}\n`)
        }),
      end: () => stdin!.end(),
    }
  }
  function keep(asked = false): Helper | null {
    if (kept || (falls >= FALLS && !asked)) return kept
    const mine: Helper | null = run(() => {
      if (kept !== mine) return
      kept = null
      falls++
      log.warn('[keys]', `what presses a shortcut stopped by itself${falls >= FALLS ? ', and is left alone until it is needed' : ''}`)
    })
    if (!mine) falls++
    else void mine.ready.then((s) => s.ready && (falls = 0))
    return (kept = mine)
  }

  /** Presses it, and types where that led. What it came to, and for the log. */
  async function carry(h: Helper, id: string, key: object, text: string | undefined, enter: boolean): Promise<Said & { into?: string }> {
    // Right after a login it takes its time: this one is given up, and the next finds it there.
    const up = await within(h.ready, o.startMs ?? START_MS, { no: 'helper', why: 'it has not started yet' })
    if (up.no) return up
    if (!text) return h.ask({ do: 'press', ...key })
    const from = performance.now()
    const l = leading({ own: h.own(), led: led.get(id) ?? null })
    let presses = 0
    for (let wake = false; ;) {
      const s = await h.ask({ do: 'look', ...(wake && { wake }) })
      if (s.no) return s
      const n = l.next({ app: s.app ?? null, window: s.window ?? null, el: s.el ?? null, is: s.is ?? 'blank', windows: s.windows ?? [], guard: s.guard }, performance.now())
      if (n.do === 'look') {
        wake = !!n.wake
        await pause(n.in)
      } else if (n.do === 'press') {
        const p = await h.ask({ do: 'press', ...key })
        if (p.no) return p
        presses++
      } else if (n.do === 'nothing') {
        // Another app has taken that shortcut, or it leads elsewhere by now: the next time anything counts again.
        if (n.why === 'nowhere') led.delete(id)
        return { no: n.why === 'guard' ? 'guarded' : n.why }
      } else {
        const to = { app: n.app, window: n.window }
        const at = Math.round(performance.now() - from)
        for (const piece of piecesOf(text)) {
          const t = await h.ask({ do: 'type', text: piece, ...to })
          if (t.no) return t
        }
        if (enter) {
          await pause(ENTER_MS)
          const e = await h.ask({ do: 'enter', ...to })
          if (e.no) return e
        }
        led.set(id, to)
        return { ok: true, into: `the ${n.into === 'field' ? 'text field' : 'window'} it led to after ${at} ms${presses > 1 ? ', pressed twice' : ''}` }
      }
    }
  }

  return {
    may: () => (o.there && !o.there() ? null : o.allowed()),
    ready(on) {
      if (o.mac) return
      if (on) return void keep()
      const h = kept
      kept = null
      falls = 0
      h?.end()
    },
    press(keys, at, text, enter = false) {
      const p = pressOf(keys, o.mac)
      if (!p) return Promise.resolve(WHY.key)
      if (!o.allowed()) return Promise.resolve(WHY.access)
      // One after the other: the second goes where the first led.
      const made = line.then(async () => {
        const h = o.mac ? run() : keep(true)
        const s = h ? await carry(h, `${keys} ${at ?? ''}`, { ...p, ...(at && { at }) }, text, enter) : { no: 'helper', why: 'this build has none, or it does not start' }
        if (o.mac) h?.end()
        if (s.ok) return log.info('[keys]', `pressed a shortcut for words of their own${'into' in s && s.into ? `, and typed into ${s.into}` : ''}`), null
        log[s.no === 'helper' || !s.no ? 'warn' : 'info']('[keys]', `a shortcut for words of their own came to nothing: ${s.why ?? s.no ?? 'no reason'}`)
        return WHY[s.no ?? ''] ?? FAILED
      })
      line = made.catch(() => {})
      return made
    },
  }
}
