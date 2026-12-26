import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Asker } from '../core/index'
import type { PlanId, PlanStatus } from '../shared/ai/plans'
import { askerName, goRound, inWindow, rowsOf, type RoundRow, type Turns } from '../shared/ai/round'
import type { UsageView } from '../shared/usage'
import { log } from './log'
import { BOXLESS } from './press'

// The person's AIs in one place (MAYOR-125): which of them are there, what is left of each, whose turn it is, and how a
// question gets to it. "Ask AI" comes here. Those that answer through their maker's program do so in Mayorly's window
// (answer.ts); Skydive, Gemini's app and any other app with a shortcut are opened, and the question is typed there and
// sent (press.ts). One that does not take it is passed over for the next. Which turn it is outlives a restart (round.json).

export interface AisDeps {
  dataDir: string
  askers(): readonly Asker[]
  /** The first of them that can, or by turns. */
  by(): 'order' | 'turns'
  /** Somebody has picked who answers, always. */
  picked(): boolean
  plans: { status(): PlanStatus[]; look(): Promise<PlanStatus[]> }
  usage(): UsageView
  apps(): { skydive: boolean; gemini: boolean }
  /** Skydive is on, and has the microphone. */
  listens(): boolean
  /** The window with the answers: `follows`, whether what is asked now goes on from what is in it. */
  window: { ask(words: string, or: string | null, to: PlanId[] | null): void; follows(): boolean; close(): void }
  /** Types it into the app of this one, and sends it. Why not, or null when it did. */
  reach(a: Asker, words: string): Promise<string | null>
  say(text: string): void
  now?(): number
}

export function makeAis(o: AisDeps) {
  const now = o.now ?? Date.now
  const file = join(o.dataDir, 'round.json')
  let turns: Turns = ((): Turns => {
    try {
      const x = JSON.parse(readFileSync(file, 'utf8')) as { turns?: unknown }
      return x.turns && typeof x.turns === 'object' ? Object.fromEntries(Object.entries(x.turns).filter(([, n]) => Number.isFinite(n))) as Turns : {}
    } catch {
      return {}
    }
  })()
  const rows = (): RoundRow[] => rowsOf(o.askers(), { plans: o.plans.status(), usage: o.usage(), apps: o.apps() }, now())
  const round = (all = rows()) => goRound(all, turns, o.listens() ? 'skydive' : null, o.by())

  /** One question. `to`: the one it was put to by name. */
  async function ask(words: string, or: string | null, to?: string): Promise<void> {
    // Asked on, it stays with whoever is answering; and a model somebody picked is always the one.
    if (!to && (o.picked() || o.window.follows())) return o.window.ask(words, or, null)
    if (o.plans.status().some((p) => p.is === 'unknown')) await o.plans.look()
    const all = rows()
    let order: RoundRow[]
    if (to) order = all.filter((r) => r.id === to)
    else {
      const r = round(all)
      order = r.order
      if (order.length && r.turns !== turns) {
        turns = r.turns
        try {
          writeFileSync(file, JSON.stringify({ turns }))
        } catch (err) {
          log.warn('[ask]', 'whose turn it is was not kept:', err instanceof Error ? err.message : String(err))
        }
      }
    }
    log.info('[ask]', to ? `for ${order[0]?.name ?? 'nobody'}, by name` : order.length ? `${o.by() === 'order' ? 'in their order' : 'goes round'}: ${order.map((r) => `${r.name} ${r.need.toFixed(2)}`).join(', ')}` : 'nobody to go round: a key, if there is one')
    // With no plan and no app there is still a key, or the window says what is missing.
    if (!order.length) return o.window.ask(words, or, null)
    let why = ''
    for (const [i, r] of order.entries()) {
      if (r.here) return o.window.ask(words, or, to ? [r.id as PlanId] : inWindow(order.slice(i)))
      const a = o.askers().find((x) => x.id === r.id)
      if (!a) continue
      // What is in the window is of another talk, and would lie over this one.
      o.window.close()
      const not = await o.reach(a, words)
      if (!not) return o.say(`Asked ${askerName(a)}`)
      log.info('[ask]', `${r.name} did not take it: ${not}`)
      // It is up and listens: that is where they are heard now, and a second AI beside it would be one too many.
      if (not === BOXLESS) return o.say(`${askerName(a)} is open, with no box to type in. Say it to ${askerName(a)}.`)
      why ||= `${askerName(a)}: ${not}`
    }
    o.say(why || 'Nobody could be asked')
  }

  return {
    rows,
    /** Who would be asked now. */
    next: (): string | null => round().order[0]?.id ?? null,
    /** Whom Mayorly's own window asks where nobody was named: those that answer there, in their turn. */
    here: (): PlanId[] | null => {
      const at = inWindow(round().order)
      return at.length ? at : null
    },
    ask: (words: string, or: string | null, to?: string): void => void ask(words, or, to).catch((err: unknown) => {
      log.warn('[ask]', err instanceof Error ? err.message : String(err))
      o.say('Nobody could be asked')
    }),
  }
}
