import { askedChore, balance, COUCH_COINS_PER_TOMATO, reduce, stopsAt, type Block, type Id, type MayorlyState } from '../core/index'
import type { Stretch } from '../shared/eyes'

// Every block end from now on, as the desk will really run it: the reducer is run forward,
// tick by tick at each block's end, so auto-start, rests, rounds and a sitting that ends all
// come out as they will. Pure, so it can be tested; alarms.ts turns these into notifications.

const MAX = 12
const HORIZON_MS = 12 * 3_600_000

export interface Ending {
  at: number
  title: string
  body: string
  /** What kind of block ended, which picks the sound. */
  ended: 'focus' | 'rest' | 'leisure'
  /** What can be done about it there and then, the likeliest first (ended.ts); none for one that goes on by itself with nothing to choose. */
  acts?: EndAct[]
  /** The task or couch item the block was on, for one of them. */
  of?: Id
}

/** Start the rest that waits, start the block that waits, go on for five minutes, clear what the block was on, ask for another chore. */
export type EndAct = 'rest' | 'start' | 'more' | 'done' | 'chore'

/** What a block's end can be answered with, `then` being the desk as it is once it has turned over. */
function actsOf(ended: Block, then: MayorlyState): EndAct[] {
  const { block: next, plan, status } = then.desk
  const waits = status === 'ready'
  if (ended.kind === 'rest') return next && waits ? ['start'] : []
  const rests = next?.kind === 'rest'
  const has = ended.kind === 'leisure' ? then.leisure.some((x) => x.id === ended.leisureId && x.archivedAt === null) : then.entries.some((e) => e.id === ended.entryId && e.doneAt === null)
  return [
    ...(rests && waits ? ['rest' as const] : []),
    // The rest after a superset's block leads to its next slot, so there is no going on with that one.
    ...(rests && plan?.mode !== 'superset' && (ended.kind === 'focus' || balance(then) >= COUCH_COINS_PER_TOMATO) ? ['more' as const] : []),
    ...(has ? ['done' as const] : []),
    ...(rests && askedChore(then)?.others.length ? ['chore' as const] : []),
  ]
}

const minutes = (b: Block | null) => (b?.durationMs ? Math.round(b.durationMs / 60_000) : 0)

function nameOf(s: MayorlyState, b: Block | null): string {
  if (!b) return ''
  if (b.kind === 'leisure') return s.leisure.find((x) => x.id === b.leisureId)?.title ?? 'the couch'
  return s.entries.find((e) => e.id === b.entryId)?.title ?? s.ledgers.find((l) => l.id === b.ledgerId)?.name ?? 'the desk'
}

/** The desk from now on, up to twelve hours or twelve endings: every block end, and the blocks, the one under way first. */
export interface Ahead {
  ends: Ending[]
  blocks: Stretch[]
  /** The desk runs on past the last of them: more would ring than was looked for. */
  goesOn: boolean
}

/** Every block end from now on, as the desk will run it. `max`: how many it looks for; each is a step of the state. */
export const endings = (s: MayorlyState, now: number, device: string, max = MAX): Ending[] => ahead(s, now, device, max).ends

/** The same with its blocks. Run on what can matter to it, or every start and every switch on a phone would copy years, a dozen times over. */
export const ahead = (s: MayorlyState, now: number, device: string, max = MAX): Ahead => forward(light(s), now, device, max)

/**
 * The state without the years behind it: the tasks that are done, and the time that went to them. What the desk may come
 * to stays, each with all of its time, since their tomatoes and coins are counted from that: the open tasks, the couch,
 * and whatever the desk and the supersets name. So does every coin, since the couch stops at the last one.
 */
export function light(s: MayorlyState): MayorlyState {
  const named = new Set<unknown>()
  JSON.stringify([s.desk, s.supersets], (_key, v: unknown) => (named.add(v), v))
  const entries = s.entries.filter((e) => e.doneAt === null || named.has(e.id))
  const tasks = new Set([...entries, ...s.leisure.filter((x) => x.archivedAt === null || named.has(x.id))].map((x) => x.id))
  const segments = s.segments.filter((x) => x.end === null || named.has(x.sittingId) || tasks.has(x.entryId ?? x.leisureId ?? ''))
  // How long a tomato was goes by the sitting.
  const sat = new Set(segments.map((x) => x.sittingId))
  return { ...s, entries, segments, sittings: s.sittings.filter((x) => named.has(x.id) || sat.has(x.id)) }
}

/** The run itself, on the state it is given. */
export function forward(s: MayorlyState, now: number, device: string, max = MAX): Ahead {
  const out: Ending[] = []
  const blocks: Stretch[] = []
  let st = s
  let n = 0
  const ctx = (at: number) => ({ now: at, newId: () => `sim-${n++}`, random: () => 0.5, device })
  for (let i = 0; i < max; i++) {
    const d = st.desk
    const end = stopsAt(st)
    if (d.status !== 'running' || !d.block) break
    blocks.push({ kind: d.block.kind, start: st.segments.findLast((x) => x.end === null)?.start ?? d.runStartedAt ?? now, end })
    if (end === null || end - now > HORIZON_MS) break
    const ended = d.block
    st = reduce(st, { type: 'desk/tick' }, ctx(end)).state
    const next = st.desk.block
    const going = st.desk.status === 'running'
    const title = ended?.kind === 'focus' ? 'Focus done' : ended?.kind === 'rest' ? 'Rest over' : 'Couch time is up'
    let body: string
    if (!next || st.desk.status === 'idle') body = 'The sitting is complete.'
    else if (next.kind === 'rest') {
      // The rest asks for a chore as it begins, so its notification names the one the app will show.
      const asked = askedChore(st)
      body = `${going ? `Rest ${minutes(next)} min.` : 'Start the rest when you are ready.'}${asked ? (asked.chore ? ` Chore: ${asked.chore.title}.` : ' Pick a chore.') : ''}`
    }
    else if (next.kind === 'leisure') body = going ? `${nameOf(st, next)}, ${minutes(next)} min.` : `Next: ${nameOf(st, next)}.`
    else body = going ? `Back to ${nameOf(st, next)}.` : `Next: ${nameOf(st, next)}. Start when you are ready.`
    if (end <= now) continue
    const acts = actsOf(ended, st)
    const of = ended.kind === 'leisure' ? ended.leisureId : ended.entryId
    out.push({ at: end, title, body, ended: ended.kind, ...(acts.length ? { acts } : {}), ...(acts.includes('done') && of ? { of } : {}) })
  }
  return { ends: out, blocks, goesOn: st.desk.status === 'running' && stopsAt(st) !== null }
}

