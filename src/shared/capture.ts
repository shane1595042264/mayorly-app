import { asMeant, asWritten, brief, filledSaid, fillsNow, isPhone, tagsOf, choreNamed, choresOf, choreTitle, choreToday, LEDGER_CAP, placeInShelf, prefixClerk, type Action, type Chore, type ClerkSettings, type Entry, type FileRef, type Filing, type MayorlyState, dueText, keptOf, readLine, titleSaid, usualLength, hourCycle, workedOn } from '@core/index'
import type { ClerkNotice } from './bridge'
import { TRAY_BATCH, type AiClerk, type EventAsk, type FileOptions, type TrayFiling } from './ai/service'
import { ProviderError, shareUp } from './ai/providers'
import { DEFAULT_THRESHOLD } from './ai/tuning'
import { precedents } from './ai/precedent'
import { GLYPH_NAMES } from './glyph-names'
import { filedText, oftenText } from './chores'
import { distinctTheme } from './themes'
import { zonedEpoch } from './windows'

// Capturing a line, on any platform: the clerk files it first when there is a working key, then
// the reducer takes it with that filing; without a key it is filed by its prefix. Captured and
// started, it lands at once and the clerk moves it afterwards. What the clerk is doing is said
// through `say`, which the desktop shows on the pet and the phone in its capture sheet.

/** What capture needs from the engine that owns the state. */
export interface CaptureEngine {
  readonly state: MayorlyState
  /** A person did this here (claims the desk). */
  act(action: Action): unknown
  /** The app does this on its own. */
  dispatch(action: Action): unknown
}

/** When a line the clerk could not reach a model for is tried again: soon, then less often. */
export const RETRY_AFTER_MS = [30_000, 2 * 60_000, 10 * 60_000, 30 * 60_000, 2 * 60 * 60_000]

/** How long another computer has to fill in a task of its own before this one does. */
const ITS_OWN_MS = 40_000

/** A ledger the clerk started is left a day to collect entries before it may be folded away. */
export const FOLD_AFTER_MS = 24 * 3_600_000

/** A line the clerk read as something for the calendar, on a day, with no time said. */
export interface TimeAsk extends EventAsk {
  /** The line as typed. */
  text: string
  /** The event's name. */
  title: string
  /** Words of it that are meant as they are written. */
  asIs?: string[]
}

export interface CaptureHooks {
  /** A line for the calendar with no time said: the platform asks for the time. Without this, the line waits in the tray. */
  askTime?: (ask: TimeAsk) => void
}

/** A time as the notices say it, in the calendar's zone: Tue, Dec 22, 3:00 PM. */
export function whenLabel(t: number, tz: string): string {
  return new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hourCycle: hourCycle() }).format(t)
}

/** A day as the notices say it: Tue, Dec 22. */
export function dayLabel(day: string, tz: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return day
  return new Intl.DateTimeFormat('en-US', { timeZone: tz || undefined, weekday: 'short', month: 'short', day: 'numeric' }).format(zonedEpoch(tz, Number(m[1]), Number(m[2]), Number(m[3]), 12 * 60))
}

/** Where the clerk put one line: "to Legal", "on the couch", "on the calendar, Tue, Dec 22, 3:00 PM". */
interface Moved {
  title: string
  to: string
}

// The clerk may also start a ledger for a line no ledger fits, and fold a ledger it started into
// another that covers the same ground (settings.clerk). Both wait for it to be sure enough: the
// user's level, else the one tuned by trial for its model (ai/tuning.ts). A ledger a person wrote
// or edited is never folded, renamed or removed; the reducer refuses it too.

/** The chores a prompt is told of: they show the clerk what is one here, and how often. */
const CHORES_TOLD = 20

/** What came into the tray between the two: open, in no ledger, and not here before. */
export const arrivedLines = (before: MayorlyState, after: MayorlyState): string[] => {
  if (before.entries === after.entries) return []
  const had = new Set(before.entries.map((e) => e.id))
  return after.entries.filter((e) => e.ledgerId === null && e.doneAt === null && !had.has(e.id)).map((e) => e.id)
}

/** What was put into a ledger between the two, open and with nothing filled in yet. Not what came as a list from elsewhere, off a recipe, as the next of a series or from a guest. */
export const filedSince = (before: MayorlyState, after: MayorlyState): string[] => {
  if (before.entries === after.entries) return []
  const had = new Set(before.entries.map((e) => e.id))
  return after.entries.filter((e) => e.ledgerId !== null && e.doneAt === null && !had.has(e.id) && !e.clerkFiled && !e.filled && !e.by && !/^(import|recipe|again):/.test(e.id)).map((e) => e.id)
}

/** The day the clerk read in a line, for the entry it is filed as; the reducer takes it only where there is none. */
const dayFrom = (f: { due?: number | null; notBefore?: number | null }) => ({ ...(f.due ? { due: f.due } : {}), ...(f.notBefore ? { notBefore: f.notBefore } : {}) })

export function makeCapture(engine: CaptureEngine, clerk: AiClerk, say: (n: ClerkNotice) => void, hooks: CaptureHooks = {}) {
  const short = (t: string) => (t.length > 36 ? `${t.slice(0, 35)}…` : t)
  const tz = () => engine.state.settings?.calendar?.tz ?? ''
  const morning = () => engine.state.settings?.reminders?.morningMin ?? 9 * 60
  /** What the clerk filled in of it, after where it went: ", p2, #phone". */
  const alsoSaid = (e: Entry | undefined) => ((said) => (said ? `, ${said}` : ''))(e ? filledSaid(engine.state, e) : '')
  const dueSaid = (e: Entry | undefined) => (e?.due ? `, due ${dueText(e.due, Date.now(), tz()).text}` : '')
  /** Up to three moves by name, then how many more: 'a' to Legal; 'b' on the couch. */
  const listed = (moved: Moved[]) => `${moved.slice(0, 3).map((m) => `'${short(m.title)}' ${m.to}`).join('; ')}${moved.length > 3 ? `; and ${moved.length - 3} more` : ''}`
  const rules = () => engine.state.houseRules.map((r) => r.text)
  const own = (): Pick<ClerkSettings, 'createLedgers' | 'consolidate' | 'minConfidence'> & Partial<ClerkSettings> => engine.state.settings?.clerk ?? { createLedgers: false, consolidate: false, minConfidence: null }
  /** How sure the clerk must be to start or fold a ledger. */
  const bar = () => own().minConfidence ?? clerk.tuned()?.threshold ?? DEFAULT_THRESHOLD
  /** `task`: it is a task and can be nothing else (`onlyTask`), so the calendar and the chores are not asked about. */
  const opts = (lines: string[] = [], task = false, asIs: string[] = []) => {
    const cal = engine.state.settings?.calendar
    const read = lines.map((l) => ({ line: l, ...readLine(l, engine.state.ledgers, Date.now(), tz(), morning(), asIs) }))
    // Its day is meant as it is written: then it is no event either, and nobody looks for another one.
    const meant = lines.length === 1 && keptOf(lines[0], asIs, engine.state.ledgers, Date.now(), tz(), morning()).day
    const usual = new Map(cal ? read.flatMap((r) => { const u = r.estimateMin === null ? usualLength(engine.state, r.title) : null; return u ? [[r.line, u] as const] : [] }) : [])
    return {
      newLedgers: own().createLedgers && engine.state.ledgers.length < LEDGER_CAP,
      sessions: cal ? { min: cal.sessionMin, max: cal.sessionMax } : undefined,
      precedents: precedents(lines, engine.state.entries, engine.state.ledgers),
      // What the clerk reads "tomorrow at 3" by: a line at a set time goes on the calendar.
      // One that comes back is no single event: it is a task on its days. And an alarm is a task that rings.
      calendar: task || meant || read.some((r) => r.repeat || r.alarm) ? undefined : { now: Date.now(), tz: tz() },
      // The day of a line is asked only where nothing here could read one.
      days: cal && !meant && read.some((r) => !r.said) ? { now: Date.now(), tz: tz() } : undefined,
      usual,
      fill: fills(),
      chores: task ? undefined : cal && { today: choreToday(engine.state, Date.now()), list: chores().slice(-CHORES_TOLD).map((c) => `${c.title}: ${oftenText(c)}`) },
    }
  }
  /** What neither an event nor a chore can hold: pictures and files, an alarm or a place it rings at, and time somebody has spent on it. Read as one of those all the same, it would wait in the tray for good. */
  const onlyTask = (e: Entry) => !!e.files?.length || !!e.alarm || !!e.place || workedOn(engine.state, e.id)
  const fills = (): FileOptions['fill'] => ((what) => (what.length ? { what, tags: tagsOf(engine.state).map((t) => t.tag) } : undefined))(fillsNow(own()))
  const chores = (): Chore[] => (engine.state.chores ? choresOf(engine.state) : [])
  const choreCalled = (title: string) => choreNamed(chores(), choreTitle(title))
  /** Said of a line that is a chore, new on the list or on it before. */
  const choreSaid = (title: string, had: boolean) => ((c) => `'${short(c?.title ?? title)}' ${had ? `is a chore already${c?.repeat ? `: ${oftenText(c)}` : ''}` : c ? filedText(c) : 'is a chore'}`)(choreCalled(title))
  const pct = (n: number) => `${Math.round(n * 100)}%`

  /**
   * The ledger a proposal lands in: one of that name if there is one (an earlier line in the same
   * sweep may have started it), else a new one when the clerk is sure enough and the shelf has room.
   * Null leaves the line in the closest ledger the clerk named.
   */
  const adopt = async (p: NonNullable<Filing['newLedger']>, model: string): Promise<string | null> => {
    const same = () => engine.state.ledgers.find((l) => l.name.toLowerCase() === p.name.toLowerCase())
    const found = same()
    if (found) return found.id
    if (!opts().newLedgers || p.confidence < bar()) return null
    const worn = engine.state.ledgers.map((l) => l.glyph)
    const picked = await clerk.pickGlyph(p.name, p.criterion, GLYPH_NAMES, worn).catch(() => null)
    const glyph = picked && GLYPH_NAMES.includes(picked) ? picked : 'folder'
    // Another line may have started it while the glyph was being picked.
    const raced = same()
    if (raced) return raced.id
    if (engine.state.ledgers.length >= LEDGER_CAP) return null
    const before = new Set(engine.state.ledgers.map((l) => l.id))
    engine.dispatch({ type: 'ledger/create', name: p.name, criterion: p.criterion, glyph, theme: distinctTheme(engine.state.ledgers.map((l) => l.theme)), byClerk: true, log: `(clerk, ${model}, ${pct(p.confidence)} sure)` })
    const made = engine.state.ledgers.find((l) => !before.has(l.id))
    if (made) say({ phase: 'done', text: `Clerk started a ledger: ${made.name}` })
    return made?.id ?? null
  }
  /** A filing that proposed a ledger, pointed at the ledger it now has, or left as it was. */
  const settle = async <F extends { ledgerId: string | null; newLedger?: Filing['newLedger']; model?: string; log: string; confidence?: 'sure' | 'unsure' }>(f: F, title: string): Promise<F> => {
    if (!f.newLedger) return f
    const model = f.model ?? 'model'
    const id = await adopt(f.newLedger, model)
    const ledger = id ? engine.state.ledgers.find((l) => l.id === id) : null
    if (!ledger) return f
    const quoted = `'${brief(title)}'`
    return { ...f, ledgerId: ledger.id, confidence: 'sure', log: `filed ${quoted} -> ${ledger.code} (clerk, ${model}, in the ledger it started)` }
  }
  /**
   * Tray entries read by the clerk, a batch at a time and two at once, each carried out as it lands: what was filed stays
   * filed whatever becomes of the rest. A batch nobody answers is left where it is, and after two in a row no other is
   * begun, since every model has been asked by then. `landed` hears how many are through.
   */
  const readTray = async (tray: Entry[], landed?: (through: number) => void) => {
    // What comes back is read by itself, since the calendar is no place for it, and so is what can only be a task.
    const batches = [tray.filter(onlyTask), tray.filter((e) => e.repeat && !onlyTask(e)), tray.filter((e) => !e.repeat && !onlyTask(e))].flatMap((l) => Array.from({ length: Math.ceil(l.length / TRAY_BATCH) }, (_, i) => l.slice(i * TRAY_BATCH, (i + 1) * TRAY_BATCH)))
    const out = { moved: [] as Moved[], waiting: [] as Moved[], answered: 0, unsure: 0, unread: [] as string[], error: null as unknown }
    let [next, misses, through] = [0, 0, 0]
    const hand = async () => {
      while (next < batches.length && misses < 2) {
        const batch = batches[next++]
        // One that was filed or cleared by hand meanwhile has its answer.
        const open = batch.filter((e) => engine.state.entries.some((x) => x.id === e.id && x.ledgerId === null && x.doneAt === null))
        if (open.length) {
          let filed: Awaited<ReturnType<typeof clerk.fileMany>>
          try {
            const said = open.map((e) => ({ id: e.id, title: titleSaid(e, Date.now(), tz()) }))
            filed = await clerk.fileMany(said, engine.state.ledgers, rules(), opts(said.map((x) => x.title), onlyTask(open[0])))
          } catch (err) {
            misses++
            out.error = err
            out.unread.push(...open.map((e) => e.id))
            continue
          }
          misses = 0
          const { moved, waiting } = await apply(filed)
          out.moved.push(...moved)
          out.waiting.push(...waiting)
          out.answered += filed.size
          out.unsure += [...filed.values()].filter((f) => f.confidence === 'unsure' && !f.eventAsk).length
        }
        through += batch.length
        landed?.(through)
      }
    }
    await Promise.all([hand(), hand()])
    out.unread.push(...batches.slice(next).flat().map((e) => e.id))
    return out
  }

  // Everything still in the tray goes to the clerk; what fits a ledger moves. Asked for (Sort the
  // tray), it says how far it is and what it did either way. On its own (after a capture, at launch,
  // a key added) it is quiet, takes one batch, and speaks only when it moved something; after a
  // capture it speaks after the line's own word, which it never hides, and leaves that line to the
  // clerk's answer for it.
  let sweeping = false
  /** When each entry was last read, by the count of quiet sweeps: a big tray is gone through in turn, never the same twenty again. */
  const looked = new Map<string, number>()
  let sweeps = 0
  const sweepTray = async (after?: { quiet: true; said?: string; skip?: string }) => {
    if (sweeping) return
    const quiet = after?.quiet === true
    const there = clerk.enabled()
    if (!there && !quiet) return say({ phase: 'done', text: clerk.waitsFor('clerk') ?? 'Nobody to sort the tray yet: sign in to Claude or ChatGPT on a computer, on the AI tab' })
    const all = engine.state.entries.filter((e) => e.ledgerId === null && e.doneAt === null && e.id !== after?.skip)
    if (all.length === 0) {
      if (!quiet) say({ phase: 'done', text: 'The tray is empty' })
      return
    }
    const tray = quiet && all.length > TRAY_BATCH ? [...all].sort((a, b) => (looked.get(a.id) ?? 0) - (looked.get(b.id) ?? 0)).slice(0, TRAY_BATCH) : all
    // As Mayorly starts nobody has looked yet which plans answer: these are read once one does (`readerBack`).
    if (!there) return tray.forEach((e) => missed.add(e.id))
    sweeps++
    for (const e of tray) looked.set(e.id, sweeps)
    sweeping = true
    try {
      const many = `${tray.length} ${tray.length === 1 ? 'entry' : 'entries'}`
      if (!quiet) say({ phase: 'working', text: `Clerk is sorting the tray, ${many}` })
      const { moved, waiting, answered, unsure, unread, error } = await readTray(tray, (through) => {
        if (!quiet && through < tray.length) say({ phase: 'working', text: `Clerk is sorting the tray, ${through} of ${many}` })
      })
      if (unread.length) console.warn(`[clerk] could not sort ${unread.length} of ${many} in the tray:`, error instanceof Error ? error.message : String(error))
      const waits = waiting.length ? `. Waiting for a time: ${listed(waiting)}` : ''
      if (quiet) {
        if (!moved.length && !waiting.length) return
        const what = moved.length ? listed(moved) : 'nothing moved'
        say({ phase: 'done', text: after.said ? `${after.said}. From the tray: ${what}${waits}` : `Clerk filed ${moved.length} from the tray: ${what}${waits}` })
        return
      }
      if (unread.length === tray.length) return say({ phase: 'done', text: `${shareUp(error) ?? 'The clerk could not reach its model.'} The tray stays as it is.` })
      const rest = unread.length ? `. It could not reach its model for ${unread.length}, which ${unread.length === 1 ? 'stays' : 'stay'} in the tray` : ''
      say({ phase: 'done', text: `${answered === 0 ? 'The clerk could not read the tray this time' : moved.length === 0 ? `The clerk left the tray as it is${waits}` : `Clerk filed ${moved.length} of ${tray.length} from the tray${unsure ? `, ${unsure} with a question mark` : ''}: ${listed(moved)}${waits}`}${rest}` })
    } finally {
      sweeping = false
    }
  }
  /** The clerk's answers for tray entries, carried out: where each went, and which wait for a time. */
  const apply = async (filed: Map<string, TrayFiling>): Promise<{ moved: Moved[]; waiting: Moved[] }> => {
    const moved: Moved[] = []
    const waiting: Moved[] = []
    for (const [id, raw] of filed) {
      missed.delete(id)
      const title = engine.state.entries.find((e) => e.id === id)?.title ?? ''
      const f = await settle(raw, title)
      // The line may have been filed by hand or cleared while a ledger was being started.
      const now = engine.state.entries.find((e) => e.id === id)
      if (!now || now.ledgerId !== null || now.doneAt !== null) continue
      // For the calendar with no time: it stays in the tray, never filed into a ledger meanwhile.
      if (f.eventAsk) {
        waiting.push({ title, to: `on ${dayLabel(f.eventAsk.day, tz())}` })
        continue
      }
      if (f.event) {
        engine.dispatch({ type: 'entry/toEvent', id, start: f.event.start, end: f.event.end, title: f.title, log: f.log })
        // The reducer keeps as a task a line someone started meanwhile.
        if (!engine.state.entries.some((e) => e.id === id)) moved.push({ title: f.title ?? title, to: `on the calendar, ${whenLabel(f.event.start, tz())}` })
        continue
      }
      if (f.leisure) {
        engine.dispatch({ type: 'entry/toLeisure', id, log: f.log })
        moved.push({ title, to: 'on the couch' })
        continue
      }
      if (f.chore) {
        const name = f.title ?? title
        engine.dispatch({ type: 'entry/toChore', id, title: name, ...f.chore, byClerk: true, log: f.log })
        const c = choreCalled(name)
        // A line somebody worked on meanwhile is still a task, and so is one the full list has no room for.
        if (c && !engine.state.entries.some((e) => e.id === id)) moved.push({ title: c.title, to: `to the chores${c.repeat ? `, ${oftenText(c)}` : ''}` })
        continue
      }
      engine.dispatch({ type: 'entry/file', id, ledgerId: f.ledgerId, estimateMin: f.estimateMin, log: f.log, model: f.model, confidence: f.confidence, sessionMin: f.sessionMin, ...dayFrom(f), ...(f.fill ? { fill: f.fill } : {}) })
      const ledger = engine.state.ledgers.find((l) => l.id === engine.state.entries.find((x) => x.id === id)?.ledgerId)
      if (ledger) moved.push({ title, to: `to ${ledger.name}${f.confidence === 'unsure' ? ', best guess' : ''}${alsoSaid(engine.state.entries.find((x) => x.id === id))}` })
    }
    return { moved, waiting }
  }

  // Lines that landed in the tray because the clerk could not reach any model (a provider busy or
  // down) get another try later, while they are still in the tray: a person who files one by hand
  // meanwhile has answered it. Only these; an entry put in the tray on purpose is left alone.
  const missed = new Set<string>()
  let retryTimer: ReturnType<typeof setTimeout> | null = null
  let retryStep = 0
  const scheduleRetry = () => {
    if (retryTimer) return
    retryTimer = setTimeout(() => {
      retryTimer = null
      void retryMissed()
    }, RETRY_AFTER_MS[Math.min(retryStep++, RETRY_AFTER_MS.length - 1)])
  }
  const retryMissed = async () => {
    const waiting = engine.state.entries.filter((e) => missed.has(e.id) && e.ledgerId === null && e.doneAt === null)
    for (const id of [...missed]) if (!waiting.some((e) => e.id === id)) missed.delete(id)
    if (waiting.length === 0 || !clerk.enabled()) return
    if (sweeping) return scheduleRetry()
    sweeping = true
    try {
      const done = await readTray(waiting)
      // Said by name, as a captured line is: where each one went once the model answered.
      if (done.moved.length === 1 && done.waiting.length === 0) say({ phase: 'done', text: `'${short(done.moved[0].title)}' went ${done.moved[0].to}` })
      else if (done.moved.length || done.waiting.length) say({ phase: 'done', text: `The clerk filed what waited in the tray: ${done.moved.length ? listed(done.moved) : 'nothing moved'}${done.waiting.length ? `. Waiting for a time: ${listed(done.waiting)}` : ''}` })
      // Where the model answered, whatever it left in the tray is its answer, not a missed call. What came in meanwhile waits its turn.
      for (const e of waiting) if (!done.unread.includes(e.id)) missed.delete(e.id)
      if (done.unread.length < waiting.length) retryStep = 0
      if (done.unread.length) {
        console.warn(`[clerk] still cannot file ${done.unread.length} in the tray:`, done.error instanceof Error ? done.error.message : String(done.error))
        scheduleRetry()
      }
    } finally {
      sweeping = false
    }
  }
  const missedCall = (id: string | undefined) => {
    if (!id) return
    missed.add(id)
    retryStep = 0
    scheduleRetry()
  }
  // A captured line goes to the clerk first, when there is one, then to the reducer with its
  // filing. The capture window, a mayorly:// link and anything else that captures come through here.
  // Captured and started (Cmd+Enter): the line lands by prefix and goes on the desk at once; the
  // clerk reads it afterwards and, if it names another ledger, the entry and the desk move there.
  // One said to Siri lands the same way when the clerk is slow, and is moved when it answers.
  /** `asTask`: asks again about one that can be no chore and no event by then. */
  const fileLater = async (e: Entry, asked: ReturnType<typeof file>, asTask: () => ReturnType<typeof file>) => {
    let filing: Awaited<typeof asked>
    const now = () => engine.state.entries.find((x) => x.id === e.id && x.doneAt === null)
    try {
      filing = await asked
      if ((filing?.chore || filing?.event || filing?.eventAsk) && now() && onlyTask(now()!)) filing = await asTask()
    } catch (err) {
      console.warn('[clerk] could not file:', err instanceof Error ? err.message : String(err))
      // A line started from the tray waits there for the clerk's next try, like a captured one.
      const tray = now()?.ledgerId === null
      say({ phase: 'done', text: `${shareUp(err) ?? 'The clerk could not reach its model.'} '${short(e.title)}' stays where it is${tray ? '; it will try again' : ''}.` })
      if (tray) missedCall(e.id)
      return
    }
    if (!now()) return say({ phase: 'done', text: `'${short(e.title)}' is off the list already` })
    const started = engine.state.desk?.block?.entryId === e.id
    if (filing?.leisure) {
      engine.dispatch({ type: 'entry/toLeisure', id: e.id, log: filing.log, start: started })
      say({ phase: 'done', text: `'${short(e.title)}' is entertainment: on the couch${started ? '' : ' list'}` })
      return
    }
    if (filing?.event) {
      // The reducer keeps as a task one somebody started: the desk's time stays with a task.
      engine.dispatch({ type: 'entry/toEvent', id: e.id, start: filing.event.start, end: filing.event.end, title: filing.title, log: filing.log })
      const when = whenLabel(filing.event.start, tz())
      say({ phase: 'done', text: now() ? `'${short(e.title)}' reads as something for the calendar, ${when}. You started it, so it stays a task` : `'${short(filing.title)}' is on the calendar, ${when}` })
      return
    }
    if (filing?.chore) {
      const had = !!choreCalled(filing.title)
      engine.dispatch({ type: 'entry/toChore', id: e.id, title: filing.title, ...filing.chore, byClerk: true, log: filing.log })
      say({ phase: 'done', text: now() ? `'${short(e.title)}' reads as a chore. ${started ? 'You started it, so it' : 'It'} stays a task` : choreSaid(filing.title, had) })
      return
    }
    if (filing?.eventAsk) {
      const day = dayLabel(filing.eventAsk.day, tz())
      say({ phase: 'done', text: started ? `'${short(e.title)}' reads as something for the calendar on ${day}. You started it, so it stays a task` : noTime(filing.title, day, now()) })
      return
    }
    // Not one that somebody filed by hand meanwhile. Its day comes to it wherever it is, unless it has one by now.
    const elsewhere = !!filing?.ledgerId && filing.ledgerId !== e.ledgerId && now()?.ledgerId === e.ledgerId
    if (filing && (elsewhere || filing.due || filing.notBefore || filing.fill)) {
      engine.dispatch({ type: 'entry/file', id: e.id, ledgerId: elsewhere ? filing.ledgerId : now()!.ledgerId, estimateMin: filing.estimateMin, log: filing.log, model: filing.model, confidence: filing.confidence, sessionMin: filing.sessionMin, ...dayFrom(filing), ...(filing.fill ? { fill: filing.fill } : {}) })
    }
    const ledger = engine.state.ledgers.find((l) => l.id === now()?.ledgerId)
    say({ phase: 'done', text: ledger ? `'${short(e.title)}' went to ${placeInShelf(engine.state, now()!)}${filing?.confidence === 'unsure' ? ', best guess' : ''}${alsoSaid(now())}${dueSaid(now())}` : `'${short(e.title)}' stays in the tray${dueSaid(now())}` })
  }
  /** The clerk's answer for a line, any ledger it proposed started. */
  const file = async (text: string, task = false, asIs: string[] = []) => {
    const filing = await clerk.fileEntry(text, engine.state.ledgers, rules(), opts([text], task, asIs))
    return filing && settle(asMeant(filing, text, asIs, engine.state.ledgers, Date.now(), tz(), morning()), filing.title)
  }
  /** Tasks somebody has just put into a ledger themselves: what else there is to say of each, filled in once the clerk answers. Nobody waits for it, and with nobody to ask nothing is said. */
  const fillNew = async (ids: string[]) => {
    const open = () => engine.state.entries.filter((e) => ids.includes(e.id) && e.ledgerId !== null && e.doneAt === null && !e.filled)
    const may = fills()
    if (!may || !clerk.enabled() || !open().length) return
    try {
      const asked = open().slice(0, TRAY_BATCH)
      const read = (e: Entry) => usualLength(engine.state, e.title, e.ledgerId)
      const usual = new Map(asked.flatMap((e) => { const u = read(e); return u ? [[e.title, u] as const] : [] }))
      const filled = await clerk.fillMany(asked.map((e) => ({ id: e.id, title: e.title, ledgerId: e.ledgerId! })), engine.state.ledgers, rules(), { fill: may, usual })
      const said: string[] = []
      for (const [id, { fill, log }] of filled) {
        const before = engine.state.entries.find((e) => e.id === id)
        engine.dispatch({ type: 'entry/fill', id, fill, log })
        const now = engine.state.entries.find((e) => e.id === id)
        if (now && now !== before && now.filled?.length) said.push(`'${short(now.title)}': ${filledSaid(engine.state, now)}`)
      }
      if (said.length) say({ phase: 'done', text: `Filled in ${said.slice(0, 2).join('; ')}${said.length > 2 ? `; and ${said.length - 2} more` : ''}` })
    } catch (err) {
      // It is a task as it was written, which is all that was asked for.
      console.warn('[clerk] could not fill in a task:', err instanceof Error ? err.message : String(err))
    }
  }
  const noTime = (title: string, day: string, e: Entry | undefined) => `'${short(title)}' is for the calendar on ${day}, with no time said: it waits ${e?.ledgerId ? 'in its ledger' : 'in the tray'}. Capture it again with a time to put it on the calendar.`
  /**
   * `landed`: told how to take the line back once it is in, as an entry, a couch item, a chore or an event. `within`: for a line
   * that was said to Siri. Nobody is at a sheet that could ask for a time, and she waits only so long: then the line is
   * in, by its prefix, and the clerk moves it when it answers. `more`: the day it is for where the line says none, and what it is
   * about, for its notes; `asIs`: words of it that are meant as they are written.
   */
  const captureLine = async (text: string, start = false, landed?: (undo: Action[]) => void, within?: number, more: { day?: string; notes?: string; files?: FileRef[]; asIs?: string[] } = {}) => {
    const asIs = more.asIs ?? []
    const kept = asWritten(asIs)
    const action: Action = { type: 'entry/capture', text, start, ...(more.day ? { day: more.day } : {}), ...(more.notes ? { notes: more.notes } : {}), ...(more.files?.length ? { files: more.files } : {}), ...(asIs.length ? { asIs } : {}) }
    const lands = (a: Action) => {
      const made = () => [...engine.state.entries.map((x) => ({ type: 'entry/delete' as const, id: x.id })), ...engine.state.leisure.map((x) => ({ type: 'leisure/delete' as const, id: x.id })), ...engine.state.calendar.events.map((x) => ({ type: 'calendar/event-delete' as const, id: x.id })), ...chores().map((x) => ({ type: 'chore/remove' as const, id: x.id }))]
      const had = new Set(landed && made().map((x) => x.id))
      const r = engine.act(a)
      landed?.(made().filter((x) => !had.has(x.id)))
      return r
    }
    // Named for the couch or the chores in so many words: there is nothing for the clerk to read.
    const named = ((f) => ({ ...f, title: kept.back(f.title) }))(prefixClerk.file(kept.hide(text), engine.state.ledgers))
    if (named.chore) {
      const had = new Set(chores().map((c) => c.id))
      const r = lands(action)
      const added = chores().find((c) => !had.has(c.id))
      const is = added ?? choreCalled(named.title)
      say({ phase: 'done', text: added ? `'${short(added.title)}' ${filedText(added)}` : more.files?.length ? `A chore holds no picture or file: '${short(named.title)}' is a task in the tray` : is ? choreSaid(is.title, true) : `The chore list is full: '${short(named.title)}' is in the tray` })
      return r
    }
    // Nor in one that names its ledger with a heading there: that is where it goes, as a task.
    if (named.sectionId) {
      const before = new Set(engine.state.entries.map((x) => x.id))
      const r = lands(action)
      const added = engine.state.entries.find((x) => !before.has(x.id))
      if (added) {
        say({ phase: 'done', text: `'${short(added.title)}' went to ${placeInShelf(engine.state, added)}${dueSaid(added)}` })
        void fillNew([added.id])
      }
      return r
    }
    if (!clerk.enabled() || named.leisure) return lands(action)
    if (start) {
      const before = new Set(engine.state.entries.map((x) => x.id))
      const r = lands(action)
      const added = engine.state.entries.find((x) => !before.has(x.id))
      if (added) {
        say({ phase: 'working', text: `Clerk is filing '${short(added.title)}'` })
        const asTask = () => file(text, true, asIs)
        void fileLater(added, asTask(), asTask)
      }
      return r
    }
    say({ phase: 'working', text: `Clerk is filing '${short(text.trim())}'` })
    const asked = file(text, !!more.files?.length, asIs)
    let filing: Awaited<typeof asked> = null
    try {
      const answer = await (within === undefined ? asked : Promise.race([asked, new Promise<'late'>((yes) => setTimeout(() => yes('late'), within))]))
      if (answer === 'late') {
        const before = new Set(engine.state.entries.map((x) => x.id))
        const r = lands(action)
        const added = engine.state.entries.find((x) => !before.has(x.id))
        if (added) void fileLater(added, asked, () => file(text, true, asIs))
        return r
      }
      filing = answer
    } catch (err) {
      // Mayorly's own AI has nothing left of this month, or Premium ended meanwhile: the line lands by its prefix, and the
      // person is told why.
      if (err instanceof ProviderError && err.status === 402) {
        say({ phase: 'done', text: err.message })
        return lands(action)
      }
      // The provider is down or busy: the line still lands, in the tray, and the clerk tries it again later.
      console.warn('[clerk] could not file:', err instanceof Error ? err.message : String(err))
      say({ phase: 'done', text: `The clerk could not reach its model. '${short(text.trim())}' is in the tray for now; it will try again.` })
      const before = new Set(engine.state.entries.map((x) => x.id))
      const r = lands(action)
      const added = engine.state.entries.find((x) => !before.has(x.id) && x.ledgerId === null)
      missedCall(added?.id)
      return r
    }
    // For the calendar, with no time said: asked where the platform can ask, else it waits in the tray.
    if (filing?.eventAsk) {
      const day = dayLabel(filing.eventAsk.day, tz())
      if (hooks.askTime && within === undefined) {
        hooks.askTime({ text: text.trim(), title: filing.title, ...filing.eventAsk, ...(asIs.length ? { asIs } : {}) })
        say({ phase: 'done', text: `'${short(filing.title)}' goes on the calendar on ${day}: what time?` })
        return
      }
      const before = new Set(engine.state.entries.map((x) => x.id))
      const r = lands(action)
      const added = engine.state.entries.find((x) => !before.has(x.id))
      say({ phase: 'done', text: noTime(filing.title, day, added) })
      return r
    }
    const before = new Set(engine.state.entries.map((x) => x.id))
    const had = !!filing?.chore && !!choreCalled(filing.title)
    const r = lands(filing ? { ...action, filing } : action)
    const added = engine.state.entries.find((x) => !before.has(x.id))
    const ledger = added?.ledgerId ? engine.state.ledgers.find((l) => l.id === added.ledgerId) : null
    const title = short(added?.title ?? filing?.title ?? text.trim())
    const event = filing?.event && !added ? engine.state.calendar.events.find((x) => x.start === filing.event!.start && x.title === filing.title.slice(0, 160)) : null
    const said = filing?.leisure ? `'${title}' is entertainment: on the couch list`
      : filing?.chore && !added ? choreSaid(filing.title, had)
      : event ? `'${title}' is on the calendar, ${whenLabel(event.start, tz())}`
      : `${ledger ? `'${title}' went to ${placeInShelf(engine.state, added!)}${filing?.confidence === 'unsure' ? ', best guess' : ''}` : `'${title}' stays in the tray`}${alsoSaid(added)}${dueSaid(added)}`
    say({ phase: 'done', text: said })
    void sweepTray({ quiet: true, said, skip: added?.id })
    return r
  }

  // Tidying the shelf: ledgers the clerk started that cover the same ground as another are folded
  // into it, entries and all. Run by the shell a while after launch and every few hours.
  let folding = false
  const consolidate = async () => {
    if (folding || !own().consolidate || !clerk.enabled()) return
    const at = Date.now()
    const movable = new Set(engine.state.ledgers.filter((l) => !l.handWritten && at - l.createdAt >= FOLD_AFTER_MS).map((l) => l.id))
    if (movable.size === 0) return
    folding = true
    try {
      const samples = new Map<string, string[]>()
      for (const e of [...engine.state.entries].reverse()) {
        if (!e.ledgerId || e.doneAt !== null) continue
        const list = samples.get(e.ledgerId) ?? []
        if (list.length < 5) samples.set(e.ledgerId, [...list, e.title.slice(0, 60)])
      }
      const folds = await clerk.consolidate(engine.state.ledgers, movable, samples)
      const level = bar()
      const gone = new Set<string>()
      for (const f of folds.sort((a, b) => b.confidence - a.confidence)) {
        if (f.confidence < level || gone.has(f.from) || gone.has(f.into)) continue
        const from = engine.state.ledgers.find((l) => l.id === f.from)
        const into = engine.state.ledgers.find((l) => l.id === f.into)
        if (!from || !into || from.handWritten) continue
        engine.dispatch({ type: 'ledger/merge', from: from.id, into: into.id, log: `folded ${from.name} into ${into.name} (clerk, ${pct(f.confidence)} sure${f.reason ? `: ${f.reason}` : ''})` })
        gone.add(from.id)
        say({ phase: 'done', text: `Clerk folded ${from.name} into ${into.name}` })
      }
    } catch (err) {
      console.warn('[clerk] could not tidy the shelf:', err instanceof Error ? err.message : String(err))
    } finally {
      folding = false
    }
  }
  /**
   * Lines another device of theirs put in the tray (MAYOR-133): a phone with no AI of its own, or Siri, leaves them there,
   * and this computer reads them as they arrive, `after` a moment, so that where there are several the one in use does.
   */
  const arrived = (before: MayorlyState, after: MayorlyState, wait: number) => {
    const lines = arrivedLines(before, after)
    for (const id of lines) missed.add(id)
    if (!clerk.enabled()) return
    if (lines.length) setTimeout(() => void retryMissed(), wait)
    // What was put into a ledger there has what its line leaves out filled in here, unless that device's own clerk does it,
    // which a phone seldom has. Only of the last hour: an account seen for the first time is full of tasks.
    const since = Date.now() - 3_600_000
    const filed = fills() ? filedSince(before, after).filter((id) => after.entries.some((e) => e.id === id && e.createdAt > since)) : []
    if (filed.length) setTimeout(() => void fillNew(filed), wait + (isPhone(after.desk.device?.id) ? 0 : ITS_OWN_MS))
  }
  /** Somebody is there to read again, or for the first time since the launch: what waited for that is read now, or later and later where it was in vain before. */
  const readerBack = () => {
    if (!missed.size || !clerk.enabled()) return
    if (retryStep) scheduleRetry()
    else void retryMissed()
  }
  return { captureLine, fillNew, sweepTray, consolidate, arrived, readerBack }
}
