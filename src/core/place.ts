import { cut } from './format'
import type { Entry, MayorlyState, TaskPlace } from './model'
import { foldSearch } from './selectors'

// Where a task rings (`place` on an entry): a name, a point, how far round it and whether that is on the way in or out. It is
// picked on an iPhone, which is what rings there; a computer shows it, takes it off, and knows it again by its name. Pure.

const NAME_LONG = 80
/** How far round the point still counts, in the three steps the phone offers. iOS tells nothing much finer than the first. */
export const PLACE_STEPS = [{ id: 'here', label: 'Right here', m: 100 }, { id: 'around', label: 'Around here', m: 300 }, { id: 'hood', label: 'The neighbourhood', m: 1000 }] as const
const [NEAREST, , FARTHEST] = PLACE_STEPS.map((x) => x.m)
/** The step a radius is nearest to, for one that came from somewhere else. */
export const stepOfPlace = (radius: number): (typeof PLACE_STEPS)[number] => PLACE_STEPS.reduce((best, x) => (Math.abs(x.m - radius) < Math.abs(best.m - radius) ? x : best))

/** About a metre: nobody's front door is known any finer than that. */
const fine = (x: number) => Math.round(x * 1e5) / 1e5
/** A place as it should be, or null for what is none. */
export function cleanPlace(raw: unknown): TaskPlace | null {
  const p = raw as Partial<TaskPlace> | null | undefined
  if (!p || typeof p !== 'object') return null
  const name = typeof p.name === 'string' ? cut(p.name.replace(/[\s\p{Cc}]+/gu, ' ').trim(), NAME_LONG) : ''
  const { lat, lng } = p
  if (!name || typeof lat !== 'number' || typeof lng !== 'number' || !(Math.abs(lat) <= 90) || !(Math.abs(lng) <= 180)) return null
  const radius = typeof p.radius === 'number' && Number.isFinite(p.radius) ? Math.round(Math.min(FARTHEST, Math.max(NEAREST, p.radius))) : PLACE_STEPS[1].m
  return { name, lat: fine(lat), lng: fine(lng), radius, on: p.on === 'leave' ? 'leave' : 'arrive' }
}

/** "arriving at Home", "leaving Work": what a row says, and all that anybody outside the account is told of it. */
export const placeSaid = (p: Pick<TaskPlace, 'name' | 'on'>): string => (p.on === 'leave' ? `leaving ${p.name}` : `arriving at ${p.name}`)

/**
 * The places tasks have or had, the newest task's first, each once: what is offered before anybody has to search again. Worked
 * out from the tasks and what is in the trash, so there is no list of them to look after, or to forget to clear.
 */
export function placesKnown(s: Pick<MayorlyState, 'entries' | 'trash'>, most = 8): TaskPlace[] {
  const out: TaskPlace[] = []
  const had = new Set<string>()
  for (const e of [...s.entries, ...s.trash].filter((x): x is Entry & { place: TaskPlace } => !!x.place).sort((a, b) => b.createdAt - a.createdAt)) {
    const key = foldSearch(e.place.name)
    if (had.has(key)) continue
    had.add(key)
    out.push(e.place)
    if (out.length === most) break
  }
  return out
}

/** One of those by its name, as it is typed on a computer or said to an assistant: all of the name, or null. A place nobody has picked yet has no point to ring at. */
export function placeNamed(s: Pick<MayorlyState, 'entries' | 'trash'>, name: string): TaskPlace | null {
  const q = foldSearch(name)
  return q ? placesKnown(s, Infinity).find((p) => foldSearch(p.name) === q) ?? null : null
}

/** What is typed in a box of places: "Home", "leaving Work", "when I get to the garden centre". '' is nowhere (null); undefined for a place that is not known. */
export function typedPlace(s: Pick<MayorlyState, 'entries' | 'trash'>, text: string): TaskPlace | null | undefined {
  const said = text.replace(/\s+/g, ' ').trim()
  if (!said || /^(?:none|no|nowhere|off|anywhere)$/i.test(said)) return null
  // A place may be called "At the lake", so its own name comes first.
  const whole = placeNamed(s, said)
  if (whole) return whole
  const m = /^(?:when i(?:'m| am)? )?(?:(leave|leaving|on leaving|out of)|(?:arrive|arriving|get|on arriving|at|in|to)(?: (?:at|to|in|home to))?) (.+)$/i.exec(said)
  const p = m && placeNamed(s, m[2])
  return p ? { ...p, on: m[1] ? 'leave' : 'arrive' } : undefined
}
