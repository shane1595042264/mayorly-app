import { cleanTags } from './facts'
import { cut } from './format'
import type { Fill } from './clerk'
import type { Entry, FillKind, Id, Ledger, MayorlyState, Subtask } from './model'
import { cleanLevel, levelText } from './levels'
import { sectionIn } from './sections'

// What the AI clerk fills in of a new task beside its ledger (pure): how much it matters, the heading it stands under, the
// person's own tags, how long it takes and its steps. Only where the task has none of it, so what somebody wrote or chose
// always stands. Which parts those were is kept on the task (`filled`) until somebody changes them; changed soon after, it
// teaches a house rule, as moving a task to another ledger does.

export const FILL_KINDS: readonly FillKind[] = ['level', 'section', 'tags', 'estimate', 'steps']
/** What each is called on the screen. */
export const FILL_NAMES: Record<FillKind, string> = { level: 'Priority', section: 'Section', tags: 'Tags you use', estimate: 'How long it takes', steps: 'Steps' }

/** Which of them somebody lets it fill in: what is missing or no yes or no is as in `base`. */
export const cleanFills = (raw: unknown, base: Record<FillKind, boolean>): Record<FillKind, boolean> =>
  Object.fromEntries(FILL_KINDS.map((k) => [k, ((v) => (typeof v === 'boolean' ? v : base[k]))((raw as Partial<Record<FillKind, unknown>> | null | undefined)?.[k])])) as Record<FillKind, boolean>
/** Those it fills in now: none of them with the whole of it off. */
export const fillsNow = (c: { fill?: boolean; fills?: Partial<Record<FillKind, boolean>> } | undefined): FillKind[] => (c?.fill ? FILL_KINDS.filter((k) => c.fills?.[k]) : [])

/** The most tags and steps it puts on one, and how long a step may be. */
export const FILL_TAGS = 3
export const FILL_STEPS = 8
const STEP_LONG = 160
/** A step of the clerk's has the same id on every device, so two that filled in one task have filled it in once. */
const stepId = (e: Pick<Entry, 'id'>, n: number): Id => `${e.id}:step:${n}`
const isStep = (e: Pick<Entry, 'id'>, t: Subtask) => t.id.startsWith(`${e.id}:step:`)

/** What of it goes onto this task, and which parts those are. */
export function fillFor(e: Entry, fill: Fill | undefined, ledgers: readonly Pick<Ledger, 'id' | 'sections'>[], may: readonly FillKind[]): Partial<Entry> | null {
  if (!fill || typeof fill !== 'object') return null
  const out: Partial<Entry> = {}
  const did: FillKind[] = []
  const put = (kind: FillKind, patch: Partial<Entry> | null | false) => {
    if (!patch || !may.includes(kind)) return
    Object.assign(out, patch)
    did.push(kind)
  }
  const level = cleanLevel(fill.level)
  put('level', !!level && !e.level && { level })
  const sectionId = e.sectionId ? null : sectionIn(ledgers, e.ledgerId, fill.sectionId)
  put('section', !!sectionId && { sectionId })
  const tags = e.tags?.length ? [] : cleanTags(fill.tags).slice(0, FILL_TAGS)
  put('tags', tags.length > 0 && { tags })
  const n = Number(fill.estimateMin)
  put('estimate', e.estimateMin === null && Number.isFinite(n) && n >= 1 && n <= 24 * 60 && { estimateMin: Math.round(n) })
  const steps = e.subtasks?.length ? [] : (Array.isArray(fill.steps) ? fill.steps : []).flatMap((x) => (typeof x === 'string' && x.trim() ? [cut(x.replace(/\s+/g, ' ').trim(), STEP_LONG)] : [])).slice(0, FILL_STEPS)
  put('steps', steps.length > 1 && { subtasks: steps.map((text, i) => ({ id: stepId(e, i + 1), text, done: false })) })
  return did.length ? { ...out, filled: FILL_KINDS.filter((k) => did.includes(k) || e.filled?.includes(k)) } : null
}

/** What takes it all off again: every part nobody touched since, and of its steps those still to do. */
export function unfilled(e: Entry): Partial<Entry> {
  const was = e.filled ?? []
  const left = e.subtasks?.filter((t) => t.done || !isStep(e, t))
  return {
    ...(was.includes('level') ? { level: null } : {}), ...(was.includes('section') ? { sectionId: null } : {}), ...(was.includes('tags') ? { tags: undefined } : {}),
    ...(was.includes('estimate') ? { estimateMin: null } : {}), ...(was.includes('steps') ? { subtasks: left?.length ? left : undefined } : {}), filled: undefined,
  }
}

/** How long after it was written down a change to what the clerk had filled in is a correction; later on, things have changed. */
export const CORRECTS_MS = 24 * 3_600_000

type Parts = Pick<Entry, 'level' | 'sectionId' | 'tags' | 'estimateMin'>
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
/** The parts the clerk had filled in and somebody has just changed. */
export function corrected(was: Parts, is: Parts, filled: readonly FillKind[]): FillKind[] {
  const changed: Partial<Record<FillKind, boolean>> = { level: !same(was.level || null, is.level || null), section: !same(was.sectionId || null, is.sectionId || null), tags: !same(was.tags ?? [], is.tags ?? []), estimate: !same(was.estimateMin, is.estimateMin) }
  return filled.filter((k) => changed[k])
}

/** What such a correction teaches, in words the clerk reads before it files anything. */
export function fillRule(s: Pick<MayorlyState, 'ledgers'>, e: Entry, kind: FillKind): string {
  const like = `Entries like "${e.title}"`
  if (kind === 'level') return e.level ? `${like} are ${levelText(e.level)}.` : `${like} have no priority.`
  if (kind === 'tags') return e.tags?.length ? `${like} are tagged ${e.tags.map((t) => `#${t}`).join(' ')}.` : `${like} have no tags.`
  if (kind === 'estimate') return e.estimateMin ? `${like} take about ${e.estimateMin} minutes.` : `${like} get no guess of how long they take.`
  const l = s.ledgers.find((x) => x.id === e.ledgerId)
  const under = l?.sections?.find((x) => x.id === e.sectionId)
  return `${like} go ${under ? `in the section ${under.name}` : 'in no section'}${l ? ` of ${l.name}` : ''}.`
}

/** What of it is still as the clerk filled it in, by name: "Priority, how long it takes". */
export const filledNames = (e: Pick<Entry, 'filled'>): string => (e.filled ?? []).map((k, i) => ((n) => (i ? n.toLowerCase() : n))(k === 'tags' ? 'Tags' : FILL_NAMES[k])).join(', ')

/** What was filled in, said after where a task went: "p2, under Repairs, #phone, about 45 min, 4 steps". */
export function filledSaid(s: Pick<MayorlyState, 'ledgers'>, e: Entry, but: readonly FillKind[] = []): string {
  const has = (k: FillKind) => !!e.filled?.includes(k) && !but.includes(k)
  const under = has('section') && s.ledgers.find((l) => l.id === e.ledgerId)?.sections?.find((x) => x.id === e.sectionId)
  const steps = has('steps') ? e.subtasks?.filter((t) => isStep(e, t)).length : 0
  return [
    has('level') && e.level && levelText(e.level), under && `under ${under.name}`, has('tags') && e.tags?.map((t) => `#${t}`).join(' '),
    has('estimate') && e.estimateMin && `about ${e.estimateMin} min`, steps && `${steps} steps`,
  ].filter(Boolean).join(', ')
}
