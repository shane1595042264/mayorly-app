import { cleanDay, cut, dueOf, dueText, epochOf, levelOf, levelSaid, placeInShelf, startAction, typedSection, type Action, type Epoch, type FoundTask, type Id, type ImportItem, type MayorlyState } from '../core/index'
import { taskAsked } from './voice'
import { findLedger } from './views'

// A mayorly:// link and what it comes to (pure): out of Shortcuts, Raycast, Alfred, a bookmark, a note in another app or a
// task's own notes, on a computer and on the phone alike. Whoever carries it out does no more than the step says.
//
//   mayorly://capture?text=call the dentist friday     a line, read as Capture reads one; without text the box opens
//   mayorly://add?title=&notes=&due=&ledger=&priority= a task just as it is written here, nothing read out of its title;
//                                                      ledger=home/garden is under a heading there
//   mayorly://start?task=                              onto the desk: a task by its name, or its id
//   mayorly://open?tab=  or  ?task=  or  ?ledger=      a page of the app, a task's own sheet, a ledger's list
//   mayorly://deck, plus, pause                        the main window, the swap menu, pause and resume
//   mayorly://desk, mayorly://task/<id>                as the iPhone's widgets open the timer and a task
//
// Any page can open a link, and a person who once said "always" to their browser is asked no more. So a link never clears,
// deletes, buys or changes anything that is there: it adds, it opens, and it starts what can be switched back from. A
// couch item costs coins, so no link sits down on one. What it cannot do it says, and does nothing.

/** The longest link that is read at all. */
const LONGEST = 8000
const TITLE = 500
const NOTES = 2000

/** The pages a link can open, and other words for each. */
export const PLACES = {
  flow: ['tasks', 'list'], today: [], plan: [], close: [], supersets: ['superset'], calendar: ['schedule'], shelf: ['ledgers'], chores: ['chore'],
  couch: ['leisure', 'sofa'], market: ['shop'], record: ['stats', 'statistics'], history: ['cleared', 'done', 'trash'], ai: ['plans'], settings: ['preferences'],
  keys: ['keymap', 'hotkeys', 'shortcuts'], news: ['changes', 'whatsnew'], desk: ['timer', 'deck'],
} as const satisfies Record<string, readonly string[]>
export type Place = keyof typeof PLACES
/** Each as the list of everything has it (shared/commands.ts); the desk itself is no page of the deck, which opens where it was. */
export const DECK_PLACE: Record<Place, string | null> = {
  flow: 'go:Flow', today: 'go:today', plan: 'go:plan', close: 'go:close', supersets: 'go:supersets', calendar: 'go:Calendar', shelf: 'go:Shelf', chores: 'go:Chores', couch: 'go:Leisure', market: 'go:market',
  record: 'go:Record', history: 'go:history', ai: 'go:AI', settings: 'at:timer', keys: 'go:keymap', news: 'go:news', desk: null,
}
/** The same on the phone, by the words its own ?tab= takes; what it has no page for is the nearest it has. */
export const PHONE_PLACE: Record<Place, 'desk' | 'ledgers' | 'chores' | 'calendar' | 'couch' | 'market' | 'ai' | 'settings'> = {
  flow: 'ledgers', today: 'ledgers', plan: 'ledgers', close: 'ledgers', supersets: 'desk', calendar: 'calendar', shelf: 'ledgers', chores: 'chores', couch: 'couch', market: 'market',
  record: 'desk', history: 'ledgers', ai: 'ai', settings: 'settings', keys: 'settings', news: 'settings', desk: 'desk',
}
export const placeOf = (word: string): Place | null => {
  const w = word.toLowerCase().replace(/[\s_-]+/g, '')
  return (Object.keys(PLACES) as Place[]).find((p) => p === w || (PLACES[p] as readonly string[]).includes(w)) ?? null
}

/** A link as it is written, before anybody looks at what is there. */
export type Link =
  | { is: 'capture'; text: string }
  | { is: 'add'; title: string; notes: string; due: string; ledger: string; priority: string }
  | { is: 'start'; task: string }
  | { is: 'open'; tab: string; task: string; ledger: string }
  | { is: 'deck' | 'plus' | 'pause' }
  | { is: 'never'; what: 'clear' | 'switch' }
  | { is: 'unknown'; what: string }

/** Marks that turn a line round, so that it reads as another than it is. */
const TURNS = /[\u202a-\u202e\u2066-\u2069]/g
/** What shows of it: no line or tab in the middle, and nothing that is no letter at all. */
const line = (text: string | null) => cut((text ?? '').replace(TURNS, '').replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(/ {2,}/g, ' ').trim(), TITLE)
const lines = (text: string | null) => cut((text ?? '').replace(TURNS, '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim(), NOTES)

/** A piece of an address as it was before it was put into one; as it is where that makes no sense. */
const whole = (piece: string) => {
  try {
    return decodeURIComponent(piece)
  } catch {
    return piece
  }
}

/** Null for what is no link of Mayorly's. */
export function parseLink(raw: string): Link | null {
  if (raw.length > LONGEST || !/^mayorly:/i.test(raw)) return null
  let u: URL
  try {
    u = new URL(raw)
  } catch {
    return null
  }
  // mayorly://add?..., mayorly:///add?... and mayorly:add?... are one.
  const [first, second] = u.pathname.replace(/^\/+/, '').split('/')
  const what = (u.hostname || first).toLowerCase()
  const under = u.hostname ? first : second
  const q = (name: string) => u.searchParams.get(name)
  if (what === 'capture') return { is: 'capture', text: line(q('text')) }
  if (what === 'add') return { is: 'add', title: line(q('title')), notes: lines(q('notes')), due: line(q('due')), ledger: line(q('ledger')), priority: line(q('priority')) }
  if (what === 'start') return { is: 'start', task: line(q('task')) }
  if (what === 'open') return { is: 'open', tab: line(q('tab')), task: line(q('task')), ledger: line(q('ledger')) }
  if (what === 'task') return { is: 'open', tab: '', task: line(q('id') ?? whole(under ?? '')), ledger: '' }
  if (what === 'desk') return { is: 'open', tab: 'desk', task: '', ledger: '' }
  if (what === 'deck' || what === 'plus' || what === 'pause') return { is: what }
  if (what === 'clear' || what === 'switch') return { is: 'never', what }
  return { is: 'unknown', what: cut(line(what), 24) }
}

/** What following it means now. `says` is for the pet, or the phone's toast. */
export type LinkStep =
  /** As if it had been typed into Capture. */
  | { do: 'capture'; text: string }
  /** The box, the main window, the swap menu. */
  | { do: 'show'; what: 'capture' | 'deck' | 'plus' }
  | { do: 'pause' }
  /** Added as it was written. `tray`: nobody said where, so the clerk may sort it. */
  | { do: 'add'; action: Extract<Action, { type: 'entry/import' }>; id: Id; tray: boolean; says: string }
  /** Null: the desk is running it already. */
  | { do: 'start'; action: Action | null; id: Id; says: string }
  | { do: 'open'; place: Place }
  | { do: 'openTask'; kind: 'e' | 'c'; id: Id }
  | { do: 'openLedger'; id: Id }
  | { do: 'no'; why: string }

const no = (why: string): LinkStep => ({ do: 'no', why })
const named = (title: string) => `'${title.length > 36 ? `${cut(title, 35)}…` : title}'`
const idOf = (f: FoundTask) => (f.kind === 'entry' ? f.entry.id : f.item.id)
const titleOf = (f: FoundTask) => (f.kind === 'entry' ? f.entry.title : f.item.title)

/** The task a link names: by its id, else by its name, which has to settle it by itself, since nobody is there to choose. */
function taskOf(s: MayorlyState, name: string): FoundTask | string {
  if (!name) return 'That link names no task'
  const id = name.replace(/^(?:entry|couch):/, '')
  const entry = s.entries.find((e) => e.id === id)
  if (entry) return entry.doneAt === null ? { kind: 'entry', entry } : `${named(entry.title)} is cleared already`
  const item = s.leisure.find((x) => x.id === id)
  if (item) return item.archivedAt === null ? { kind: 'leisure', item } : `${named(item.title)} is off the couch list`
  const gone = s.trash.find((e) => e.id === id)
  if (gone) return `${named(gone.title)} is in the trash`
  const is = taskAsked(s, name)
  if (is.kind === 'one' || is.kind === 'already') return is.task
  if (is.kind === 'many') return `${is.tasks.length} tasks go by ${named(name)}: the link has to say more of the name`
  return `No open task is called ${named(name)}`
}

/** As a calendar writes a time: a day, and one with its hour, in the person's zone or with an offset. A plus in an address comes as a space. */
const ISO = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:(Z)|([+ -])(\d{2}):?(\d{2}))?)?$/i
/** When it is due, by the clock of the calendar's zone: 2026-12-30, 2026-12-30T17:00, or as a due box takes it, "fri 5pm". Undefined for no time. */
function dueSaid(text: string, now: Epoch, tz: string): Epoch | null | undefined {
  const m = ISO.exec(text)
  if (!m) return dueOf(text, now, tz)
  const [, date, h, min, z, sign, zh, zm] = m
  const day = cleanDay(date)
  if (!day || Number(h ?? 0) > 23 || Number(min ?? 0) > 59) return undefined
  if (!z && !sign) return epochOf({ day, min: h ? Number(h) * 60 + Number(min) : null }, tz)
  const at = Date.parse(`${day}T${h}:${min}:00${z ? 'Z' : `${sign === '-' ? '-' : '+'}${zh}:${zm}`}`)
  return Number.isFinite(at) ? at : undefined
}

export function stepOfLink(s: MayorlyState, link: Link, now: Epoch, newId: () => Id): LinkStep {
  const tz = s.settings.calendar.tz
  switch (link.is) {
    case 'capture':
      return link.text ? { do: 'capture', text: link.text } : { do: 'show', what: 'capture' }
    case 'deck':
    case 'plus':
      return { do: 'show', what: link.is }
    case 'pause':
      return { do: 'pause' }
    case 'add': {
      if (!link.title) return no('That link has no title, so nothing was added')
      const due = link.due ? dueSaid(link.due, now, tz) : null
      // A ledger may be called so itself; else what is behind the slash is one of its sections.
      const [, first, under] = /^([^/>]+)[/>](.+)$/.exec(link.ledger) ?? []
      const plain = link.ledger ? findLedger(s, link.ledger) : 'tray'
      const ledger = plain ?? (first ? findLedger(s, first.trim()) : null)
      const into = ledger && ledger !== 'tray' ? ledger : null
      const section = !plain && into ? typedSection(into.sections ?? [], under) : null
      const level = levelOf(link.priority)
      const item: ImportItem = { id: newId(), title: link.title, ledgerId: into?.id ?? null, notes: link.notes, due: due ?? null, notBefore: null, checklist: [], estimateMin: null, rush: false, ...(level ? { level } : {}), ...(section ? { sectionId: section } : {}) }
      // What could not be read never costs the task: it is said, and the rest is as it was written.
      const missed = [due === undefined ? `no day in ${named(link.due)}` : '', ledger ? '' : `no ledger called ${named(link.ledger)}`, section === undefined || (!plain && ledger === 'tray') ? `no section called ${named(under.trim())}` : '', level === undefined ? `no priority in ${named(link.priority)}` : ''].filter(Boolean)
      return {
        do: 'add', action: { type: 'entry/import', items: [item] }, id: item.id, tray: !link.ledger,
        says: `Added ${named(link.title)} to ${placeInShelf(s, { ledgerId: item.ledgerId, sectionId: item.sectionId }, 'the tray')}${level ? `, ${levelSaid(level)}` : ''}${due ? `, due ${dueText(due, now, tz).text.replace(/^late, since /, '')}` : ''}${missed.length ? `. There is ${missed.join(', and ')}` : ''}`,
      }
    }
    case 'start': {
      const f = taskOf(s, link.task)
      if (typeof f === 'string') return no(f)
      if (f.kind === 'leisure') return no(`${named(f.item.title)} is on the couch, which costs coins: sit down yourself`)
      const action = startAction(s, f)
      return { do: 'start', action, id: idOf(f), says: action ? `On ${named(titleOf(f))}` : `The desk is on ${named(titleOf(f))} already` }
    }
    case 'open': {
      if (link.task) {
        const f = taskOf(s, link.task)
        return typeof f === 'string' ? no(f) : { do: 'openTask', kind: f.kind === 'entry' ? 'e' : 'c', id: idOf(f) }
      }
      if (link.ledger) {
        const l = findLedger(s, link.ledger)
        return l === 'tray' ? { do: 'open', place: 'flow' } : l ? { do: 'openLedger', id: l.id } : no(`No ledger is called ${named(link.ledger)}`)
      }
      if (!link.tab) return { do: 'show', what: 'deck' }
      const place = placeOf(link.tab)
      return place ? (place === 'desk' ? { do: 'show', what: 'deck' } : { do: 'open', place }) : no(`Mayorly has no page called ${named(link.tab)}`)
    }
    case 'never':
      return no(link.what === 'clear' ? 'A link clears nothing: any page could open one' : 'A link goes to a task by its name: mayorly://start?task=')
    case 'unknown':
      return no(link.what ? `Mayorly has no link called ${named(link.what)}` : 'That link says nothing to do')
  }
}

/** The link that opens this task again, for a note in another app. */
export const linkTo = (id: Id): string => `mayorly://open?task=${encodeURIComponent(id)}`
