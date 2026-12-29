import { useSyncExternalStore } from 'react'
import type { MayorlyState } from '@core/index'
import { NOTHING_PICKED, setUp, WELCOME_OVER, welcomeAt, type First, type Own, type Picked } from '../../../shared/welcome'
import { bridge } from '../bridge'
import { current, dispatch } from '../store'
import { localGlyph } from './glyphs'

// The welcome and Help: which of the two is over the deck, how far the welcome has got, and whether this computer has
// had it. That it was seen is this computer's own, kept in the page's storage beside the keys' counts, never in the
// account: somebody signing in on a second computer has an account full of tasks, and no welcome to go through.
// Mayorly's panels close as another app takes the focus, which signing in through the browser always does, so a welcome
// that was begun is kept at its step and is there again when the deck is.

export const STEPS = ['hello', 'move', 'ledgers', 'hours', 'here', 'keys'] as const
export type Step = (typeof STEPS)[number]

/** The welcome stepped aside for the real thing: the box is up for a first line (`had`: all there was before), or the deck shows what became of it. */
export type Coach = { at: 'write'; had: ReadonlySet<string> } | { at: 'flow'; first: First }

export interface WelcomeView {
  card: 'welcome' | 'import' | 'help' | null
  step: Step
  /** Which way the last step went, for how the next one comes in. */
  way: 1 | -1
  coach: Coach | null
  /** Signing in from the welcome, in the browser. */
  signing: boolean
  /** Why that came to nothing. */
  error: string | null
  /** Counted up as a sign-in begun here is through: the deck comes back. */
  back: number
  /** What was picked and is not made yet: a sign-in two steps on may bring the very same ledgers. */
  picked: Picked
}

const KEY = 'mayorly.welcome'
const PICKED = 'mayorly.welcome.picked'
// The samples write nothing: ?fresh is a first run every time.
const scratch = typeof location !== 'undefined' && /[?&](demo|fresh|art)\b/.test(location.search)
let mark: string | null = null
let kept: Partial<Picked> | null = null
try {
  if (!scratch) mark = localStorage.getItem(KEY)
  // Mayorly closed in the middle of it: the steps after the ledgers go on with what was picked there.
  if (mark && mark !== WELCOME_OVER) kept = JSON.parse(localStorage.getItem(PICKED) ?? 'null')
} catch {
  // A storage that is shut: the welcome then goes by the account alone.
}
const remember = (to: string) => {
  mark = to
  try {
    if (!scratch) localStorage.setItem(KEY, to)
  } catch {
    // As above.
  }
}

/** The step the welcome is to be shown at here; null: not at all. */
export const welcomeDue = (s: MayorlyState): Step | null => welcomeAt(s, mark, STEPS)

let view: WelcomeView = { card: null, step: 'hello', way: 1, coach: null, signing: false, error: null, back: 0, picked: { ...NOTHING_PICKED, ...kept } }
const subs = new Set<() => void>()
const set = (patch: Partial<WelcomeView>) => {
  view = { ...view, ...patch }
  subs.forEach((f) => f())
}
export const useWelcome = (): WelcomeView => useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f) }, () => view)
export const welcomeNow = () => view

/** Something picked, or put back. */
export function pick(what: Partial<Picked>) {
  const picked = { ...view.picked, ...what }
  set({ picked })
  try {
    if (!scratch) localStorage.setItem(PICKED, JSON.stringify(picked))
  } catch {
    // As above.
  }
}

/** The icon one of their own gets, by its words. */
export const iconFor = (o: Own, worn: string[] = []): string => localGlyph(o.name, o.belongs, worn) ?? 'book-open'

let made = false
/** What was picked becomes ledgers, and the hours of a job get the one they are for. Once: what it does is on its way for a moment before it is in the state. */
export function makePicked() {
  const s = current()
  if (made || !s) return
  made = true
  for (const a of setUp(s, view.picked, iconFor, () => crypto.randomUUID())) void dispatch(a)
  pick(NOTHING_PICKED)
}
/** Whether the ledgers were gone on from, and so are meant. */
const past = () => STEPS.indexOf(view.step) > STEPS.indexOf('ledgers')

export function openWelcome(step: Step = 'hello') {
  remember(step)
  set({ card: 'welcome', step, way: 1, coach: null, error: null })
}
export function openImport() {
  set({ card: 'import' })
}
export function openHelp() {
  set({ card: 'help' })
}
/** The ledgers are made as the last step comes, which the card sees to (makePicked), since it knows whether an account just signed in to has answered. */
export function toStep(step: Step) {
  if (step !== 'keys') made = false
  remember(step)
  set({ step, way: STEPS.indexOf(step) < STEPS.indexOf(view.step) ? -1 : 1, error: null })
}
/** The deck went, and what stood over it with it. The welcome is there again with the deck, unless it was ended. */
export function putAside() {
  if (view.card) set({ card: null })
}
/** Through, or enough of it: it comes back only when asked for. What was gone on from is made; what was only pressed on the page of the ledgers is not. */
export function endWelcome() {
  if (past()) makePicked()
  else pick(NOTHING_PICKED)
  made = false
  remember(WELCOME_OVER)
  set({ card: null, coach: null })
}
export function coach(to: Coach | null) {
  // Before the first line is written, or its ledger would not be there to name.
  if (to?.at === 'write') makePicked()
  set({ card: null, coach: to })
}

/** Signs in through the browser, which takes the focus and closes the deck; what comes of it is told here, whether or not the card is still up. */
export async function signInHere() {
  if (view.signing) return
  set({ signing: true, error: null })
  try {
    await bridge.signIn()
    set({ signing: false, back: view.back + 1 })
  } catch (e) {
    set({ signing: false, error: (e instanceof Error ? e.message : String(e)).replace(/^Error: /, '') })
  }
}
