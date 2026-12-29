import { choreNamed, choresOf, choreTitle, CHORES_CAP, CHORE_TITLE_MAX, cut, deriveCode, everOn, BATCH_MAX, cleanTag, cleanTags, LEDGER_CAP, sectionIdOf, sectionName, sectionNamed, withSection, type Action, type ImportItem, type ChoreRepeat, type Epoch, type GlyphName, type Id, type LedgerTheme, type Level, type MayorlyState, type Recipe, type Section, NOTES_MAX } from '../../core/index'
import type { Step } from '../lines'
import { distinctTheme } from '../themes'
import { zonedEpoch } from '../windows'
import { KIND_NAMES, noted, type Kind, type Priority, type Read, type Row, type When } from './rows'

// What the tasks of another app come to here (pure): where each of its projects goes, which of them are here already, what
// repeats, and the actions that make it so. Nothing is made before a person has seen it (`deck/ImportCard.tsx`).

export type { ImportItem }
export type ImportAction = Extract<Action, { type: 'entry/import' }>
export type PlanAction = Action

/** Where the tasks of a group go. `skip`: nowhere, they are left out. */
export type To = { kind: 'ledger'; id: Id } | { kind: 'new' } | { kind: 'tray' } | { kind: 'skip' }

/** What the person chose; what they did not, `planOf` does. */
export interface Choices {
  /** By a group's key. */
  to?: Record<string, To>
  /** The ones that are done as well. */
  done?: boolean
  /** The ones that are here already as well. */
  again?: boolean
  /** False: what stands under a heading the ledger does not have says so in its notes, and none is made. A paste asks for that, since nobody looks at it first. */
  sections?: boolean
  /** What repeats is a task that comes back (as it is unless chosen), a chore or a recipe where that holds all of it, or a task to do once. */
  repeats?: 'task' | 'back' | 'once'
}

/** Why a row is not brought in. */
export type LeftOut = 'done' | 'here' | 'before' | 'twice' | 'skip'
export interface Planned {
  row: Row
  as: 'task' | 'chore' | 'recipe' | null
  /** Set where `as` is null, and on what is brought in though it is here already. */
  why: LeftOut | null
}

export interface GroupPlan {
  key: string
  /** Null for what was in no project. */
  name: string | null
  to: To
  /** Of its rows: brought in, here already, and done (whether or not those come along). */
  coming: number
  here: number
  done: number
  /** The names of the first few that are brought in, to know the project by. */
  first: string[]
}

export interface Plan {
  groups: GroupPlan[]
  rows: Planned[]
  tasks: number
  chores: number
  recipes: number
  /** How many sections it makes, in the new ledgers and in those that are here. */
  sections: number
  /** Left out, by why. */
  out: Record<LeftOut, number>
  /** How many more ledgers the shelf has room for, those the plan makes counted. */
  room: number
  /** What is not brought in whole, each a sentence. */
  short: string[]
  /** In this order. The new ledgers come first, then their sections: the tasks name them by their ids. */
  actions: PlanAction[]
}

/** Small letters and single spaces: two titles that only differ in those are one. */
const same = (x: string) => x.toLowerCase().normalize('NFC').replace(/\s+/g, ' ').trim()

/** A short name for a text, the same each time (cyrb53): what the ids of an import are made of, so a file read twice adds nothing twice. */
function hash(text: string): string {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    a = Math.imul(a ^ c, 2654435761)
    b = Math.imul(b ^ c, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

/** The list every app starts with, where things wait to be sorted, as the tray is here. */
const INBOX = /^(?:inbox|tray|mayorly tray|tasks|my tasks|to-?do|to do|reminders|eingang|bo[i\u00ee]te de r[e\u00e9]ception|bandeja de entrada|entrada|posteingang|\u6536\u4ef6\u7bb1|\u6536\u96c6\u7bb1|\u5f85\u529e|\u63d0\u9192\u4e8b\u9879|\u6536\u4ef6\u5323|\u30a4\u30f3\u30dc\u30c3\u30af\u30b9|\uc218\uc2e0\ud568|\u0432\u0445\u043e\u0434\u044f\u0449\u0438\u0435)$/i

const GLYPHS: [RegExp, GlyphName][] = [
  [/\b(?:work|job|office|arbeit|travail|trabajo)\b|\u5de5\u4f5c/i, 'briefcase'], [/\b(?:home|house|household|haus|zuhause|maison|casa|chores)\b|\u5bb6/i, 'house'], [/\b(?:garden|plants?|yard|garten|jardin)\b|\u82b1/i, 'plant'], [/\b(?:shopping|groceries|errands?|einkauf\w*|courses|compras)\b|\u8d2d\u7269|\u8cfc\u7269/i, 'shopping-cart'],
  [/\b(?:money|finances?|budget|bills|taxes|finanzen|geld)\b|\u94b1|\u8d22|\u8ca1/i, 'wallet'], [/\b(?:school|study|studies|university|college|course|schule|uni)\b|\u5b66\u4e60|\u5b78\u7fd2|\u5b66\u6821/i, 'graduation-cap'], [/\b(?:health|fitness|gym|workout|gesundheit|sant\u00e9|salud)\b|\u5065\u5eb7|\u5065\u8eab/i, 'heartbeat'], [/\b(?:travel|trips?|vacation|holiday|reisen?|voyages?|viajes?)\b|\u65c5\u884c/i, 'airplane'],
  [/\b(?:books?|reading|b\u00fccher|livres?|libros?)\b|\u8bfb\u4e66|\u95b1\u8b80/i, 'book-open'], [/\b(?:music|musik|musique|m\u00fasica)\b|\u97f3\u4e50/i, 'music-notes'], [/\b(?:family|kids|children|familie|famille|familia)\b|\u5bb6\u5ead/i, 'users'], [/\b(?:car|auto|voiture|coche)\b|\u8f66/i, 'car'], [/\b(?:cooking|recipes|kitchen|meals)\b|\u53a8/i, 'cooking-pot'], [/\b(?:ideas?|someday)\b/i, 'lightbulb'], [/\b(?:code|coding|software|dev)\b/i, 'code'],
]

const LEVEL: Record<Priority, Level> = { high: 1, medium: 2, low: 3 }
const STEP_MAX = 160
const RECIPES_CAP = 40
/** When a recipe that was at no time of the day runs. */
const MORNING = 8 * 60

const epoch = (w: When | null, tz: string, end: boolean): Epoch | null => {
  if (!w) return null
  const [y, m, d] = w.day.split('-').map(Number)
  // A day alone is due by its last minute, as a due day is everywhere here, and begins with its first.
  return w.min === null ? zonedEpoch(tz, y, m, d, end ? 24 * 60 - 1 : 0) : zonedEpoch(w.zone ?? tz, y, m, d, w.min)
}

/** A step as the checklist keeps it: under another one with a dash for each, and ticked with its mark. */
const stepText = (s: Step) => cut(`${s.done ? '[x] ' : ''}${'- '.repeat(Math.min(6, s.depth))}${s.text.replace(/\s+/g, ' ').trim()}`, STEP_MAX)

const isWeekdays = (r: ChoreRepeat) => r.every === 'week' && r.n === 1 && r.days.length === 5 && !r.days.includes(0) && !r.days.includes(6)

/** What a kind of file calls the lists in it. */
const LISTS: Partial<Record<Kind, [string, string]>> = { todoist: ['project', 'projects'], things: ['project', 'projects'], taskpaper: ['project', 'projects'], ticktick: ['list', 'lists'], google: ['list', 'lists'], ics: ['list', 'lists'], reminders: ['list', 'lists'], outlook: ['category', 'categories'], markdown: ['heading', 'headings'], text: ['heading', 'headings'] }
export const counted = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

/** What the file was: "Todoist, 212 tasks in 14 projects". */
export function whatItWas(r: Read): string {
  const groups = new Set(r.rows.map((x) => x.group && same(x.group)).filter(Boolean)).size
  const [one, many] = LISTS[r.kind] ?? ['group', 'groups']
  return `${KIND_NAMES[r.kind]}, ${counted(r.rows.length, 'task')}${groups ? ` in ${counted(groups, one, many)}` : ''}`
}

/** What the rows of a file come to, with what the person chose so far. The same rows, state and choices give the same plan. */
export function planOf(s: MayorlyState, read: Pick<Read, 'kind' | 'rows'>, choices: Choices, now: Epoch): Plan {
  const tz = s.settings.calendar.tz
  const app = KIND_NAMES[read.kind]
  const keyOf = (r: Row) => (r.group ? same(r.group) : '')

  // ---- The ids, made of the file alone ----
  const nth = new Map<string, number>()
  const idOf = (r: Row): Id => {
    if (r.key) return `import:${hash(`${read.kind}|${r.key}`)}`
    const name = `${read.kind}|${keyOf(r)}|${same(r.title)}`
    const n = (nth.get(name) ?? 0) + 1
    nth.set(name, n)
    return `import:${hash(n > 1 ? `${name}|${n}` : name)}`
  }
  const taken = new Set([...s.entries, ...s.trash, ...s.recipes].map((x) => x.id))
  const open = new Set([...s.entries.filter((e) => e.doneAt === null).map((e) => same(e.title)), ...s.leisure.filter((x) => x.archivedAt === null).map((x) => same(x.title))])
  const cleared = new Set(s.entries.filter((e) => e.doneAt !== null).map((e) => same(e.title)))
  const recipes = new Set(s.recipes.map((r) => same(r.line.replace(/^[\w-]+:\s*/, ''))))
  const inTray = (r: Row) => (r.group && !INBOX.test(r.group.trim()) ? `${r.group}: ${r.title}` : r.title)
  const whyHere = (r: Row, id: Id): LeftOut | null =>
    taken.has(id) ? 'before' : r.done ? (cleared.has(same(r.title)) ? 'here' : null) : [r.title, inTray(r)].some((t) => open.has(same(t))) || choreNamed(choresOf(s), choreTitle(r.title)) || recipes.has(same(r.title)) ? 'here' : null

  const seen = new Set<string>()
  const existing = new Set(s.ledgers.flatMap((l) => [same(l.name), same(l.code)]))
  const projects = new Set(read.rows.filter((r) => r.group && !existing.has(keyOf(r)) && !INBOX.test(r.group) && (!r.done || choices.done)).map(keyOf))
  const crowded = projects.size > LEDGER_CAP - s.ledgers.length
  const rows = read.rows.map((original) => {
    const row = crowded && original.area && projects.has(keyOf(original))
      ? { ...original, group: original.area, section: [original.group, original.section].filter(Boolean).join(' / ') }
      : original
    const id = idOf(original)
    // The very same line twice in one list, day and notes and all.
    const all = [keyOf(row), same(row.title), row.due?.day, row.notes, row.done].join('|')
    const twice = !row.key && seen.has(all)
    seen.add(all)
    return { row, id, key: keyOf(row), why: whyHere(row, id) ?? (twice ? ('twice' as const) : null) }
  })
  /** Whether a row is one to bring in, wherever its group goes. */
  const wanted = (x: (typeof rows)[number]) => (!x.row.done || choices.done === true) && (x.why === null || choices.again === true)

  // ---- Where each group goes ----
  const groups = new Map<string, { name: string | null; of: typeof rows }>()
  for (const x of rows) {
    const g = groups.get(x.key) ?? { name: x.row.group, of: [] }
    g.of.push(x)
    groups.set(x.key, g)
  }
  let room = LEDGER_CAP - s.ledgers.length
  const ledgerId = (key: string): Id => `import:ledger:${hash(key)}`
  const to = new Map<string, To>()
  const bySize = [...groups].sort(([, a], [, b]) => b.of.filter(wanted).length - a.of.filter(wanted).length)
  // What the person said comes first: a ledger they ask for has the room before one that is only proposed.
  for (const [key, { name }] of bySize) {
    const said = choices.to?.[key]
    if (!said) continue
    const fits = said.kind === 'ledger' ? s.ledgers.some((l) => l.id === said.id) : said.kind !== 'new' || (name !== null && room > 0)
    if (fits && said.kind === 'new') room--
    to.set(key, fits ? said : { kind: 'tray' })
  }
  for (const [key, { name, of }] of bySize) {
    if (to.has(key)) continue
    const mine = name === null ? undefined : s.ledgers.find((l) => l.id === ledgerId(key)) ?? s.ledgers.find((l) => same(l.name) === key) ?? s.ledgers.find((l) => same(l.code) === key)
    if (mine) to.set(key, { kind: 'ledger', id: mine.id })
    else if (name !== null && !INBOX.test(name.trim()) && room > 0 && of.some(wanted)) {
      to.set(key, { kind: 'new' })
      room--
    } else to.set(key, { kind: 'tray' })
  }

  // ---- The new ledgers ----
  const actions: PlanAction[] = []
  const codes = s.ledgers.map((l) => l.code)
  const themes: (LedgerTheme | undefined)[] = s.ledgers.map((l) => l.theme)
  const made = new Map<string, { id: Id; code: string }>()
  for (const [key, { name, of }] of groups) {
    if (to.get(key)!.kind !== 'new' || !of.some(wanted)) continue
    const id = ledgerId(key)
    const code = deriveCode(name!, codes)
    const theme = distinctTheme(themes)
    codes.push(code)
    themes.push(theme)
    made.set(key, { id, code })
    const create: Action = { type: 'ledger/create', id, name: cut(name!.replace(/\s+/g, ' ').trim(), 60), code, criterion: `What was in "${cut(name!.trim(), 60)}" in ${app}.`, glyph: GLYPHS.find(([re]) => re.test(name!))?.[1] ?? 'folder', theme }
    actions.push(create)
  }
  const ledgerOf = (key: string): { id: Id; code: string; name: string } | null => {
    const at = to.get(key)!
    if (at.kind === 'new') return made.has(key) ? { ...made.get(key)!, name: groups.get(key)!.name! } : null
    return at.kind === 'ledger' ? s.ledgers.find((l) => l.id === at.id) ?? null : null
  }

  // ---- Their sections ----
  const headings: Action[] = []
  const shelves = new Map<Id, Section[]>(s.ledgers.map((l) => [l.id, l.sections ?? []]))
  /** The section of a ledger that a heading of the file is: the one of its name, one an import made that is called something else by now, or a new one while there is room. */
  const sectionFor = (l: { id: Id; name: string }, heading: string): Id | null => {
    const list = shelves.get(l.id) ?? []
    const name = sectionName(heading)
    const is = sectionNamed(list, name) ?? list.find((x) => x.id === sectionIdOf(l.id, name))
    if (is || choices.sections === false) return is?.id ?? null
    const more = withSection({ ...l, sections: list }, name)
    const made = more.find((x) => !list.includes(x))
    if (!made) return null
    shelves.set(l.id, more)
    headings.push({ type: 'section/add', ledgerId: l.id, name: made.name, id: made.id })
    return made.id
  }

  // ---- The rows ----
  const items: ImportItem[] = []
  const back: Action[] = []
  const planned: Planned[] = []
  const names = new Set(choresOf(s).map((c) => c.title.toLowerCase()))
  const used = new Set(taken)
  const cutShort = { notes: 0, steps: 0, bare: 0 }
  let [chores, made_] = [0, 0]
  const coming = new Map<string, string[]>()
  const put = (key: string, p: Planned) => {
    planned.push(p)
    if (p.as === null) return
    const have = coming.get(key)
    if (have) have.push(p.row.title)
    else coming.set(key, [p.row.title])
  }
  for (const { row, id: own, key, why } of rows) {
    const at = to.get(key)!
    const skip: LeftOut | null = at.kind === 'skip' ? 'skip' : row.done && choices.done !== true ? 'done' : why !== null && choices.again !== true ? why : null
    if (skip) {
      put(key, { row, as: null, why: skip })
      continue
    }
    // Once more, though it is here: under a name of its own.
    let id = own
    for (let n = 2; used.has(id); n++) id = `${own}:${n}`
    used.add(id)
    const ledger = ledgerOf(key)

    // What a chore or a recipe has no place for stays with a task: they keep a name and their days, and nothing else.
    const plain = !row.someday && !row.notes && !row.checklist.length && !row.link && !row.remindAt && !row.place
    if (row.repeat?.as && !row.done && choices.repeats === 'back' && plain) {
      const as = row.repeat.as
      const extra = row.tags.length > 0 || row.section !== null || row.priority !== null
      if (isWeekdays(as) && ledger && made_ < RECIPES_CAP - s.recipes.length) {
        const recipe: Recipe = { id, name: cut(row.title, 120), when: { kind: 'daily', days: 'weekdays', at: row.due?.min ?? MORNING, holidays: false }, line: cut(`${ledger.code}: ${row.title}`, 160), estimateMin: row.estimateMin, start: false, enabled: true, createdAt: now }
        back.push({ type: 'recipe/add', recipe })
        made_++
        if (extra) cutShort.bare++
        put(key, { row, as: 'recipe', why })
        continue
      }
      const title = choreTitle(row.title)
      // What repeats at work is no chore: a rest would ask for it.
      const work = ledger !== null && s.settings.calendar.work.ledgerIds.includes(ledger.id)
      if (!work && row.title.length <= CHORE_TITLE_MAX && !names.has(title.toLowerCase()) && names.size < CHORES_CAP) {
        names.add(title.toLowerCase())
        back.push({ type: 'chore/add', title, repeat: as, ...(row.due ? { due: row.due.day } : {}) })
        chores++
        if (extra || row.estimateMin) cutShort.bare++
        put(key, { row, as: 'chore', why })
        continue
      }
    }

    const tray = at.kind === 'tray' || !ledger
    const named = tray && row.group !== null && !INBOX.test(row.group.trim())
    const sectionId = !tray && row.section ? sectionFor(ledger!, row.section) : null
    // A heading there was no room for, or one longer than a section's name, is kept in the notes.
    const heading = sectionId !== null && same(sectionName(row.section)) === same(row.section!) ? null : row.section
    const was = [tray || !row.group || same(ledger!.name) === key ? null : row.group, heading].filter(Boolean).join(' / ')
    // Comes back by itself, but where Mayorly has no such days: then its notes say how often.
    const again = !row.done && choices.repeats !== 'once' ? row.repeat?.as ?? null : null
    // What cannot be a tag here, a number or one too many, is kept in the notes.
    const tags = cleanTags(row.tags)
    const untagged = row.tags.filter((t) => !tags.includes(cleanTag(t)))
    const about = [
      row.link, was && `Was in: ${was}`, untagged.length > 0 && `Tags: ${untagged.join(', ')}`, row.repeat && !again && `Repeats: ${row.repeat.words}`,
    ].filter(Boolean).join('\n')
    const body = cut(row.notes, Math.max(0, NOTES_MAX - (about ? cut(about, NOTES_MAX).length + 2 : 0)))
    if (body.length < row.notes.length) cutShort.notes++
    if (row.checklist.some((x) => x.text.length > STEP_MAX - 10)) cutShort.steps++
    const due = epoch(row.due, tz, true)
    const from = epoch(row.notBefore, tz, false)
    const createdAt = epoch(row.createdAt, tz, false)
    const remindAt = epoch(row.remindAt ?? null, tz, false)
    const doneAt = row.done ? Math.min(now, epoch(row.doneAt, tz, false) ?? now) : null
    items.push({
      id, title: named ? inTray(row) : row.title, ledgerId: ledger?.id ?? null, notes: cut(noted(body, about), NOTES_MAX),
      due, notBefore: from !== null && due !== null && from >= due ? null : from,
      checklist: row.checklist.map(stepText).filter(Boolean), estimateMin: row.estimateMin, rush: !!row.rush && !row.done,
      ...(row.someday && !row.done ? { someday: true } : {}),
      ...(row.priority ? { level: LEVEL[row.priority] } : {}), ...(sectionId ? { sectionId } : {}),
      ...(again ? { repeat: again } : {}), ...(remindAt !== null ? { remindAt } : {}), ...(row.place ? { place: row.place } : {}), ...(tags.length ? { tags } : {}),
      ...(createdAt !== null && createdAt <= now ? { createdAt } : {}), ...(doneAt === null ? {} : { doneAt }),
    })
    put(key, { row, as: 'task', why })
  }
  if (items.length) back.push({ type: 'entry/import', items })
  actions.push(...headings, ...back)

  const out: Record<LeftOut, number> = { done: 0, here: 0, before: 0, twice: 0, skip: 0 }
  for (const p of planned) if (p.as === null) out[p.why!]++
  const short = [
    cutShort.notes > 0 && `${counted(cutShort.notes, 'note')} longer than ${NOTES_MAX.toLocaleString('en-US')} characters, cut there.`,
    cutShort.steps > 0 && `${counted(cutShort.steps, 'checklist')} with lines too long to keep whole.`,
    cutShort.bare > 0 && `${counted(cutShort.bare, 'repeating one')} keeping only the name and the days.`,
  ].filter((x): x is string => !!x)

  return {
    rows: planned, tasks: items.length, chores, recipes: made_, sections: headings.length, out, room, short, actions,
    groups: [...groups].map(([key, { name, of }]) => ({
      key, name, to: to.get(key)!,
      coming: coming.get(key)?.length ?? 0,
      first: coming.get(key)?.slice(0, 4) ?? [],
      here: of.filter((x) => x.why !== null).length,
      done: of.filter((x) => x.row.done).length,
    })).sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || b.coming - a.coming),
  }
}

/** What was brought in, said once it is: "Imported 200 tasks into 5 ledgers, 12 of them in the tray, and 3 chores." */
export function doneWords(p: Plan): string {
  const items = p.actions.flatMap((a) => (a.type === 'entry/import' ? a.items : []))
  const ledgers = new Set(items.map((x) => x.ledgerId).filter(Boolean)).size
  const tray = items.filter((x) => x.ledgerId === null && x.doneAt === undefined).length
  const parts = [
    items.length > 0 && `${counted(items.length, 'task')}${ledgers ? ` into ${counted(ledgers, 'ledger')}${tray ? `, ${tray} of them in the tray` : ''}` : ' into the tray'}`,
    p.chores > 0 && counted(p.chores, 'chore'),
    p.recipes > 0 && counted(p.recipes, 'recipe'),
  ].filter((x): x is string => !!x)
  if (!parts.length) return 'Nothing was imported.'
  return `Imported ${parts.length < 2 ? parts[0] : `${parts.slice(0, -1).join(', ')}${parts.length > 2 || parts[0].includes(',') ? ',' : ''} and ${parts.at(-1)}`}.`
}

/** So many as one step takes. */
const inPieces = (ids: Id[]) => Array.from({ length: Math.ceil(ids.length / BATCH_MAX) }, (_, i) => ids.slice(i * BATCH_MAX, (i + 1) * BATCH_MAX))

/** An import taken back (Undo): what it made and nobody worked on since goes, the tasks to the trash, and a new ledger or section once nothing is on it. */
export function takenBack(p: { actions: PlanAction[] }, s: MayorlyState): Action[] {
  const ids = new Set(p.actions.flatMap((a) => (a.type === 'entry/import' ? a.items.map((x) => x.id) : [])))
  const going = s.entries.filter((e) => ids.has(e.id) && !everOn(s, e.id))
  const gone = new Set(going.map((e) => e.id))
  const titles = new Set(p.actions.flatMap((a) => (a.type === 'chore/add' ? [a.title.toLowerCase()] : [])))
  const recipes = new Set(p.actions.flatMap((a) => (a.type === 'recipe/add' ? [a.recipe.id] : [])))
  const ledgers = new Set(p.actions.flatMap((a) => (a.type === 'ledger/create' && 'id' in a ? [a.id] : [])))
  const sections = new Set(p.actions.flatMap((a) => (a.type === 'section/add' && a.id ? [a.id] : [])))
  const couch = p.actions.flatMap((a) => (a.type === 'leisure/add' ? [same(a.title)] : []))
  const left = s.entries.filter((e) => !gone.has(e.id))
  const goes = (l: { id: Id }) => ledgers.has(l.id) && !left.some((e) => e.ledgerId === l.id)
  return [
    ...inPieces(going.map((e) => e.id)).map((some): Action => ({ type: 'entry/batch', ids: some, to: 'delete' })),
    ...choresOf(s).filter((c) => titles.has(c.title.toLowerCase()) && c.doneAt === null).map((c): Action => ({ type: 'chore/remove', id: c.id })),
    ...s.recipes.filter((r) => recipes.has(r.id)).map((r): Action => ({ type: 'recipe/remove', id: r.id })),
    ...s.leisure.filter((x) => couch.includes(same(x.title)) && x.archivedAt === null && !s.segments.some((seg) => seg.leisureId === x.id)).map((x): Action => ({ type: 'leisure/delete', id: x.id })),
    ...s.ledgers.flatMap((l) => (goes(l) ? [] : (l.sections ?? []).filter((x) => sections.has(x.id) && !left.some((e) => e.sectionId === x.id)).map((x): Action => ({ type: 'section/remove', ledgerId: l.id, id: x.id })))),
    ...s.ledgers.filter(goes).map((l): Action => ({ type: 'ledger/delete', id: l.id })),
  ]
}
