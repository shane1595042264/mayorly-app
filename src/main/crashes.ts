import { readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { crashReport, crashText, goneReport, readReport, sameCrash, type Build, type CrashConsent, type CrashPlatform, type CrashReport, type CrashWord } from '../shared/crash'
import { log, type Fault } from './log'

// Crash reports of this computer: those that happened while nobody had been asked, or with no network, kept beside the
// save (crashes.json), and the sending. What is in one is shared/crash.ts's to say. Nothing goes out without a yes: the
// first time something breaks the person is asked, with the report in front of them, and what they say is a setting of
// this computer (settings.crashReports). One report a crash a day and a few a day in all: whoever reads them counts
// computers, not how often one of them fell over.

/** Kept at most: with no yes and no network they would pile up. The oldest gives way. */
const KEEP = 8
const DAY_MS = 86_400_000
/** What nobody said yes to goes after this long. */
const KEEP_MS = 14 * DAY_MS
/** Sent by itself in a day, at most. */
const A_DAY = 5
/** After "This once" the next question waits this long. */
const ASK_AGAIN_MS = 7 * DAY_MS
/** After it happened: several in a row are one, and nothing of ours goes off in the middle of it. */
const SOON_MS = 5_000
/** After a launch, which has enough to do. */
const FIRST_MS = 60_000
/** With no network, or no good moment to ask. */
const AGAIN_MS = 15 * 60_000
const SEND_MS = 10_000

interface Waiting {
  report: CrashReport
  at: number
  /** Worth a question by itself: somebody saw it. */
  ask: boolean
  /** Said yes to, this one. */
  yes?: boolean
}
interface Kept { waiting: Waiting[]; sent: { report: CrashReport; at: number }[]; askedAt: number }

export type CrashAnswer = 'always' | 'once' | 'no'

export interface CrashesDeps {
  file: string
  build: Build
  platform: CrashPlatform
  /** The server's address. '' where there is none, or this is no installed app: then nothing is kept and nobody is asked. */
  api: string
  consent(): CrashConsent
  setConsent(c: 'always' | 'never'): void
  /** Puts the question to the person; null when now is no moment for it. */
  ask(r: CrashReport): Promise<CrashAnswer | null>
}

export interface Crashes {
  /** Something fell over in the shell (log.ts). */
  heard(f: Fault): void
  /** One that a page made of its own error. `send`: the person pressed Send a report, which is a yes to this one. */
  crashed(raw: unknown, send?: boolean): Promise<CrashWord>
  /** At launch, and whenever the setting is changed. */
  look(): Promise<void>
  start(): void
}

/** The question. All a report holds stands in it, so that a yes is to what is read there. */
export function crashQuestion(r: CrashReport) {
  return {
    type: 'question' as const,
    message: 'Something in Mayorly broke. Send a report of it?',
    detail: `Mayorly goes on, and your tasks are as you left them. A report says where in the code it was, so that it can be mended. It has no titles, no names and no folders in it, and does not say who sent it. This is all of it:\n\n${crashText(r)}\n\nYou can change your answer in Settings.`,
    buttons: ['Always', 'This once', 'No'],
    defaultId: 1,
    cancelId: 2,
    noLink: true,
  }
}
export const CRASH_ANSWERS: readonly CrashAnswer[] = ['always', 'once', 'no']

const camel = (s: string) => s.split(/[^a-z]+/i).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join('')
/** Ended by the person, by the system for room, or by us: nothing in our code to look at. */
const NO_FAULT = ['clean-exit', 'killed', 'memory-eviction']

/** What the shell heard as a report, and whether somebody saw it; null for what is nobody's fault. */
export function faultReport(f: Fault, build: Build, platform: CrashPlatform): { report: CrashReport; ask: boolean } | null {
  if (f.kind === 'error') {
    const report = crashReport(f.error, build, platform)
    // Something thrown that was no error: there is nothing to go by.
    return report.stack ? { report, ask: f.down } : null
  }
  if (f.kind === 'hung') return { report: goneReport('PageHung', `page.${f.page}`, build, platform), ask: true }
  if (NO_FAULT.includes(f.reason)) return null
  if (f.kind === 'page') return { report: goneReport(`Page${camel(f.reason)}`, `page.${f.page}`, build, platform), ask: true }
  // The graphics process and the helpers come back by themselves, and nobody saw a thing.
  return { report: goneReport(`${camel(f.type)}${camel(f.reason)}`, 'shell.child', build, platform), ask: false }
}

function read(file: string): Kept {
  const none: Kept = { waiting: [], sent: [], askedAt: 0 }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as Partial<Record<keyof Kept, unknown>>
    const list = (v: unknown) => (Array.isArray(v) ? v : []).flatMap((x: Record<string, unknown> | null) => {
      const report = readReport(x?.report)
      return report && typeof x?.at === 'number' ? [{ report, at: x.at, ask: x.ask === true, ...(x.yes === true ? { yes: true } : {}) }] : []
    })
    return { waiting: list(raw?.waiting).slice(-KEEP), sent: list(raw?.sent).map(({ report, at }) => ({ report, at })), askedAt: typeof raw?.askedAt === 'number' ? raw.askedAt : 0 }
  } catch {
    return none
  }
}

export function makeCrashes(d: CrashesDeps): Crashes {
  const on = !!d.api
  const kept = on ? read(d.file) : { waiting: [], sent: [], askedAt: 0 }
  let timer: NodeJS.Timeout | null = null
  let due = 0
  let busy: Promise<void> | null = null

  const save = () => {
    try {
      if (!kept.waiting.length && !kept.sent.length && !kept.askedAt) return rmSync(d.file, { force: true })
      writeFileSync(`${d.file}.tmp`, JSON.stringify(kept))
      renameSync(`${d.file}.tmp`, d.file)
    } catch (err) {
      log.warn('[crash]', 'could not keep a report:', err)
    }
  }
  const later = (ms: number) => {
    const at = Date.now() + ms
    if (timer && due <= at) return
    if (timer) clearTimeout(timer)
    due = at
    timer = setTimeout(() => {
      timer = null
      void look()
    }, ms)
    timer.unref?.()
  }
  const tidy = () => {
    const now = Date.now()
    // A clock set back leaves none of them in the future for good.
    const within = (ms: number) => (x: { at: number }) => now - x.at < ms && x.at <= now
    kept.sent = kept.sent.filter(within(DAY_MS))
    kept.waiting = kept.waiting.filter((w) => within(KEEP_MS)(w) && (w.yes || d.consent() !== 'never'))
  }

  /** Whether it is dealt with: taken by the server, or refused for good. */
  async function post(r: CrashReport): Promise<boolean> {
    try {
      const res = await fetch(`${d.api}/crash`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(r), signal: AbortSignal.timeout(SEND_MS) })
      if (!res.ok) log.warn('[crash]', `the server answered ${res.status}`)
      // Too many for now, or something wrong over there: another time. Anything else it would say again.
      return res.ok || (res.status !== 429 && res.status < 500)
    } catch {
      return false
    }
  }

  /** Sends what may go. False when the network or the server has something against it for now. */
  async function send(): Promise<boolean> {
    for (const w of [...kept.waiting]) {
      if (!w.yes && (d.consent() !== 'always' || kept.sent.length >= A_DAY)) continue
      if (!(await post(w.report))) return false
      kept.waiting = kept.waiting.filter((x) => x !== w)
      kept.sent.push({ report: w.report, at: Date.now() })
      log.info('[crash]', `a report went out: ${w.report.name}`)
      save()
    }
    return true
  }

  async function step(): Promise<void> {
    tidy()
    if (d.consent() === 'ask' && Date.now() - kept.askedAt >= ASK_AGAIN_MS) {
      // The latest is the one they saw.
      const one = kept.waiting.filter((w) => w.ask && !w.yes).at(-1)
      const said = one ? await d.ask(one.report) : null
      if (said) {
        log.info('[crash]', `asked whether a report may go out: ${said}`)
        kept.askedAt = Date.now()
        if (said === 'once') one!.yes = true
        else d.setConsent(said === 'always' ? 'always' : 'never')
        tidy()
      }
    }
    await send()
    save()
    if (kept.waiting.length) later(AGAIN_MS)
  }

  async function look(): Promise<void> {
    if (!on) return
    await (busy ??= step().catch((err) => log.warn('[crash]', err)).finally(() => (busy = null)))
  }

  /** Kept, unless the same one was within a day. */
  function keep(report: CrashReport, ask: boolean, yes = false): Waiting | null {
    tidy()
    const same = kept.waiting.find((w) => sameCrash(w.report, report))
    if (same) {
      same.ask ||= ask
      if (yes) same.yes = true
      return same
    }
    if (kept.sent.some((s) => sameCrash(s.report, report))) return null
    const w: Waiting = { report, at: Date.now(), ask, ...(yes ? { yes } : {}) }
    kept.waiting = [...kept.waiting, w].slice(-KEEP)
    return w
  }

  function add(report: CrashReport, ask: boolean, soon: number): CrashWord {
    if (!on || d.consent() === 'never') return 'off'
    keep(report, ask)
    save()
    later(soon)
    return d.consent() === 'always' ? 'sent' : 'waits'
  }

  return {
    heard(f) {
      const r = faultReport(f, d.build, d.platform)
      if (r) add(r.report, r.ask, SOON_MS)
    },
    async crashed(raw, byHand = false) {
      const report = readReport(raw)
      if (!report || !on) return 'off'
      // The page has a card up that offers to send it. Only when nobody did is there a question later.
      if (!byHand) return add(report, true, d.consent() === 'always' ? SOON_MS : AGAIN_MS)
      const w = keep(report, true, true)
      // The very same went out within the day.
      if (!w) return 'sent'
      // They have had their say for now.
      kept.askedAt = Date.now()
      save()
      await look()
      if (kept.waiting.includes(w)) await look()
      return kept.waiting.includes(w) ? 'waits' : 'sent'
    },
    look,
    start: () => later(FIRST_MS),
  }
}
