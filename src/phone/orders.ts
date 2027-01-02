import { android } from './android'
import { useSyncExternalStore } from 'react'
import type { Action, MayorlyState, ParseResult } from '@core/index'
import { INSTRUCT_SYSTEM, instructContext, looksLikeInstruction, parseInstruction, permit, resolveInstruction, stripInstruction, type InstructionPlan, type InstructionStep } from '../shared/instruct'
import { ProviderError } from '../shared/ai/providers'
import { captureUp, clerkEnabled, instruct, waitsFor } from './ai'
import { web } from './platform'
import { act, current } from './store'
import { setFromLine } from './supersets'
import { showToast } from './toast'
import { reading } from './typed'

// A line in Capture that says how Mayorly is to work ("set work to weekdays 7am to 4pm", "every workday add Water the
// ferns"), read by the clerk and carried out as on a computer (the `instruct` handler in src/main/index.ts): what it may do is
// done at once with an Undo, what it has to ask for waits for Apply (ui/Order.tsx). A line that only looks like one comes
// back as the task it is. Anything else in Capture never comes here.

export interface Order {
  n: number
  /** As it was typed, and as the clerk was given it. */
  line: string
  /** Null while it is read. */
  plan: InstructionPlan | null
  undone?: boolean
}
let order: Order | null = null
let count = 0
const subs = new Set<() => void>()
const set = (next: Order | null) => {
  order = next
  subs.forEach((f) => f())
}
export const useOrder = (): Order | null => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => order)

/** Whether a line in the box is one for the clerk to do; without an AI there is nobody to read it. */
export const isOrder = (text: string): boolean => looksLikeInstruction(text) && !!stripInstruction(text) && clerkEnabled()
/** One that would be, but nobody here can read it: it goes in as a task, and Capture says so. */
export const isOrderUnread = (text: string): boolean => looksLikeInstruction(text) && !!stripInstruction(text) && !clerkEnabled()

/** What Capture says of one nobody can read here. No key of anybody's ever goes into a browser. */
export const UNREAD = web ? 'To have this done, say it on a computer. In a browser it goes in as a task.' : `To have this done, the clerk needs an AI on ${android ? 'this phone' : 'this iPhone'}. Without one it goes in as a task.`

const none = (say: string): InstructionPlan => ({ kind: 'none', say, steps: [], calendarAsk: null, refused: [] })
type Ask = (system: string, prompt: string) => Promise<{ text: string; model: string } | null>

/** What the clerk makes of it, each step marked with what it may do. Nothing is done yet. */
export async function readOrder(line: string, state: () => MayorlyState, now: number, ask: Ask, newId: () => string): Promise<InstructionPlan> {
  let answer: Awaited<ReturnType<Ask>>
  try {
    answer = await ask(INSTRUCT_SYSTEM, `${instructContext(state(), now)}\n\nInstruction: ${line}`)
  } catch (err) {
    console.warn('[clerk] instruction:', err instanceof Error ? err.message : String(err))
    return none(err instanceof ProviderError && err.status === 402 ? err.message : 'The clerk could not be reached. Try again in a moment.')
  }
  if (!answer) return none(waitsFor('orders') ?? (web ? 'Nobody can read that here. Say it in Mayorly on a computer that is signed in to Claude or ChatGPT.' : 'The clerk needs an AI for that: a computer of yours with one, or a key in Settings, under AI clerk.'))
  const raw = parseInstruction(answer.text)
  if (!raw) return none('The clerk could not read that. Say it another way?')
  // Against what is here by now: it may have taken a few seconds.
  const s = state()
  return permit(resolveInstruction(raw, s, now, newId), s.settings.clerk.allow)
}

const doAll = (actions: Action[]) => actions.forEach((a) => act(a))
const doneOf = (steps: InstructionStep[]) => steps.filter((x) => x.status === 'done')

/**
 * Hands a line to the clerk and does what it may. False where it turned out to be a task: whoever asked files it as one. The
 * line is written down until then, so one that iOS ended the page over is in the tray, not gone.
 */
export async function giveOrder(text: string, ask: Ask = instruct): Promise<boolean> {
  const line = stripInstruction(text).slice(0, 500)
  const n = ++count
  const kept = reading(line)
  set({ n, line, plan: null })
  try {
    const plan = await readOrder(line, current, Date.now(), ask, () => crypto.randomUUID())
    // Another one was given meanwhile: this one is still done, and said in a toast.
    const seen = order?.n === n && captureUp()
    if (plan.kind === 'task') {
      if (order?.n === n) set(null)
      return false
    }
    for (const step of doneOf(plan.steps)) doAll(step.actions)
    if (order?.n === n) set({ n, line, plan })
    if (!seen) tellAway(n, plan)
    return true
  } finally {
    kept()
  }
}

/** The sheet had gone by the time it was read: what was done in a word with its Undo, and what waits for a yes with its Apply. */
function tellAway(n: number, plan: InstructionPlan) {
  const waits = plan.steps.filter((x) => x.status === 'ask')
  const done = doneOf(plan.steps)
  if (waits.length) return showToast(`The clerk asks: ${waits.map((x) => x.says).join('. ')}`, { undo: () => (order?.n === n ? applyOrder() : waits.forEach((x) => doAll(x.actions))), action: 'Apply', ms: 10_000 })
  if (done.length) return showToast(done.map((x) => x.says).join('. '), { undo: () => [...done].reverse().forEach((x) => doAll(x.undo)), ms: 8000 })
  if (plan.calendarAsk) return showToast('That is for the calendar, which only a computer can ask the clerk about.', { ms: 6000 })
  showToast(plan.say || 'The clerk did nothing with that.', { ms: 6000 })
}

const change = (steps: (x: InstructionStep) => InstructionStep | null) => {
  if (order?.plan) set({ ...order, plan: { ...order.plan, steps: order.plan.steps.flatMap((x) => steps(x) ?? []) } })
}
/** A yes to all that waits for one. */
export function applyOrder(): void {
  for (const x of order?.plan?.steps ?? []) if (x.status === 'ask') doAll(x.actions)
  change((x) => (x.status === 'ask' ? { ...x, status: 'done' } : x))
}
/** A no to it: what was done already stays done. */
export function skipOrder(): void {
  change((x) => (x.status === 'ask' ? null : x))
  if (!order?.plan?.steps.length) set(null)
}
/** Everything it did, taken back, the last first. */
export function undoOrder(): void {
  if (!order?.plan || order.undone) return
  for (const x of [...doneOf(order.plan.steps)].reverse()) doAll(x.undo)
  set({ ...order, undone: true })
}
/** The card goes; one that still waits for a yes is kept for the next time Capture is opened. */
export function closeOrder(force = false): void {
  if (order && (force || (order.plan && !order.plan.steps.some((x) => x.status === 'ask')))) set(null)
}

// ------------------------------------------------------------------ a superset in a line

/** `/ss study 25, home 10 x3` in Capture, as a computer takes it; null for any other line. */
export const supersetIn = (text: string, s: Pick<MayorlyState, 'ledgers'>, newId: () => string): ParseResult | null =>
  /^\/(?:ss|superset)\b/i.test(text.trim()) ? setFromLine(text, s.ledgers, newId) : null
