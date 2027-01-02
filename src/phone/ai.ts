import { useSyncExternalStore } from 'react'
import { isPhone, placeInShelf, type Action, type FileRef, type MayorlyState } from '@core/index'
import type { AiPublic, ClerkNotice } from '../shared/bridge'
import { AiClerk, KeyCheckError } from '../shared/ai/service'
import { KeySync } from '../shared/ai/keysync'
import type { Room } from '../shared/meaning'
import { HOUSE, samplePremium, type PremiumId } from '../shared/premium'
import { filedSince, makeCapture, whenLabel, type TimeAsk } from '../shared/capture'
import { onSessionToken, sessionToken } from './account'
import { computerHasOne, computersSaid, onAis } from './ais'
import type { PhoneEngine } from './engine'
import { afterAct, beginAct } from './feel'
import { API_URL, web } from './platform'
import { startRecipes } from './recipes'
import { readSecret, writeSecret } from './shared'
import { anySheet } from './sheets'
import { holdToast, showToast } from './toast'
import { leftOver, reading } from './typed'

// The clerk on the phone: the same AiClerk, KeySync and capture as the computers. Keys come over
// from the computers through the key vault once the sync passphrase is typed here (the keys made
// from it are kept, never the passphrase), or are pasted here and go to the computers the same
// way. They live in the iPhone's keychain (shared.ts).


interface View {
  ai: AiPublic | null
  notice: ClerkNotice | null
  /** A line for the calendar on a day with no time said: the Capture sheet asks for the time. */
  ask: TimeAsk | null
}
let view: View = { ai: null, notice: null, ask: null }
const subs = new Set<() => void>()
const set = (patch: Partial<View>) => {
  view = { ...view, ...patch }
  subs.forEach((f) => f())
}
export const useClerk = () => useSyncExternalStore((f) => {
  subs.add(f)
  return () => subs.delete(f)
}, () => view)

/** Whether the Capture sheet is up: the clerk's word shows there; anywhere else it is a toast. */
let sheetUp = false
export function captureShown(up: boolean) {
  sheetUp = up
}
export const captureUp = (): boolean => sheetUp

/** What the clerk did, said: in the Capture sheet while it is up, else in a toast, held under any sheet. */
function tell(n: ClerkNotice) {
  set({ notice: { ...n, at: Date.now() } })
  if (n.phase !== 'done' || sheetUp) return
  showToast(n.text, { ms: 6000 })
  if (anySheet()) holdToast()
}

let clerk: AiClerk | null = null
let engineRef: PhoneEngine | null = null
let keySync: KeySync | null = null
let capture: ReturnType<typeof makeCapture> | null = null

export async function startClerk(engine: PhoneEngine): Promise<void> {
  engineRef = engine
  const saved = engine.scratch ? null : await readSecret<{ text: string }>('ai')
  // ?demo&premium=off and the rest: how it looks where it is sold; ?demo&admin shows admin-only items.
  const params = engine.scratch ? new URLSearchParams(location.search) : null
  const sample = params ? samplePremium(params.get('premium'), Date.now()) : null
  const demoAdmin = !!params?.has('admin')
  const shown = (ai: AiPublic): AiPublic => {
    const withPremium: AiPublic = sample ? { ...ai, premium: sample, locked: !sample.on, askLocked: !sample.on, reads: sample.on ? { model: '', by: HOUSE, kind: 'house' } : null } : ai
    return demoAdmin ? { ...withPremium, admin: true } : withPremium
  }
  clerk = new AiClerk({
    load: () => (saved?.text ? { text: saved.text } : null),
    available: () => !engine.scratch,
    save: (text) => void writeSecret('ai', { text }).catch((err) => console.error('[clerk] could not save the keys:', err)),
  }, (ai) => set({ ai: shown(ai) }))
  // Never to a browser, which may be anybody's: a line left in the tray there is read by a computer with a key or a plan.
  if (!web) keySync = new KeySync(API_URL, clerk)
  // Mayorly's own AI, for an account with Premium.
  if (API_URL) clerk.setAccount({ apiUrl: API_URL, token: sessionToken })
  // No maker's program runs here. One on a computer of theirs reads what this one leaves in the tray, so nothing waits for Premium.
  clerk.away = true
  // A computer of theirs that says nothing of its plans, which is a switch on it, may well have one.
  clerk.setPlans(() => [], () => computerHasOne() || (!computersSaid() && !!engine.state.words?.some((w) => !isPhone(w.by))))
  onAis(() => clerk?.plansChanged())
  // What capture does in the person's name goes through the same answer as a tap (feel.ts):
  // Add and start takes them to the timer with its sound.
  capture = makeCapture({
    get state() {
      return engine.state
    },
    act: (a) => {
      const before = engine.state
      beginAct()
      engine.act(a)
      afterAct(before, engine.state, a.type)
    },
    dispatch: (a) => engine.dispatch(a),
  }, clerk, tell, {
    // A second line for the calendar before the first got its time: the first is kept as a task, never lost.
    askTime: (a) => {
      if (view.ask) keepAsTask()
      set({ ask: a })
    },
  })
  set({ ai: shown(clerk.public()) })
  // Lines the clerk was still reading as iOS ended the page: in by their prefix now, and the clerk goes over the tray after.
  const left = leftOver()
  for (const { text, asIs } of left) engine.dispatch({ type: 'entry/capture', text, ...(asIs?.length ? { asIs } : {}) })
  if (left.length) sweepLater(3000)
  // Its recipes too: this phone makes what is due while Mayorly is open on it.
  startRecipes(engine)
  // A key a provider turned away for a rate limit comes back on its own.
  setTimeout(() => void clerk?.heal(true), 20_000)
  setInterval(() => void clerk?.heal(), 2 * 60_000)
  // Paid, ended or begun on another device meanwhile. One that is due while iOS has Mayorly asleep comes as it is opened.
  setInterval(() => void clerk?.refreshPremium(), 3_600_000)
  onSessionToken((token, renewed) => {
    if (renewed) keySync?.setToken(token!)
    else {
      keySync?.setSession(token)
      void clerk?.refreshAccount()
    }
  })
}

/** Tasks just put into a ledger by hand, since `had`: what their lines leave out is filled in once the clerk answers, where this phone has one; else a computer does as it hears of them. */
export const fillAdded = (had: MayorlyState): void => {
  if (engineRef) void capture?.fillNew(filedSince(had, engineRef.state))
}

/** What lets go of the line whose time is asked for, once it is on the calendar or a task. */
let asking: (() => void) | null = null

/**
 * A line typed or said into the inbox, `asIs` the words of it that are meant as they are written. With start, it goes on the desk at once. Answers with the ids of what it became, none
 * while its time is still asked for. Several may be read at the same time, so each is known by what it was told of itself.
 */
export async function captureLine(text: string, start = false, files: FileRef[] = [], asIs: string[] = []): Promise<string[]> {
  if (!capture || !text.trim() || !engineRef) return []
  const asked = Date.now()
  const done = reading(text.trim(), asIs)
  let made: string[] = []
  try {
    await capture.captureLine(text.trim(), start, (undo) => { made = undo.flatMap((a) => ('id' in a && typeof a.id === 'string' ? [a.id] : [])) }, undefined, { files, asIs })
  } finally {
    if (view.ask?.text === text.trim()) asking = done
    else done()
  }
  // Say where it went, always: the clerk's own line when it filed it, otherwise the plain place.
  const s = engineRef.state
  const entry = s.entries.find((e) => made.includes(e.id))
  const couch = s.leisure.find((x) => made.includes(x.id))
  // Cut at a word, with an ellipsis, in curly quotes.
  const short = (t: string) => {
    if (t.length <= 34) return t
    const cut = t.slice(0, 34)
    return `${cut.slice(0, cut.lastIndexOf(' ') > 16 ? cut.lastIndexOf(' ') : 33).trimEnd()}…`
  }
  // The clerk's own word wins, but only one it gave for this line, not the last line's.
  if (view.notice?.phase === 'done' && view.notice.at && view.notice.at >= asked) return made
  if (couch) set({ notice: { phase: 'done', text: `“${short(couch.title)}” is on the couch list`, at: Date.now() } })
  else if (entry) {
    set({ notice: { phase: 'done', text: entry.ledgerId ? `“${short(entry.title)}” went to ${placeInShelf(s, entry)}` : `“${short(entry.title)}” is in the tray`, at: Date.now() } })
  }
  return made
}

/** A line said to Siri, filed as one typed here, and in after `ms` at most, however slow the clerk is: how to take it back. */
export async function addLine(text: string, ms: number): Promise<Action[]> {
  let undo: Action[] = []
  await capture?.captureLine(text, false, (u) => { undo = u }, ms)
  return undo
}

/** An instruction read for orders.ts, by whichever of the person's AIs answers; null without one. */
export const instruct = async (system: string, prompt: string) => (await clerk?.instruct(system, prompt)) ?? null

/** The clerk's pick for a name nothing matches, or null without a key, or without an answer in `ms`. */
export const pickTask = async (words: string, options: { title: string; where: string }[], ms: number): Promise<number | null> =>
  clerk?.enabled() ? Promise.race([clerk.pickTask(words, options), new Promise<null>((r) => setTimeout(() => r(null), ms))]) : null

/** Reads what no command says (shared/meaning.ts), with a key of the person's own or Mayorly's AI; undefined with neither. */
export const understand = () => (clerk?.readers().names.length ? async (room: Room) => (await clerk!.understand(room))?.steps ?? null : undefined)

/** The same for a longer request (shared/more.ts), in so many ms. */
export const longer = () => (clerk?.readers().names.length ? async <T>(q: { system: string; prompt: string }, read: (text: string) => T | null, ms: number) => (await clerk!.more(q, read, ms))?.answer ?? null : undefined)

/** The AI provider put first on this phone, for the server, which asks one in its place behind the lock. */
export const preferred = () => clerk?.public().preferredProvider ?? null

export const sweepTray = () => capture?.sweepTray()

/** The clerk goes through the tray by itself in `ms`: a list just added can be taken back until then, so it waits. */
export const sweepLater = (ms: number) => void setTimeout(() => void capture?.sweepTray({ quiet: true }), ms)

/** ?demo and ?fresh only: what the clerk would do, without a model, for the console and screenshots. */
export const demoClerk = {
  ask: (a: TimeAsk) => set({ ask: a }),
  say: (text: string) => tell({ phase: 'done', text }),
  /** An instruction, and the operations a model would answer with (shared/instruct.ts). */
  /** A sentence to Mayorly: without a model only what it knows by the book. */
  tell: (line: string) => void import('./told').then((t) => t.say(line)),
  order: (line: string, ops: unknown[], say = '') => void import('./orders').then((o) => o.giveOrder(line, async () => ({ text: JSON.stringify({ kind: 'ops', say, ops }), model: 'demo' }))),
}

/** The time chosen for a line the clerk read as something for the calendar: it goes on as an event of yours. */
export function placeAsk(title: string, start: number, end: number) {
  if (!engineRef || !view.ask) return
  const before = engineRef.state.calendar.events.length
  engineRef.act({ type: 'calendar/event-add', title: title.trim() || view.ask.title, start, end })
  if (engineRef.state.calendar.events.length === before) return
  set({ ask: null })
  asking?.()
  asking = null
  tell({ phase: 'done', text: `“${(title.trim() || view.ask?.title || '').slice(0, 34)}” is on the calendar, ${whenLabel(start, engineRef.state.settings.calendar.tz)}` })
}

/** No time after all: the line lands as typed, by its prefix, as a task. Nothing typed is lost. */
export function keepAsTask() {
  const a = view.ask
  if (!engineRef || !a) return
  set({ ask: null })
  const before = new Set(engineRef.state.entries.map((e) => e.id))
  engineRef.act({ type: 'entry/capture', text: a.text, ...(a.asIs?.length ? { asIs: a.asIs } : {}) })
  asking?.()
  asking = null
  const e = engineRef.state.entries.find((x) => !before.has(x.id))
  if (e) tell({ phase: 'done', text: `“${e.title.slice(0, 34)}” is a task in ${placeInShelf(engineRef.state, e, 'the tray')}` })
}
export const clerkEnabled = () => clerk?.enabled() ?? false
/** Why nobody can be asked for it, where that is Premium (shared/premium.ts). */
export const waitsFor = (part: PremiumId) => clerk?.waitsFor(part) ?? null
/** Asks how this account's Premium stands. */
export const lookAtPremium = () => clerk?.refreshPremium()
/** Stripe's page, or the trial begun, in a browser alone. What went wrong, in words, or null. */
export async function openPremium(which: 'buy' | 'manage' | 'try'): Promise<string | null> {
  if (!clerk || !web) return 'Premium is bought on a computer or in a browser'
  if (which === 'try') return clerk.tryPremium().then(() => null, plain)
  // Opened on the tap itself, or the browser takes it for a page nobody asked for.
  const page = window.open('', '_blank')
  try {
    const url = await clerk.premiumPage(which === 'manage' ? 'portal' : 'checkout')
    if (page) page.location.href = url
    else location.href = url
  } catch (err) {
    page?.close()
    return plain(err)
  }
  void clerk.watchPremium()
  return null
}

const plain = (err: unknown) => {
  const m = err instanceof KeyCheckError ? err.message : err instanceof Error ? err.message : String(err)
  return m.replace(/^Error: /, '')
}

export async function addKey(raw: string): Promise<void> {
  if (!clerk) return
  try {
    await clerk.addKey(raw)
  } catch (err) {
    throw new Error(plain(err))
  }
}
export const removeKey = (id: string) => clerk?.removeKey(id)
export const recheckKey = (id: string) => clerk?.recheckKey(id)

/** The sync passphrase set on a computer, typed here once: the computers' keys come over. */
export async function unlockKeys(passphrase: string): Promise<void> {
  if (!keySync) return
  try {
    await keySync.unlock(passphrase)
  } catch (err) {
    throw new Error(plain(err))
  }
}
/** No computer has set one yet: the phone chooses it. */
export async function setupKeys(passphrase: string): Promise<void> {
  if (!keySync) return
  try {
    await keySync.setup(passphrase)
  } catch (err) {
    throw new Error(plain(err))
  }
}
export const syncKeys = () => keySync?.sync()
export const clearNotice = () => set({ notice: null })
