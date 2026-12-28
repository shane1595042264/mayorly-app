import {
  brief, cleanBy, cleanLevel, cleanSections, cut, dayAt, dueText, everOn, repeatLine, saidLine, TALK_MOST, talkOn, whenLine, whenSaid,
  type Action, type Entry, type Epoch, type Id, type Ledger, type Level, type MayorlyState,
} from '../core/index'
import { agentWriter, writtenBy } from './sync-writer'
import { THEME_COLORS } from './themes'

// One ledger shared with somebody else by a link: what the page behind it shows, what a guest may do there and what that
// comes to as the account's own actions, and what the owner is told of it. Pure. The server asks it with the account's
// document (server/src/share.ts), the page itself is server/src/sharepage/, and the owner's apps have the screens.
//
// A guest is somebody with the link and nothing else: no account, no device. All they are shown is listed in `listOf`,
// field by field, so what an entry has besides stays out of it, whatever is added to entries one day.

/** What the owner chose for a link. `edit`: a guest may add and tick off, not only look. */
export interface ShareChoice { edit: boolean; notes: boolean }
/** A ledger's link, as the owner's app is told of it. */
export interface Shared extends ShareChoice { ledgerId: Id; url: string }

/** What the owner's app asks of the server. Each is answered with all the links there are. */
export type ShareAsk = { do: 'list' } | ({ do: 'set'; ledgerId: Id } & ShareChoice) | { do: 'renew' | 'stop'; ledgerId: Id }
export type ShareSaid = { shares: Shared[] } | { error: string }

/** The request it is, for whoever holds the account's session: main, or the phone's page. */
export function shareRequest(ask: ShareAsk): { path: string; method: 'GET' | 'PUT' | 'POST' | 'DELETE'; body?: string } {
  if (ask.do === 'list') return { path: '/shares', method: 'GET' }
  const path = `/shares/${encodeURIComponent(ask.ledgerId)}`
  if (ask.do === 'set') return { path, method: 'PUT', body: JSON.stringify({ edit: ask.edit, notes: ask.notes }) }
  return ask.do === 'renew' ? { path: `${path}/renew`, method: 'POST' } : { path, method: 'DELETE' }
}
/** The server's answer, or null for what is none. */
export function sharesIn(raw: unknown): Shared[] | null {
  const list = (raw as { shares?: unknown } | null)?.shares
  if (!Array.isArray(list)) return null
  return list.filter((x): x is Shared => !!x && typeof x.ledgerId === 'string' && typeof x.url === 'string').map((x) => ({ ledgerId: x.ledgerId, url: x.url, edit: x.edit === true, notes: x.notes === true }))
}

/** The server's answer as a screen goes by it: the links, or why not in a sentence. */
export function shareSaid(status: number, raw: unknown): ShareSaid {
  const shares = status >= 200 && status < 300 ? sharesIn(raw) : null
  if (shares) return { shares }
  const why = (raw as { error?: unknown } | null)?.error
  return { error: typeof why === 'string' && status >= 400 && status < 500 ? why : `The server answered ${status}. Try again in a moment.` }
}

const LOOK_MS = 30_000
/**
 * The account's links as the owner's screens have them, one copy for all the marks and the card. In memory alone and
 * read again as they are looked at: a link is as good as a key, and is in no file of ours. Of two answers on their way
 * the one asked for last counts.
 */
export function shareBook(ask: (a: ShareAsk) => Promise<ShareSaid>) {
  let shares: Shared[] = []
  let looked = -Infinity
  let turn = 0
  const subs = new Set<() => void>()
  const set = (to: Shared[]) => { shares = to; for (const f of [...subs]) f() }
  const run = async (a: ShareAsk): Promise<string | null> => {
    const mine = ++turn
    const r = await ask(a).catch(() => ({ error: 'Mayorly could not be reached. Try again with a connection.' }))
    if (mine === turn && 'shares' in r) set(r.shares)
    return 'error' in r ? r.error : null
  }
  return {
    all: () => shares,
    on: (f: () => void) => { subs.add(f); return () => void subs.delete(f) },
    /** What it came to: null, or why it could not be done. */
    run,
    look(now: Epoch) {
      if (now - looked < LOOK_MS) return
      looked = now
      void run({ do: 'list' })
    },
    /** Signed out, or somebody else now. */
    forget() {
      turn++
      looked = -Infinity
      if (shares.length) set([])
    },
  }
}

/** Links that open nothing, for a preview with sample data: what is asked for is done to these. */
export function playedShares(on: () => Id | undefined): (a: ShareAsk) => Promise<ShareSaid> {
  let all: Shared[] | null = null
  let n = 0
  const make = (ledgerId: Id, edit: boolean, notes: boolean): Shared => ({ ledgerId, edit, notes, url: `https://mayorly.example/list#${`sample-link-${++n}`.padEnd(32, '-')}` })
  return async (a) => {
    const first = on()
    all ??= first ? [make(first, true, false)] : []
    if (a.do === 'stop') all = all.filter((x) => x.ledgerId !== a.ledgerId)
    else if (a.do === 'renew') all = all.map((x) => (x.ledgerId === a.ledgerId ? make(x.ledgerId, x.edit, x.notes) : x))
    else if (a.do === 'set') {
      const has = all.some((x) => x.ledgerId === a.ledgerId)
      all = has ? all.map((x) => (x.ledgerId === a.ledgerId ? { ...x, edit: a.edit, notes: a.notes } : x)) : [...all, make(a.ledgerId, a.edit, a.notes)]
    }
    return { shares: all }
  }
}

/** What a link is, in the words both screens use. */
export const SHARE_SAYS = {
  before: (name: string) => `Makes a link to ${name}. Whoever has it sees what is open there and what was ticked off today, in any browser, with no account. Nothing else of yours is shown.`,
  after: (name: string) => `Whoever has this link sees ${name}, and nothing else of yours. Send it to people you trust with it.`,
  notes: 'Show the notes of its tasks',
  together: 'They can also take a task and write under it, and you can answer there. Write one of their names under Waits for, and the list says that it is theirs.',
  signIn: 'Sharing needs an account, since others open the list from Mayorly\'s server. Sign in first.',
  renew: 'The old link ends at once',
  renewed: 'A new link. The old one has ended.',
  stopped: 'Not shared any more. The link has ended.',
}

// ---------------------------------------------------------------- what the page shows

/** So many open tasks are shown, and as many lines of one. The rest is told by its number. */
export const SHOWN_MOST = 300
export const LINES_MOST = 100
const DONE_MOST = 100
/** A task's name as a guest writes it, and as they are shown it. */
export const TITLE_MOST = 300
const NOTES_SHOWN = 4000
const TALK_SHOWN = 50

export interface ListLine { id: Id; text: string; done: boolean }
export interface ListTask { id: Id; title: string; /** Which of the list's `sections` it stands under, counted from 0; without it it stands above them. */ under?: number; /** How much it matters to whose list it is: 1 the most, 2 or 3. */ level?: Level; /** "tomorrow", "Fri 5 PM", "from Mon"; `late` alone is told apart. */ due?: string; late?: true; notes?: string; lines?: ListLine[]; /** Whose it is, where somebody took it. */ who?: string; /** Nobody has it, and it may be taken. */ free?: true; /** What was said about it, the oldest first; '' is whose list it is. */ talk?: { id: Id; by: string; text: string }[] }
/** All that a guest is told. */
export interface ListView { name: string; color: string; edit: boolean; /** The headings something open stands under, in their order; missing where there is none. */ sections?: string[]; /** Those without a heading first, then heading by heading. */ open: ListTask[]; /** Open ones past those shown. */ more: number; /** Ticked off today, the latest first. */ done: { id: Id; title: string }[] }

/** What of the account the page is made from: the server reads no more of the document than this. */
export interface ListSource { ledger: Pick<Ledger, 'id' | 'name' | 'theme' | 'sections'> | null; entries: Entry[]; tz: string }

export const sourceOf = (s: MayorlyState, ledgerId: Id): ListSource => ({
  ledger: s.ledgers.find((l) => l.id === ledgerId) ?? null,
  entries: s.entries.filter((e) => e.ledgerId === ledgerId),
  tz: s.settings.calendar.tz,
})

const text = (x: unknown, most: number): string => (typeof x === 'string' ? cut(x, most) : '')

/** The list as a guest sees it; null once the ledger is gone, folded into another one or deleted. */
export function listOf(from: ListSource, choice: ShareChoice, now: Epoch): ListView | null {
  const { ledger, tz } = from
  if (!ledger) return null
  const mine = from.entries.filter((e) => e && typeof e.id === 'string' && e.ledgerId === ledger.id)
  const guests = guestsOf(mine, ledger.id)
  // What is put off stands behind what is for now, and what waits behind that, as in the app; one that somebody here took stays where it is.
  const rank = (e: Entry) => (e.wait && !takenBy(e, ledger.id, guests) ? 2 : e.notBefore && e.notBefore > now ? 1 : 0)
  const all = cleanSections(ledger.sections)
  const placeOf = (e: Entry) => all.findIndex((x) => x.id === e.sectionId)
  const open = mine.filter((e) => e.doneAt === null).sort((a, b) => placeOf(a) - placeOf(b) || rank(a) - rank(b) || (rank(a) === 1 ? a.notBefore! - b.notBefore! : 0) || a.order - b.order)
  const shown = open.slice(0, SHOWN_MOST)
  // A heading with nothing under it says nothing to a guest, who can put nothing there.
  const under = all.filter((x) => shown.some((e) => e.sectionId === x.id))
  const today = dayAt(now, tz)
  const done = mine.filter((e) => typeof e.doneAt === 'number' && e.doneAt <= now + DAY && dayAt(e.doneAt, tz) === today).sort((a, b) => b.doneAt! - a.doneAt!)
  return {
    name: text(ledger.name, 80),
    color: THEME_COLORS[ledger.theme ?? 'amber'] ?? THEME_COLORS.amber,
    edit: choice.edit,
    ...(under.length ? { sections: under.map((x) => x.name) } : {}),
    open: shown.map((e) => ((at) => ({ ...taskOut(e, ledger.id, choice, guests, now, tz), ...(at >= 0 ? { under: at } : {}) }))(under.findIndex((x) => x.id === e.sectionId))),
    more: Math.max(0, open.length - SHOWN_MOST),
    done: done.slice(0, DONE_MOST).map((e) => ({ id: e.id, title: text(e.title, TITLE_MOST) })),
  }
}
const DAY = 86_400_000

/** The names people gave on this list: on what they added, took and wrote. */
function guestsOf(mine: Entry[], ledgerId: Id): Set<string> {
  const names = mine.flatMap((e) => [cleanBy(e.by), e.wait?.list === ledgerId ? cleanBy(e.wait.said) : '', ...talkOn(e, ledgerId).map((x) => cleanBy(x.by))])
  return new Set(names.filter(Boolean).map((x) => x.toLowerCase()))
}
/**
 * Whose a task is: taken on the list, or said to wait for somebody who wrote on it by that very name, which is how it is
 * given to them. What else a task waits for is the owner's own business, and is told to nobody.
 */
function takenBy(e: Entry, ledgerId: Id, guests: Set<string>): string | null {
  const who = e.wait?.kind === 'waiting' ? cleanBy(e.wait.said) : ''
  return who && (e.wait!.list === ledgerId || guests.has(who.toLowerCase())) ? who : null
}

function taskOut(e: Entry, ledgerId: Id, choice: ShareChoice, guests: Set<string>, now: Epoch, tz: string): ListTask {
  const due = e.due ? dueText(e.due, now, tz) : null
  const from = !due && e.notBefore && e.notBefore > now ? `from ${dueText(e.notBefore, now, tz).text.replace(/ 12 AM$/, '')}` : null
  const lines = (Array.isArray(e.subtasks) ? e.subtasks : []).slice(0, LINES_MOST).map((x) => ({ id: x.id, text: text(x.text, TITLE_MOST), done: x.done === true }))
  const notes = choice.notes ? text(e.notes, NOTES_SHOWN).trim() : ''
  const who = takenBy(e, ledgerId, guests)
  const talk = talkOn(e, ledgerId).slice(-TALK_SHOWN).map((x) => ({ id: x.id, by: cleanBy(x.by), text: saidLine(x.text) }))
  return {
    id: e.id, title: text(e.title, TITLE_MOST), ...(cleanLevel(e.level) ? { level: cleanLevel(e.level)! } : {}),
    ...(due ? { due: due.text, ...(due.tone === 'late' ? { late: true as const } : {}) } : from ? { due: from } : {}),
    ...(notes ? { notes } : {}), ...(lines.length ? { lines } : {}), ...(who ? { who } : !e.wait && choice.edit ? { free: true as const } : {}), ...(talk.length ? { talk } : {}),
  }
}

// ---------------------------------------------------------------- what a guest does

/** Somebody who gave no name. */
export const GUEST = 'A guest'
/** The name a guest gave as it may stand anywhere: the same letters the account's other writers are held to. */
export function guestName(raw: unknown): string {
  const writer = writtenBy(typeof raw === 'string' ? cut(raw, 200) : '')
  return writer === writtenBy('') ? GUEST : cleanBy(agentWriter(writer)) || GUEST
}
/** "by Sam", as a row of the owner's says who added it. '' where that was the owner. */
export const bySaid = (e: { by?: unknown }): string => { const by = cleanBy(e.by); return by ? `by ${by === GUEST ? 'a guest' : by}` : '' }

/** `id` of something added is made of the key that only the page that added it has: the same line sent twice is one, and only that page takes it back. */
export type GuestAct =
  | { act: 'add'; text: string; id: Id }
  | { act: 'undo'; id: Id }
  | { act: 'tick'; id: Id }
  | { act: 'untick'; id: Id }
  | { act: 'line'; id: Id; line: Id; done: boolean }
  | { act: 'take'; id: Id }
  | { act: 'leave'; id: Id }
  | { act: 'say'; id: Id; said: Id; text: string }
  | { act: 'unsay'; id: Id; said: Id }

/** What has no place in a name: control characters, and those that turn the letters after them round. */
const UNSEEN = /[\p{Cc}\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gu
const isId = (x: unknown): x is Id => typeof x === 'string' && x.length > 0 && x.length <= 200

/** A request's words as one of the few things a guest can ask for, or null. `idOf`: the id a key makes. */
export function readAct(raw: unknown, idOf: (key: string) => Id): GuestAct | null {
  const x = (raw ?? {}) as Record<string, unknown>
  const key = typeof x.key === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(x.key) ? x.key : null
  if (x.act === 'add') {
    const line = typeof x.text === 'string' ? cut(x.text.replace(UNSEEN, ' ').replace(/\s+/g, ' ').trim(), TITLE_MOST).trim() : ''
    return line && key ? { act: 'add', text: line, id: idOf(key) } : null
  }
  if (x.act === 'undo') return key ? { act: 'undo', id: idOf(key) } : null
  if (!isId(x.id)) return null
  if (x.act === 'tick' || x.act === 'untick' || x.act === 'take' || x.act === 'leave') return { act: x.act, id: x.id }
  if (x.act === 'say') {
    const said = saidLine(x.text)
    return said && key ? { act: 'say', id: x.id, said: idOf(key), text: said } : null
  }
  if (x.act === 'unsay') return key ? { act: 'unsay', id: x.id, said: idOf(key) } : null
  if (x.act === 'line' && isId(x.line) && typeof x.done === 'boolean') return { act: 'line', id: x.id, line: x.line, done: x.done }
  return null
}

/** Something just added is taken back this long. */
export const UNDO_MS = 10 * 60_000
const NOT_THERE = 'That one is not on this list any more.'

/** What it comes to: actions on the account and what the page is told, or why not. No actions is what is so already. */
export type GuestSteps = { steps: Action[]; said: string } | { no: string }

/**
 * What a guest asked for, as the account's own actions. Only in the ledger the link is for, and never more than adding,
 * ticking, taking one, writing a line under it and taking that back: nothing here renames, moves or deletes what somebody
 * else wrote.
 */
export function stepsOf(s: MayorlyState, ledgerId: Id, choice: ShareChoice, a: GuestAct, by: string, now: Epoch): GuestSteps {
  if (!choice.edit) return { no: 'This list can only be looked at.' }
  const tz = s.settings.calendar.tz
  const e = s.entries.find((x) => x.id === a.id && x.ledgerId === ledgerId)
  if (a.act === 'add') {
    // Sent again because the answer was lost on the way: it is there, or it was taken back meanwhile.
    if ([...s.entries, ...s.trash].some((x) => x.id === a.id)) return { steps: [], said: `Added ${brief(e?.title ?? a.text)}` }
    // The day in its words, as Capture reads it, and how often; every other word is the name's, a ledger's code too.
    const often = repeatLine(a.text, now, tz)
    const w = often ?? whenLine(a.text, now, tz)
    const patch = { ...(w.due ? { due: w.due } : {}), ...(w.notBefore ? { notBefore: w.notBefore } : {}), ...(w.repeat ? { repeat: w.repeat } : {}) }
    return {
      steps: [
        { type: 'entry/add', title: w.title, ledgerId, estimateMin: null, id: a.id, by },
        ...(Object.keys(patch).length ? [{ type: 'entry/update' as const, id: a.id, patch }] : []),
      ],
      said: `Added ${brief(w.title)}${whenSaid({ due: w.due, notBefore: w.notBefore, repeat: w.repeat }, now, tz)}`,
    }
  }
  if (a.act === 'undo') {
    if (!s.entries.some((x) => x.id === a.id)) return { steps: [], said: 'Taken back' }
    // As it was added, by the one page that knows its key: not once somebody made something of it.
    if (!e || !e.by || e.doneAt !== null || now - e.createdAt > UNDO_MS || e.notes || e.subtasks?.length || s.desk.block?.entryId === e.id || everOn(s, e.id)) return { no: 'Something was done with it since, so it stays.' }
    return { steps: [{ type: 'entry/delete', id: e.id }], said: `Took back ${brief(e.title)}` }
  }
  if (!e) return { no: NOT_THERE }
  const name = brief(text(e.title, TITLE_MOST))
  if (a.act === 'tick') return { steps: e.doneAt === null ? [{ type: 'entry/complete', id: e.id }] : [], said: `Ticked off ${name}` }
  if (a.act === 'untick') {
    if (e.doneAt !== null && dayAt(e.doneAt, tz) !== dayAt(now, tz)) return { no: NOT_THERE }
    return { steps: e.doneAt === null ? [] : [{ type: 'entry/reopen', id: e.id }], said: `${name} is on the list again` }
  }
  if (a.act === 'take' || a.act === 'leave') {
    if (e.doneAt !== null) return { no: NOT_THERE }
    const who = takenBy(e, ledgerId, guestsOf(s.entries.filter((x) => x.ledgerId === ledgerId), ledgerId))
    if (a.act === 'leave') return { steps: who ? [{ type: 'entry/update', id: e.id, patch: { wait: null } }] : [], said: `${name} is free again` }
    if (who) return who === by ? { steps: [], said: `${by} does ${name}` } : { no: `${who} has that one.` }
    // What it waits for, or that the timer is on it, is not theirs to know, nor theirs to end.
    if (e.wait || s.desk.block?.entryId === e.id || s.desk.restTask?.block.entryId === e.id) return { no: 'That one cannot be taken just now.' }
    return { steps: [{ type: 'entry/update', id: e.id, patch: { wait: { kind: 'waiting', said: by, list: ledgerId, at: now } } }], said: `${by} does ${name}` }
  }
  if (a.act === 'say') {
    if (e.doneAt !== null) return { no: NOT_THERE }
    if (e.talk?.some((x) => x.id === a.said)) return { steps: [], said: `Written under ${name}` }
    if ((e.talk?.length ?? 0) >= TALK_MOST) return { no: 'That is as much as fits under one task.' }
    return { steps: [{ type: 'entry/say', id: e.id, sayId: a.said, text: a.text, by }], said: `Written under ${name}` }
  }
  if (a.act === 'unsay') {
    const own = e.talk?.find((x) => x.id === a.said)
    if (own && now - own.at > UNDO_MS) return { no: 'That was a while ago, so it stays.' }
    return { steps: own ? [{ type: 'entry/unsay', id: e.id, sayId: own.id }] : [], said: 'Taken back' }
  }
  const line = e.doneAt === null ? e.subtasks?.find((x) => x.id === a.line) : undefined
  if (!line) return { no: NOT_THERE }
  return { steps: line.done === a.done ? [] : [{ type: 'entry/subtask-toggle', id: e.id, subId: line.id }], said: `${a.done ? 'Ticked off' : 'Not ticked any more:'} ${brief(line.text)}` }
}

// ---------------------------------------------------------------- what the owner hears of it

/** `did`: missing for a task they put on the list. `text`: what they wrote. */
export interface Added { id: Id; by: string; title: string; ledger: string; did?: 'took' | 'wrote'; text?: string }
/** Older than this it is no news: a computer that was off for a week, or signed in just now. */
const NEWS_MS = DAY

/** What guests did that was not here before, as a sync brings it: tasks they added, took, and wrote under. A tick says nothing. Nothing of a ledger that itself has only just come. */
export function addedIn(before: Pick<MayorlyState, 'entries' | 'trash' | 'ledgers'>, after: Pick<MayorlyState, 'entries' | 'ledgers'>, now: Epoch): Added[] {
  const late = (at: Epoch) => now - at < NEWS_MS
  const fresh = after.entries.filter((e) => e.doneAt === null && ((e.by && late(e.createdAt)) || (e.wait?.list && late(e.wait.at)) || e.talk?.some((x) => x.by && late(x.at))))
  if (!fresh.length) return []
  const had = new Map([...before.entries, ...before.trash].map((e) => [e.id, e]))
  return fresh.flatMap((e): Added[] => {
    const ledger = after.ledgers.find((l) => l.id === e.ledgerId)
    if (!ledger || !before.ledgers.some((l) => l.id === ledger.id)) return []
    const was = had.get(e.id)
    const one = (by: unknown, more: Partial<Added> = {}): Added => ({ id: e.id, by: cleanBy(by) || GUEST, title: e.title, ledger: ledger.name, ...more })
    const took = e.wait?.list && late(e.wait.at) && !(was?.wait?.list && was.wait.said === e.wait.said) ? [one(e.wait.said, { did: 'took' })] : []
    const wrote = (e.talk ?? []).filter((x) => x.by && late(x.at) && !was?.talk?.some((y) => y.id === x.id)).map((x) => one(x.by, { did: 'wrote', text: x.text }))
    return [...(!was && e.by && late(e.createdAt) ? [one(e.by)] : []), ...took, ...wrote]
  })
}

/**
 * "Sam added Milk to Groceries", "Sam added 3 to Groceries", "Sam takes Milk", "Sam on Milk: two bottles"; of several
 * people, lists or things together, as much as fits a line.
 */
export function addedLine(all: Added[]): string {
  const [first] = all
  const one = (of: (x: Added) => string) => all.every((x) => of(x) === of(first))
  const who = one((x) => x.by) ? first.by : 'Guests'
  const where = one((x) => x.ledger) ? first.ledger : 'your shared lists'
  if (all.length === 1 && first.did) return first.did === 'took' ? `${who} takes ${brief(first.title)}` : `${who} on ${brief(first.title)}: ${brief(first.text ?? '', 80)}`
  if (all.some((x) => x.did)) return `${who}: ${all.length} new things on ${where}`
  return `${who} added ${all.length === 1 ? brief(first.title) : all.length} to ${where}`
}

/** One line a minute at most: the first at once, and what comes in the minute after it together as that is over. */
export const TOLD_EVERY_MS = 60_000
/** The clock's timer is called through a function of its own: a page's setTimeout will not be another object's. `still`: whether it is there to be told of, since a guest may have taken it back while it waited. */
export function tellAdded(say: (line: string) => void, still: (id: Id) => boolean, clock: { now(): number; later(fn: () => void, ms: number): unknown } = { now: () => Date.now(), later: (fn, ms) => setTimeout(fn, ms) }) {
  let quiet = -Infinity
  let waiting: Added[] = []
  const tell = (all: Added[]) => {
    if (!all.length) return
    quiet = clock.now() + TOLD_EVERY_MS
    say(addedLine(all))
  }
  return (added: Added[]) => {
    if (!added.length) return
    if (!waiting.length && clock.now() >= quiet) return tell(added)
    if (!waiting.length) {
      clock.later(() => {
        const all = waiting.filter((x) => still(x.id))
        waiting = []
        tell(all)
      }, Math.max(0, quiet - clock.now()))
    }
    waiting.push(...added)
  }
}
