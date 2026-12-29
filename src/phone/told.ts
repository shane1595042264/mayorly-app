import { useSyncExternalStore } from 'react'
import type { Id, MayorlyState } from '@core/index'
import { orderWay, parseInstruction, resolveInstruction, stripInstruction, type OrderWay } from '../shared/instruct'
import { MORE_MS } from '../shared/meaning'
import type { makeTell, Told } from '../shared/tell'
import { addLine, captureUp, clerkEnabled, instruct, longer, pickTask, understand } from './ai'
import { submitFeedback } from './feedback'
import { follow } from './links'
import { giveOrder } from './orders'
import { actAll, current } from './store'
import { showToast } from './toast'
import { reading } from './typed'

// What is said to Mayorly in Capture on the phone, as on a computer (capture/Capture.tsx): a setting by its name is done at
// once, work hours, days off, sessions and recipes are the clerk's (orders.ts, its card in ui/Order.tsx), and all else goes
// the way of a sentence in Do anything (shared/tell.ts), its answer on a card of its own (ui/Told.tsx).

/** The clerk's time to file a line that is added in such a sentence, before it is said to be there; it goes on, and moves it after. */
const FILE_MS = 5_000
/** Its time to say which task a name nothing matches may mean. */
const PICK_MS = 6_000
/** So long a question waits for its answer (ASKED_MS in siri.ts); after that the same words are something new. */
const OVER_MS = 2 * 60_000

/** The sheet's way out, and a little. */
const JUST_MS = 1_500

/** The settings this phone has a row for. Another one said here is a computer's, and whoever reads the sentence knows of which. */
const ROWS = new Set(['focusMin', 'shortRestMin', 'longRestMin', 'longRestEvery', 'autoStartFocus', 'autoStartRest', 'sound', 'eyes.on', 'chores.on', 'reminders.on'])

/** What becomes of a line that is said to Mayorly; null for a task, which most are. */
export function wayOf(text: string, s: MayorlyState): OrderWay | null {
  const ai = clerkEnabled()
  const way = orderWay(text, s, { mac: false, app: false }, ai)
  return way?.way !== 'set' || ROWS.has(way.path) ? way : ai ? { way: 'tell' } : null
}

export interface Talk {
  n: number
  /** As it was said. */
  text: string
  /** Null while it is worked out. */
  is: Told | null
  at: number
}
let talk: Talk | null = null
let count = 0
const subs = new Set<() => void>()
const set = (next: Talk | null) => {
  talk = next
  subs.forEach((f) => f())
}
export const useTalk = (): Talk | null => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => talk)

/** What understands a sentence is heavy, so it is loaded with the first one: off the disk on a phone, and in a browser out of what the service worker has fetched by then (sw.js). */
let talks: Promise<ReturnType<typeof makeTell>> | null = null
const talker = () => (talks ??= import('../shared/tell').then(({ makeTell }) => makeTell({
  state: current,
  now: Date.now,
  act: actAll,
  capture: async (line, landed) => landed(await addLine(line, FILE_MS)),
  pickTask: (words, options) => pickTask(words, options, PICK_MS),
  // As it stands when something is asked: a key may come over from a computer meanwhile.
  get understand() { return understand() },
  get more() {
    const read = longer()
    return read && (<T>(q: { system: string; prompt: string }, take: (text: string) => T | null) => read(q, take, MORE_MS))
  },
  tellMakers: (words) => submitFeedback(words, null).then(() => null, (err: unknown) => (err instanceof Error ? err.message : String(err))),
}), () => {
  // In a browser with no network, before it was ever loaded there. The next sentence tries again.
  talks = null
  throw new Error('No connection just now. Try again.')
}))
const tell = (text: string, picked?: Id) =>
  talker().then((ask) => ask(text, picked)).catch((err: unknown): Told => ({ says: err instanceof Error ? err.message : 'That did not work' }))

const asks = (t: Told | null) => !!t && !!(t.asks || t.options)

/** A sentence, or the answer to a question: `picked` is the task that was tapped. */
export async function say(text: string, picked?: Id): Promise<void> {
  const n = ++count
  set({ n, text, is: null, at: Date.now() })
  const is = await tell(text, picked)
  if (talk?.n === n) set({ n, text, is, at: Date.now() })
  if (!captureUp()) away(is)
}

/** The sheet had gone by the time it was answered: said in a toast, with its Undo, or with a way back to its question. */
function away(is: Told) {
  if (asks(is)) return showToast(is.says, { action: 'Answer', undo: () => follow('mayorly://capture'), ms: 10_000 })
  showToast(is.says, is.undoes ? { undo: () => void takeBack().then((says) => showToast(says)), ms: 8_000 } : { ms: 6_000 })
}

const takeBack = async () => {
  if (talk?.is?.undoes) set(null)
  return (await tell('undo')).says
}
/** What the last sentence did, taken back; the card says what came of that. */
export const undoTalk = () => say('undo')

/** The card goes; a question is kept for the next time Capture is opened, for as long as it is one. */
export function closeTalk(force = false): void {
  if (talk && (force || (talk.is && !(asks(talk.is) && Date.now() - talk.at < OVER_MS)))) set(null)
}

/** Capture went. What it was answered just then went with it, as a start on the desk closes it: that is said in a toast. */
export function talkLeft(): void {
  if (talk?.is && !asks(talk.is) && Date.now() - talk.at < JUST_MS) away(talk.is)
  closeTalk()
}

/** A question that is not to be answered: it is over there too, or the next sentence would have it asked again. */
export function leaveTalk(): void {
  if (talk && asks(talk.is)) void tell('never mind')
  closeTalk(true)
}

/**
 * A line said to Mayorly, carried out. False where it turned out to be a task: whoever asked files it as one. What the clerk
 * has no way to do is said the other way: all of it, or the part that is left. The line is written down until it was read,
 * by giveOrder as well.
 */
export async function giveLine(text: string, way: OrderWay): Promise<boolean> {
  const line = stripInstruction(text).slice(0, 500)
  // Named so plainly that nobody has to read it, and done as far as the clerk may change settings.
  if (way.way === 'set') return giveOrder(text, async () => ({ text: JSON.stringify({ kind: 'ops', ops: [{ op: 'set', path: way.path, value: way.value }] }), model: '' }))
  let over = way.way === 'tell' ? line : ''
  const took = way.way === 'clerk' && (await giveOrder(text, async (system, prompt) => {
    const answer = await instruct(system, prompt)
    const raw = answer && parseInstruction(answer.text)
    if (!raw) return answer
    const is = resolveInstruction(raw, current(), Date.now(), () => crypto.randomUUID())
    over = is.kind === 'none' ? line : is.rest ?? ''
    // It has nothing to say to this one: its card goes, as for a task.
    return is.kind === 'none' ? { ...answer, text: '{"kind":"task"}' } : answer
  }))
  if (!over) return took
  const kept = reading(over)
  await say(over).finally(kept)
  return true
}
