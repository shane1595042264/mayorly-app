import { execFile, spawn, type ChildProcess } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app, systemPreferences } from 'electron'
import type { Asker, VoiceTrigger } from '../core/index'
import { KNOWN } from '../shared/ai/round'
import { pressOf } from '../shared/accelerator'
import { SHY_APPS, following, leading, piecesOf, type Led, type Look } from '../shared/pressing'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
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
  open: 'It is still open: Mayorly could not get at it',
  moved: 'Something else came up in the middle of it, so not all of it was typed and nothing was sent',
}
const FAILED = 'The shortcut was not pressed: Mayorly could not do it'
/** It is up and there is nothing in it to write in: a talk that listens, for one. */
export const BOXLESS = 'It has no box to type in just now'
WHY.boxless = BOXLESS

/** The app it is for, where that is known: by its bundle id, and how it is opened where no shortcut does that. */
export interface Home { app: string; open?(): Promise<void> }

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
  /** There are words that need it. `hand`: and shortcuts that are followed when somebody presses them by hand. */
  ready(on: boolean, hand?: boolean): void
  /**
   * `at`: which key it was when it was pressed into Settings, by its place on the keyboard; one that was written goes by
   * what it types. `text`: typed where the shortcut led, and sent with Enter where `enter`. Why not, or null when it did.
   */
  press(keys: string, at?: string, text?: string, enter?: boolean, home?: Home): Promise<string | null>
  /**
   * They pressed it themselves (MAYOR-105): what comes up and leaves the keyboard where it was gets the cursor, with a click
   * into its box. On a Mac, where a press reaches every program that asked for that shortcut. True when Mayorly clicked.
   */
  follow(keys: string, at?: string): Promise<boolean>
  /** Closes the box this one led to the last time, with Esc, if it is still there. Why not, or null. */
  close(keys: string, at?: string): Promise<string | null>
}

/** Gemini's app, at a new chat: it has a shortcut of its own, which only it knows. */
const openApp = (app: string) => new Promise<void>((done) => void execFile('/usr/bin/open', ['-b', app, ...(app === KNOWN.gemini.app ? ['googlegemini://newchat'] : [])], { timeout: 10_000 }, () => done()))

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

/** One shortcut, or one app: where it led is kept by this. */
const idOf = (keys: string, at?: string, home?: Home) => (home?.open ? home.app : `${keys} ${at ?? ''}`)

export interface PresserDeps {
  start(): ChildProcess | null
  allowed(): boolean
  mac: boolean
  there?(): boolean
  /** What was typed was sent with Enter, into that app: a question to an AI is a prompt (shared/aiswitch.ts). */
  sent?(app: string): void
  /** The apps whose box leaves the keyboard where it was, for another than Aside. */
  shy?: readonly string[]
  lateMs?: number
  startMs?: number
}

/** This computer's. */
export const HERE: PresserDeps = { start, allowed, mac, there: () => (mac ? existsSync(macBin()) : process.platform === 'win32') }
export function presser(o: PresserDeps = HERE): Presser {
  const late = o.lateMs ?? LATE_MS
  /** Kept: Windows' takes a second to start, and a Mac's has to be there when a shortcut is pressed by hand. `falls`: how often it went without having been told to. */
  let kept: Helper | null = null
  let falls = 0
  /** One is to be there all the time. */
  let wants = false
  const at = helpers.known('press', () => {
    falls = 0
    if (!wants || !keep()) at.rests()
  })
  let line: Promise<unknown> = Promise.resolve()
  /** Where each shortcut led the last time, for as long as Mayorly runs. */
  const led = new Map<string, Led>()
  /** How many presses of Mayorly's own are on their way: those reach it as a press by hand does. */
  let presses = 0
  let follows = false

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
      at[falls >= FALLS ? 'over' : 'falls']('it stopped by itself')
    })
    if (mine) {
      at.runs()
      void mine.ready.then((s) => s.ready && (falls = 0))
    } else if (++falls >= FALLS && o.there?.() !== false) at.over('it does not start')
    return (kept = mine)
  }

  /** Presses it, and types where that led. What it came to, and for the log. */
  async function carry(h: Helper, id: string, key: object, text: string | undefined, enter: boolean, home?: Home): Promise<Said & { into?: string }> {
    // Right after a login it takes its time: this one is given up, and the next finds it there.
    const up = await within(h.ready, o.startMs ?? START_MS, { no: 'helper', why: 'it has not started yet' })
    if (up.no) return up
    if (!text) return h.ask({ do: 'press', ...key })
    const from = performance.now()
    const l = leading({ own: h.own(), led: led.get(id) ?? null, home: home?.app, opens: !!home?.open })
    let presses = 0
    let [clicks, missed, tried] = [0, '', false]
    let last: Said = {}
    let rouse: string | undefined
    for (let wake = false; ;) {
      const s = await h.ask({ do: 'look', ...(wake && { wake }), ...(rouse && { rouse }) })
      if (s.no) return s
      last = s
      const n = l.next({ app: s.app ?? null, window: s.window ?? null, el: s.el ?? null, is: s.is ?? 'blank', windows: s.windows ?? [], guard: s.guard }, performance.now(), tried)
      tried = false
      if (n.do === 'look') {
        wake = !!n.wake
        rouse = n.rouse
        await pause(n.in)
      } else if (n.do === 'press') {
        if (home?.open) await home.open()
        else {
          const p = await h.ask({ do: 'press', ...key })
          if (p.no) return p
        }
        presses++
      } else if (n.do === 'click') {
        // It has no box, or none yet, or something lies over it: it is looked at again.
        const c = await h.ask({ do: 'click', app: n.app, window: n.window, ...(n.anyway && { anyway: true }) })
        if (c.no === 'helper' || c.no === 'admin') return c
        if (c.no) [missed, tried] = [`${n.app}: ${c.no}`, true]
        else clicks++
      } else if (n.do === 'nothing') {
        // Another app has taken that shortcut, or it leads elsewhere by now: the next time anything counts again.
        if (n.why === 'nowhere') led.delete(id)
        // Which app has the keyboard and what kind of thing has it, so that one can tell why.
        return { no: n.why === 'guard' ? 'guarded' : n.why, why: `${n.why}; the keyboard is with ${last.app ?? 'nobody'}, ${last.is ?? 'nothing'}${last.window ? '' : ' in no window'}; ${presses} pressed, ${clicks} clicked${missed && `, no click into ${missed}`}` }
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
          o.sent?.(n.app)
        }
        led.set(id, to)
        return { ok: true, into: `the ${n.into === 'field' ? 'text field' : 'window'} it led to after ${at} ms${presses === 1 ? '' : presses ? ', pressed twice' : ', which was open'}${clicks ? ', after a click' : ''}` }
      }
    }
  }

  /** After a press by hand: how long it took to put the cursor there (`self`: the app did by itself), null when nothing came up, or why it could not. */
  async function put(h: Helper, id: string): Promise<{ ms: number; app: string } | { self: true } | { why: string } | null> {
    const up = await within(h.ready, o.startMs ?? START_MS, { no: 'helper', why: 'it has not started yet' })
    if (up.no) return { why: up.why ?? up.no }
    const from = performance.now()
    const f = following({ own: h.own(), led: led.get(id) ?? null, shy: o.shy })
    let clicked: { ms: number; app: string } | null = null
    let missed = ''
    let rouse: string | undefined
    for (let first = true; ; first = false) {
      const s = await h.ask({ do: 'look', ...(first && { apps: o.shy ?? SHY_APPS }), ...(rouse && { rouse }) })
      if (s.no) return { why: s.why ?? s.no }
      const n = f.next({ app: s.app ?? null, window: s.window ?? null, el: s.el ?? null, is: s.is ?? 'blank', windows: s.windows ?? [], over: s.over }, performance.now(), !!missed)
      if (n.do === 'nothing') return n.there ? clicked ?? { self: true } : missed ? { why: `no click into it: ${missed}` } : null
      if (n.do === 'look') {
        rouse = n.rouse
        await pause(n.in)
        continue
      }
      const c = await h.ask({ do: 'click', app: n.app, window: n.window })
      if (c.no === 'helper') return { why: c.why ?? c.no }
      missed = c.no ?? ''
      if (missed) await pause(20)
      else clicked ??= { ms: Math.round(performance.now() - from), app: n.app }
    }
  }

  async function shut(h: Helper, id: string): Promise<Said> {
    const up = await within(h.ready, o.startMs ?? START_MS, { no: 'helper', why: 'it has not started yet' })
    if (up.no) return up
    const to = led.get(id)
    for (let i = 0; to?.window; i++) {
      const s = await h.ask({ do: 'look' })
      if (s.no) return s
      // They have closed it themselves.
      if (!s.windows?.some(([w]) => w === to.window)) return { ok: true }
      if (s.app === to.app && s.window === to.window && s.is !== 'password') return h.ask({ do: 'escape', ...to })
      if (i > 20) return { no: 'open' }
      // Esc goes to whoever has the keyboard.
      if (i % 8 === 0) await h.ask({ do: 'click', ...to })
      await pause(50)
    }
    return { ok: true }
  }

  return {
    may: () => (o.there && !o.there() ? null : o.allowed()),
    ready(on, hand = false) {
      // A Mac's is there in a moment, a run a press, but one that follows a press by hand has to be there already.
      wants = o.mac ? hand && (!!kept || o.allowed()) : on
      if (wants) return void keep()
      const h = kept
      kept = null
      falls = 0
      at.rests()
      h?.end()
    },
    press(keys, at, text, enter = false, home) {
      const p = pressOf(keys, o.mac)
      if (!p && !home?.open) return Promise.resolve(WHY.key)
      if (!o.allowed()) return Promise.resolve(WHY.access)
      // One after the other: the second goes where the first led.
      presses++
      const made = line.then(async () => {
        const h = o.mac ? run() : keep(true)
        const s = h ? await carry(h, idOf(keys, at, home), { ...p, ...(at && { at }) }, text, enter, home) : { no: 'helper', why: 'this build has none, or it does not start' }
        if (o.mac) h?.end()
        if (s.ok) return log.info('[keys]', `pressed a shortcut for words of their own${'into' in s && s.into ? `, and typed into ${s.into}` : ''}`), null
        log[s.no === 'helper' || !s.no ? 'warn' : 'info']('[keys]', `a shortcut for words of their own came to nothing: ${s.why ?? s.no ?? 'no reason'}`)
        return WHY[s.no ?? ''] ?? FAILED
      }).finally(() => presses--)
      line = made.catch(() => {})
      return made
    },
    async follow(keys, at) {
      if (!o.mac || presses || follows || !o.allowed()) return false
      follows = true
      try {
        const h = keep(true)
        const s = h ? await put(h, `${keys} ${at ?? ''}`) : { why: 'this build has nothing to click with, or it does not start' }
        if (!s) return false
        if ('self' in s) return log.info('[keys]', 'a shortcut pressed by hand opened something that has the cursor by itself'), false
        if ('why' in s) return log.info('[keys]', `the cursor was not put into what a shortcut opened: ${s.why}`), false
        log.info('[keys]', `the cursor is in what a shortcut opened, ${s.app}, after ${s.ms} ms`)
        return true
      } finally {
        follows = false
      }
    },
    close(keys, at) {
      if (!o.allowed()) return Promise.resolve(WHY.access)
      const made = line.then(async () => {
        const h = o.mac ? run() : keep(true)
        const s = h ? await shut(h, `${keys} ${at ?? ''}`) : { no: 'helper', why: 'this build has none, or it does not start' }
        if (o.mac) h?.end()
        if (s.ok) return null
        log.info('[keys]', `the box a shortcut led to was not closed: ${s.why ?? s.no ?? 'no reason'}`)
        return WHY.open
      })
      line = made.catch(() => {})
      return made
    },
  }
}

/** For so long "quit" closes the box a shortcut of their words led to: an app that is asked aloud answers there, and nobody here hears when it is closed by hand. */
export const THEIRS_MS = 10 * 60_000
interface Window { at(): number | null; does(what: 'close' | 'read' | 'copy'): string | null }
/** The window of an answer as voice knows it, Mayorly's own or else the box of another app that was typed into last. */
export function windowsOf<A extends Window>(own: A, p: Pick<Presser, 'press' | 'close'> & Partial<Pick<Presser, 'follow'>>, o: { say(text: string): void; now?(): number }) {
  const now = o.now ?? Date.now
  let theirs: { t: Pick<VoiceTrigger, 'keys' | 'at'>; at: number } | null = null
  return {
    /** One of the person's AIs in its own window (shared/ai/round.ts): opened, or as it is, and the question typed there and sent. */
    async reach(a: Asker, words: string) {
      const app = KNOWN[a.id]?.app
      const not = await p.press(a.keys ?? '', a.at, words, true, app ? { app, ...(a.keys ? {} : { open: () => openApp(app) }) } : undefined)
      // Esc closes what a shortcut brought up, and is nothing to an app's own window.
      if (!not && a.keys) theirs = { t: { keys: a.keys, at: a.at }, at: now() }
      return not
    },
    answers: {
      ...own,
      at: () => own.at() ?? (theirs && now() - theirs.at < THEIRS_MS ? theirs.at : null),
      does(what: 'close' | 'read' | 'copy') {
        if (own.at() !== null || !theirs) return own.does(what)
        if (what !== 'close') return 'That answer is in the other app: Mayorly cannot see it'
        const { t } = theirs
        theirs = null
        void p.close(t.keys, t.at).then((not) => not && o.say(not))
        return null
      },
    },
    async press(t: VoiceTrigger, words: string) {
      const not = await p.press(t.keys, t.at, t.does === 'type' ? words : undefined, t.enter)
      if (!not && t.does === 'type' && words) theirs = { t, at: now() }
      // The words alone, with nothing to ask: as if they had pressed it.
      if (!not && t.does === 'type' && !words && t.cursor !== false) void p.follow?.(t.keys, t.at)
      return not
    },
  }
}
