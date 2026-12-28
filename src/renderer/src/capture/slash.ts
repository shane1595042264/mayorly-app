import { foldSearch, type Ledger } from '@core/index'
import { EXAMPLES } from '../../../shared/words'

// The orders a line that begins with / gives the desk, as Capture and Find list them. What each one takes and does is
// `plan` in Capture.tsx, which reads the whole line; this is only how they are found, and what a letter typed completes to.
// Pure.

export interface Slash {
  name: string
  /** Other names it answers to. */
  also: string[]
  /** What goes behind it, as an example: `needs` cannot do without, `may` can. */
  takes?: { how: 'needs' | 'may'; like: string }
  does: string
  /** What else one would type to find it. */
  words: string
}

export const SLASH: readonly Slash[] = [
  { name: 'flow', also: ['blitz'], does: 'Start the flow, one task after the other', words: 'start go down the list work begin' },
  { name: 'pomo', also: ['pomodoro'], takes: { how: 'may', like: 'home' }, does: 'Start the timer, on a ledger if you name one', words: 'start timer focus ledger begin' },
  { name: 'ss', also: ['superset'], takes: { how: 'needs', like: EXAMPLES.superset }, does: 'Start a superset of ledgers and minutes', words: 'rotation rounds start' },
  { name: 'hold', also: [], does: 'Hold the desk where it is', words: 'pause stop wait' },
  { name: 'go', also: ['resume'], does: 'Go on from the hold', words: 'continue unpause start' },
  { name: 'skip', also: [], does: 'Skip to the next block', words: 'next rest break' },
  { name: 'stand', also: [], does: 'Stand down and end the sitting', words: 'stop end finish down' },
  { name: 'cal', also: ['calendar'], takes: { how: 'needs', like: EXAMPLES.calendar }, does: 'Ask the clerk about the calendar', words: 'plan move schedule' },
]

const parts = (typed: string) => /^\/(\S*)(\s[\s\S]*)?$/.exec(typed.trimStart())
/** What goes behind it, with ledgers there are, where there are any. */
export function likeOf(o: Slash, ledgers: readonly Pick<Ledger, 'name'>[]): string {
  const [one, two] = ledgers.map((l) => l.name.toLowerCase())
  if (o.name === 'pomo' && one) return one
  return o.name === 'ss' && one ? `${one} 25, ${two ?? one} 10 x3` : o.takes?.like ?? ''
}

/** The order a line names in full, whatever stands behind it. */
export function slashNamed(typed: string): Slash | null {
  const cmd = parts(typed)?.[1].toLowerCase()
  return SLASH.find((o) => o.name === cmd || o.also.includes(cmd!)) ?? null
}

/** The orders that fit what is typed so far: by their names first, then by what they do. Only the one, once something stands behind it. */
export function slashList(typed: string): Slash[] {
  const m = parts(typed)
  if (!m) return []
  if (m[2] !== undefined) return SLASH.filter((o) => o === slashNamed(typed))
  const q = m[1].toLowerCase()
  const byName = SLASH.filter((o) => [o.name, ...o.also].some((n) => n.startsWith(q)))
  const named = slashNamed(typed)
  const words = (o: Slash) => foldSearch(`${o.does} ${o.words}`).split(' ')
  return [...new Set([...(named ? [named] : []), ...byName, ...SLASH.filter((o) => q.length > 1 && words(o).some((w) => w.startsWith(q)))])]
}

/** What Tab makes of the line: the name whole, with room for what it takes. What stands behind it already stays. */
export const slashTo = (o: Slash, typed: string): string => (slashNamed(typed) === o && parts(typed)?.[2]?.trim() ? typed : `/${o.name}${o.takes ? ' ' : ''}`)

/** What Enter does with one: the line to run, or what to put into the box where it cannot do without more. */
export function slashEnter(o: Slash, typed: string): { run: string } | { type: string } {
  const has = slashNamed(typed) === o ? parts(typed)?.[2]?.trim() : ''
  return has ? { run: typed } : o.takes?.how === 'needs' ? { type: `/${o.name} ` } : { run: `/${o.name}` }
}
