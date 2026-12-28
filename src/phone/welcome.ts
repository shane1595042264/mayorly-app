import { useSyncExternalStore } from 'react'
import type { MayorlyState } from '@core/index'
import { hoursNow, startLedgers, WELCOME_OVER, welcomeAt, withHours, type Own } from '../shared/welcome'
import { localGlyph } from '../renderer/src/lib/glyphs'
import { sessionToken } from './account'
import { act, current } from './store'

// The iPhone's welcome and its Help: which of the two is up, how far the welcome has got, and whether this phone has
// had it. That is the phone's own, kept as what was read of What changed is (news.ts), never in the account: somebody
// who has Mayorly on a computer and signs in here has an account full of tasks, and no welcome to go through.

/** Three screens: what Mayorly is and the parts of a life, when things get done and signing in, and a first task. */
export const STEPS = ['parts', 'hours', 'first'] as const
export type Step = (typeof STEPS)[number]

export interface WelcomeView {
  card: 'welcome' | 'help' | null
  /** Counted up at each opening: a card still on its way out is not the one that comes in. */
  n: number
  step: Step
  /** Which way the last step went, for how the next one comes in. */
  way: 1 | -1
  /** What was picked and is not made yet: a sign-in on the second screen may bring the very same ledgers. */
  offers: string[]
  own: Own[]
  /** Signed in from here: what the account has is told, and nobody is asked to set it up again. */
  signed: boolean
}

const KEY = 'mayorly.welcome'
/** The app is seen behind it first. */
const AFTER_MS = 400
/** The browser's ?demo and ?fresh write nothing down. */
let keeps = true
const remember = (to: string) => {
  if (!keeps) return
  try {
    localStorage.setItem(KEY, to)
  } catch {
    // A storage that is shut: the welcome then goes by the account alone.
  }
}
const seen = (): string | null => {
  try {
    return keeps ? localStorage.getItem(KEY) : null
  } catch {
    return null
  }
}

let view: WelcomeView = { card: null, n: 0, step: 'parts', way: 1, offers: [], own: [], signed: false }
const subs = new Set<() => void>()
const set = (patch: Partial<WelcomeView>) => {
  view = { ...view, ...patch }
  subs.forEach((f) => f())
}
export const useWelcome = (): WelcomeView => useSyncExternalStore((f) => { subs.add(f); return () => void subs.delete(f) }, () => view)

export const openHelp = () => set({ card: 'help', n: view.n + 1 })
export const closeHelp = () => void (view.card === 'help' && set({ card: null }))
export function openWelcome(step: Step = 'parts') {
  remember(step)
  set({ card: 'welcome', n: view.n + 1, step, way: 1, offers: [], own: [], signed: false })
}

/** An offer picked, or put back. */
export const pickOffer = (name: string, on: boolean) => set({ offers: on ? [...new Set([...view.offers, name])] : view.offers.filter((x) => x !== name) })
/** One of their own, put with the rest or taken out. */
export const pickOwn = (o: Own, on: boolean) => set({ own: on ? [...view.own, o] : view.own.filter((x) => x !== o) })
/** The icon one of their own gets, by its words. */
export const iconFor = (o: Own, worn: string[] = []): string => localGlyph(o.name, o.belongs, worn) ?? 'book-open'
export const signedHere = () => set({ signed: true })

/** What was picked becomes ledgers, and the hours of a job find the one they are for. Nothing that is there already is made twice. */
function make() {
  for (const a of startLedgers(current(), view.offers, view.own, iconFor)) act(a)
  const s = current()
  const calendar = hoursNow(s) === 'job' ? withHours(s, 'job') : null
  if (calendar && calendar.work.ledgerIds.length !== s.settings.calendar.work.ledgerIds.length) act({ type: 'settings/update', patch: { calendar } })
  set({ offers: [], own: [] })
}

export function toStep(step: Step) {
  // The ledgers are made as the last screen comes, so an app closed on the second one begins again at the first, where they are picked.
  if (step === 'first') make()
  remember(step === 'hours' ? 'parts' : step)
  set({ step, way: STEPS.indexOf(step) < STEPS.indexOf(view.step) ? -1 : 1 })
}

/** Through, or enough of it: it comes back only when asked for, in Settings. What was picked on a screen that was gone on from is made. */
export function endWelcome() {
  if (view.step !== 'parts') make()
  remember(WELCOME_OVER)
  set({ card: null })
}

/** The step the welcome is to be shown at here; null: not at all. Signed in already, what the account has is still on its way. */
export const welcomeDue = (s: MayorlyState, mark = seen()): Step | null => (mark === null && sessionToken() ? null : welcomeAt(s, mark, STEPS))

/** At launch, once the account is known. */
export function startWelcome(engine: { scratch: boolean; state: MayorlyState }) {
  keeps = !engine.scratch
  // In a browser: ?fresh shows it, and ?demo&help the Help beside a full account.
  if (engine.scratch && new URLSearchParams(location.search).has('help')) return void setTimeout(openHelp, AFTER_MS)
  const step = welcomeDue(engine.state)
  if (step) setTimeout(openWelcome, AFTER_MS, step)
}
