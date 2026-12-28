import type { Entry, Epoch, Id, MayorlyState, Recipe, RecipeWhen } from '../core/model'
import { recipeAgain, recipeMakes, recipeTyped, recipeWhen } from './recipes'

// A recipe as it stands in the boxes of a form, and what those come to (pure): the deck's form (deck/RecipeForm.tsx) and
// the iPhone's (src/phone/ui/Recipes.tsx) read the same words the same way, and say the same of what is missing.

/** On its days, with a key of a computer's, or only when somebody asks for one, which is a template. */
export type RecipeKind = 'days' | 'key' | 'ask'

export interface RecipeBoxes {
  line: string
  name: string
  kind: RecipeKind
  /** How often, as it is typed: "every friday". */
  often: string
  /** HH:MM, as a time box has it. */
  time: string
  /** On US holidays too, where it goes by weekdays or work days. */
  holidays: boolean
  key: string
  /** With a key: on the desk at once. */
  start: boolean
  estimate: string
  notes: string
  /** One to a line. */
  steps: string
}

/** What a new one begins with when it is made from a task. */
export type RecipeLike = Pick<Recipe, 'line' | 'estimateMin' | 'notes' | 'steps'>

const two = (n: number) => String(n).padStart(2, '0')
const timeText = (min: number) => `${two(Math.floor(min / 60))}:${two(min % 60)}`
const minOf = (time: string): number | null => ((m) => (m ? Number(m[1]) * 60 + Number(m[2]) : null))(/^(\d\d):(\d\d)/.exec(time))

/** The boxes as the form opens: a recipe that is there, a new one like a task, or a new one of its own. */
export function recipeBoxes(was?: Recipe, like?: RecipeLike): RecipeBoxes {
  const of = was ?? like
  const timed = was && was.when.kind !== 'key' ? was.when : null
  return {
    line: of?.line ?? '',
    name: was && was.name !== was.line ? was.name : '',
    // One that is off makes nothing by itself and still can be asked for, which is a template: its days wait for the day it is on.
    kind: was?.when.kind === 'key' ? 'key' : was ? (was.enabled ? 'days' : 'ask') : like ? 'ask' : 'days',
    often: timed ? recipeTyped(timed) : 'weekdays',
    time: timeText(timed?.at ?? 9 * 60),
    holidays: timed?.kind === 'daily' ? timed.holidays : false,
    key: was?.when.kind === 'key' ? was.when.key : '',
    start: was?.when.kind === 'key' ? was.start : true,
    estimate: of?.estimateMin ? String(of.estimateMin) : '',
    notes: of?.notes ?? '',
    steps: of?.steps?.join('\n') ?? '',
  }
}

export interface RecipeSeen {
  /** When it would run by the words in the boxes; undefined while they cannot be read, and for one on a key. */
  read: Exclude<RecipeWhen, { kind: 'key' }> | undefined
  /** The recipe as it would be kept; null while it is not known when. Its line may still be empty. */
  next: Recipe | null
  /** What is missing, in a sentence; '' for nothing. */
  problem: string
  /** The next entry it would make, in words; '' for none. `ask` for one that only is made when asked for. */
  makes: string
}

/** What the boxes come to. `ask`: how one is asked for here, for a template. */
export function recipeSeen(s: MayorlyState, b: RecipeBoxes, o: { id: Id; was?: Recipe; now: Epoch; ask: string }): RecipeSeen {
  const at = minOf(b.time)
  const read = b.kind !== 'key' && at !== null ? recipeWhen(b.often, o.now, s.settings.calendar.tz, at, b.holidays) : undefined
  const when: RecipeWhen | null = b.kind === 'key' ? (b.key ? { kind: 'key', key: b.key } : null) : read ? recipeAgain(o.was?.when, read) : null
  const next = when && {
    id: o.id, when, line: b.line.trim(), name: b.name.trim(), estimateMin: Number(b.estimate) || null, start: b.kind === 'key' && b.start, notes: b.notes.trim(),
    steps: b.steps.split('\n').map((x) => x.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '').trim()).filter(Boolean),
    enabled: b.kind === 'ask' ? false : o.was?.when.kind === 'key' && b.kind === 'key' ? o.was.enabled : true, createdAt: o.was?.createdAt ?? o.now,
  }
  const problem = !b.line.trim() ? '' : b.kind === 'key' ? (b.key ? '' : 'Press the key it is made with.')
    : at === null ? 'Say at what time.' : !read ? 'Say how often as every friday, weekdays, every 2 weeks on mon, or monthly on the 1st.' : ''
  return { read, next, problem, makes: next ? (b.kind === 'ask' ? o.ask : recipeMakes(s, next, o.now)) : '' }
}

/** A time typed with how often goes into the box for it as the cursor leaves. */
export const settledBoxes = (read: NonNullable<RecipeSeen['read']>): Pick<RecipeBoxes, 'often' | 'time'> => ({ often: recipeTyped(read), time: timeText(read.at) })

/** What `recipe/update` is given of one that was changed in the boxes: all of them. */
export const recipePatch = ({ line, name, when, estimateMin, start, notes, steps, enabled }: Recipe) => ({ line, name, when, estimateMin, start, notes, steps, enabled })

/** A task kept as a recipe: its ledger in front of its name, its estimate, its notes and its checklist, none of it ticked. */
export const recipeLike = (s: MayorlyState, e: Pick<Entry, 'title' | 'ledgerId' | 'estimateMin' | 'notes' | 'subtasks'>): RecipeLike => {
  const ledger = s.ledgers.find((l) => l.id === e.ledgerId)
  return { line: `${ledger ? `${ledger.code}: ` : ''}${e.title}`, estimateMin: e.estimateMin, notes: e.notes, steps: (e.subtasks ?? []).map((x) => x.text) }
}
