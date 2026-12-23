import { askedChore, blockEndsAt, reduce, type Block, type MayorlyState } from '@core/index'
import type { Stretch } from '../shared/eyes'

// Every block end from now on, as the desk will really run it: the reducer is run forward,
// tick by tick at each block's end, so auto-start, rests, rounds and a sitting that ends all
// come out as they will. Pure, so it can be tested; notify.ts turns these into notifications.

const MAX = 12
const HORIZON_MS = 12 * 3_600_000

export interface Ending {
  at: number
  title: string
  body: string
  /** What kind of block ended, which picks the sound. */
  ended: 'focus' | 'rest' | 'leisure'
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
}

/** Every block end from now on, as the desk will run it. `max`: how many it looks for; each is a step of the whole state. */
export const endings = (s: MayorlyState, now: number, device: string, max = MAX): Ending[] => ahead(s, now, device, max).ends

export function ahead(s: MayorlyState, now: number, device: string, max = MAX): Ahead {
  const out: Ending[] = []
  const blocks: Stretch[] = []
  let st = s
  let n = 0
  const ctx = (at: number) => ({ now: at, newId: () => `sim-${n++}`, random: () => 0.5, device })
  for (let i = 0; i < max; i++) {
    const d = st.desk
    const end = blockEndsAt(st)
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
    if (end > now) out.push({ at: end, title, body, ended: ended?.kind === 'rest' ? 'rest' : ended?.kind === 'leisure' ? 'leisure' : 'focus' })
  }
  return { ends: out, blocks }
}

