import { blockedBack } from './blocked'
import { released } from './facts'
import { oneEach } from './repeats'
import type { CalFeed, Entry, Id, MayorlyState, Segment, Superset, WorkMark } from './model'
import { CLERK_LOG_CAP } from './rules'
import { focusFromLog, housed, reconcileTomatoes, settleCouch, settleHarvests, settleLedgers, untangle } from './accounting'
import { mergeBirthdays } from './birthdays'
import { isGiven, readersOf, withReaders } from './feeds'
import { mergeEvent } from './calevents'
import { knownEnd, meet, type Span } from './handover'
import { mergeChore } from './chores'
import { bothSettings, bothTask, sameValue, threeWay, type Both } from './same'
import { accountSettings } from './scope'

// Two copies of one account's state, this machine's and the server's, become one without
// losing work. Sittings, segments and coins are append-only, so their union is the truth.
// Things that can be edited and deleted (entries, ledgers, supersets, leisure, house rules) and the
// settings are merged three ways against the document as it was when the two last matched (`base`):
// what one side changed or deleted since stands, a change before a deletion, and the server's version
// when both changed the same field. Without it (two copies that never met, or a server put back from a
// backup) the server's version is taken when both have a thing, and this machine's own are kept when it made
// them since its last sync, and dropped when they are older than that, because then they were deleted
// elsewhere. The desk is the copy's that has the last word it was given (handover.ts).

type WithId = { id: Id }

/** What a merge is made against: everything that can be edited and deleted, as two copies last had it in common. */
export type SyncBase = Pick<MayorlyState, 'entries' | 'trash' | 'ledgers' | 'leisure' | 'market' | 'houseRules' | 'recipes' | 'supersets' | 'chores' | 'settings' | 'common'> & { calendar: Pick<MayorlyState['calendar'], 'events' | 'feeds'> }

/** Of a copy, or of a base again. Its settings are the account's: what a device keeps to itself was never in common. */
export const baseOf = (s: SyncBase): SyncBase => {
  const { entries, trash, ledgers, leisure, market, houseRules, recipes, supersets, chores, common, calendar: { events, feeds } } = s
  return { entries, trash, ledgers, leisure, market, houseRules, recipes, supersets, chores, settings: accountSettings(s), ...(common ? { common } : {}), calendar: { events, feeds } }
}

function unionLogs<T extends WithId>(mine: T[], theirs: T[], prefer: (m: T, t: T) => T, at: (x: T) => number): T[] {
  const m = new Map(mine.map((x) => [x.id, x]))
  for (const t of theirs) {
    const l = m.get(t.id)
    m.set(t.id, l ? prefer(l, t) : t)
  }
  return [...m.values()].sort((a, b) => at(a) - at(b))
}

/** `same`: whether a thing is as it was, but for what the app itself has done to it: only a change somebody made beats a deletion. */
function mergeDeletable<T extends WithId>(mine: T[], theirs: T[], since: number, createdAt: (x: T) => number, prefer: (m: T, t: T, was?: T) => T, base?: T[], same: (was: T, is: T) => boolean = sameValue): T[] {
  const m = new Map(mine.map((x) => [x.id, x]))
  const was = base && new Map(base.map((x) => [x.id, x]))
  const theirIds = new Set(theirs.map((x) => x.id))
  const out = theirs.flatMap((t) => {
    const l = m.get(t.id)
    const b = was?.get(t.id)
    // Not in the base, and here on both sides: each made it (a daily recipe's entry), from nothing.
    if (l) return [prefer(l, t, b ?? (was && ({} as T)))]
    // Deleted here since, and not touched there.
    return b && same(b, t) ? [] : [t]
  })
  for (const l of mine) {
    if (theirIds.has(l.id)) continue
    const b = was?.get(l.id)
    // Made here since, or changed here since it was deleted there.
    if (was ? !b || !same(b, l) : createdAt(l) >= since) out.push(l)
  }
  return out
}

/** Two of a kind as text would have them, but for these fields. */
const sameBut = (...keys: string[]) => (a: object, b: object): boolean => {
  const said = (x: object) => Object.fromEntries(Object.entries(x).filter(([k]) => !keys.includes(k)))
  return sameValue(said(a), said(b))
}

/**
 * Whose desk counts: the copy's that has the last word the desk was given. When both have it, the
 * active device is the only one that moves its desk, so on that device its own copy is the newest there
 * is: a server copy that knows no more is an older push of itself, and taking it would wind the clock back
 * (a finished rest came back running). Elsewhere, the active device's own copy beats one another computer
 * holds; builds from before devices fall back to the desk that is running.
 */
export function deskWinner(local: MayorlyState, incoming: MayorlyState, self?: string): 'local' | 'incoming' {
  const { last } = meet(local, incoming, self)
  if (last) return last === 'mine' ? 'local' : 'incoming'
  if (self !== undefined && local.desk.device?.id === self) return 'local'
  const localHeld = local.desk.heldAt !== null
  if (localHeld !== (incoming.desk.heldAt !== null)) return localHeld ? 'incoming' : 'local'
  return local.desk.status === 'running' ? 'local' : 'incoming'
}

/**
 * One log of intervals. The run the kept desk is timing is the kept copy's, whatever another
 * computer made of it; otherwise a closed interval beats an open one and the later end wins,
 * because an interval only grows while it runs.
 */
function mergeSegments(local: MayorlyState, incoming: MayorlyState, kept: MayorlyState): Segment[] {
  return unionLogs(local.segments, incoming.segments, stands(local, kept), (x) => x.start)
}

/** Of an interval both copies have, the one that stands. */
function stands(local: MayorlyState, kept: MayorlyState): (l: Segment, t: Segment) => Segment {
  const run = kept.desk.status === 'running' ? kept.segments.find((x) => x.end === null && x.sittingId === kept.desk.sittingId)?.id : undefined
  return (l, t) => {
    if (l.id === run) return kept === local ? l : t
    if (l.end === null) return t
    if (t.end === null) return l
    if (l.end !== t.end) return t.end > l.end ? t : l
    // One block that two copies replayed, on what each had for it by then: the same one everywhere.
    return onWhat(t) < onWhat(l) ? t : l
  }
}

/** And how long a tomato was there: replayed under two focus lengths, a block came to two different counts. */
const onWhat = (x: Segment) => `${x.kind === 'rest' ? 'rest' : x.leisureId ?? x.entryId ?? x.ledgerId ?? ''} ${x.tomatoMs ?? ''}`

/** Each run a copy has, by the interval somebody or an agent began it with: the clock names the blocks after it for that one (tick). */
function runsOf(s: MayorlyState): Map<Id, Segment[]> {
  const runs = new Map<Id, Segment[]>()
  for (const x of s.segments) {
    const root = x.id.split(':', 1)[0]
    const run = runs.get(root)
    if (run) run.push(x)
    else runs.set(root, [x])
  }
  for (const list of runs.values()) list.sort((a, b) => a.start - b.start)
  return runs
}

/** Where two copies of a run both say what was on, block by block, oldest first. `ends`: how far each of them knows a block to have gone. */
function together(a: Segment[], b: Segment[], ends: [(x: Segment) => number, (x: Segment) => number]): { l: Segment; t: Segment; from: number; to: number }[] {
  const out: { l: Segment; t: Segment; from: number; to: number }[] = []
  for (let i = 0, j = 0; i < a.length && j < b.length;) {
    const [l, t] = [a[i], b[j]]
    const [mine, theirs] = [ends[0](l), ends[1](t)]
    const [from, to] = [Math.max(l.start, t.start), Math.min(mine, theirs)]
    if (to > from) out.push({ l, t, from, to })
    if (mine <= theirs) i++
    else j++
  }
  return out
}

/**
 * Two copies that each replayed one run on what they had heard by then (a phone locked for hours, and whoever took its
 * desk over, one of them knowing a task was deleted) have other blocks from some point on. From there one replay stands,
 * the same on every copy, and the other gives way wherever that one has a block, or the time would be some of each. The
 * spans that give way, this machine's and the server's; what was paid for them goes with them (`without`). `whole`: the
 * server's document knows of all there is here, so it is right about every run but the one the desk here goes on with.
 * A block still open in a document says nothing of what came after it was last heard of: the clock went on from there.
 */
export function yielded(local: MayorlyState, incoming: MayorlyState, winner: 'local' | 'incoming', whole = false, self?: string): [Span[], Span[]] {
  const kept = winner === 'local' ? local : incoming
  const pick = stands(local, kept)
  const going = kept.desk.status === 'running' ? kept.segments.find((x) => x.end === null)?.id.split(':', 1)[0] : undefined
  const theirs = runsOf(incoming)
  const out: [Span[], Span[]] = [[], []]
  for (const [root, a] of runsOf(local)) {
    // One that a copy has in pieces, or with a hole where it was cut, is the same run.
    const both = together(a, theirs.get(root) ?? [], [(x) => knownEnd(local, x, self), (x) => knownEnd(incoming, x)])
    const parts = both.find(({ l, t }) => onWhat(l) !== onWhat(t))
    if (!parts) continue
    const off = root === going ? (winner === 'local' ? 1 : 0) : whole || pick(parts.l, parts.t) === parts.t ? 0 : 1
    for (const { t, from, to } of both) if (from >= parts.from) out[off].push([from, off === 1 && t.end === null ? Infinity : to])
  }
  for (const spans of out) spans.sort((x, y) => x[0] - y[0])
  return out
}

/** One clock, and behind a desk that runs one open interval: the kept one's own, after whatever cut into it. */
function oneClock(s: MayorlyState, kept: MayorlyState, other: MayorlyState): MayorlyState {
  const run = kept.desk.status === 'running' ? kept.segments.find((x) => x.end === null && x.sittingId === kept.desk.sittingId) : undefined
  // One the other copy has open is over: the desk is not on it any more. Nothing known of it, it never was.
  const over = (x: Segment) => x.end === null && x.id !== run?.id
  const ended = (x: Segment) => (!over(x) ? [x] : knownEnd(other, x) > x.start ? [{ ...x, end: knownEnd(other, x) }] : [])
  const one = untangle(s.segments.some(over) ? { ...s, segments: s.segments.flatMap(ended) } : s)
  if (!run || one.segments.some((x) => x.end === null)) return one
  const start = Math.max(run.start, ...one.segments.map((x) => x.end!))
  return { ...one, segments: [...one.segments, { ...run, id: `${run.id}:${start}`, start }] }
}

/** The sittings the kept desk is in, the one parked behind it too, go on: an end that the other copy's clock put to one is none. */
function goingOn(s: MayorlyState): MayorlyState {
  const on = [s.desk.sittingId, s.desk.holster?.sittingId]
  const ended = (x: { id: Id; endedAt: number | null }) => x.endedAt !== null && on.includes(x.id)
  return s.sittings.some(ended) ? { ...s, sittings: s.sittings.map((x) => (ended(x) ? { ...x, endedAt: null } : x)) } : s
}

/** The server's document taken whole, nothing here having changed since the last sync, except the desk and its intervals, which are the copy's with the last word. */
export function replaceState(local: MayorlyState, incoming: MayorlyState, self?: string): MayorlyState {
  const [kept, other] = deskWinner(local, incoming, self) === 'local' ? [local, incoming] : [incoming, local]
  return settled(goingOn(oneClock({ ...incoming, desk: kept.desk, segments: mergeSegments(local, incoming, kept) }, kept, other)), local, incoming)
}

/** The coins the time of two copies in one comes to, and the counts that go by it. */
const settled = (s: MayorlyState, local: MayorlyState, incoming: MayorlyState): MayorlyState =>
  focusFromLog(reconcileTomatoes(settleHarvests(settleLedgers(settleCouch(s), local, incoming), local, incoming)))

/**
 * The server's document and this machine's state as one. `syncedAt` is when this machine last matched
 * the server, or null if never; `base` is what the two had in common then.
 */
export function mergeStates(local: MayorlyState, incoming: MayorlyState, syncedAt: number | null, self?: string, base?: SyncBase | null): MayorlyState {
  incoming = { ...incoming, settings: { ...incoming.settings, calendar: blockedBack(local.settings.calendar, incoming.settings.calendar) } }
  const since = syncedAt ?? 0
  const theirs = <T extends object>(l: T, t: T, was?: T) => (was ? threeWay(was, l, t, bothTask) : t)
  const sittings = unionLogs(local.sittings, incoming.sittings, (l, t) => {
    const chosen = (l.endedAt !== null) !== (t.endedAt !== null) ? (l.endedAt !== null ? l : t) : (l.focusMs >= t.focusMs ? l : t)
    const keys = new Set([...Object.keys(l.ledgerTomatoes ?? {}), ...Object.keys(t.ledgerTomatoes ?? {})])
    return { ...chosen, ledgerTomatoes: Object.fromEntries([...keys].map(key => [key, Math.max(l.ledgerTomatoes?.[key] ?? 0, t.ledgerTomatoes?.[key] ?? 0)])) }
  }, (x) => x.startedAt)
  const [kept, other] = deskWinner(local, incoming, self) === 'local' ? [local, incoming] : [incoming, local]
  const segments = mergeSegments(local, incoming, kept)
  // The same harvest made on both sides: the one that knew of more tomatoes.
  const tokens = unionLogs(local.tokens, incoming.tokens, (l, t) => ((t.tomatoes ?? 0) > (l.tomatoes ?? 0) ? t : l), (x) => x.at)
  const ledgers = mergeDeletable(local.ledgers, incoming.ledgers, since, (l) => l.createdAt, theirs, base?.ledgers)
  const ledgerIds = new Set(ledgers.map((x) => x.id))
  // Filed by hand here, while the ledger it was in went there and took it along with what else was in it: where it was put counts.
  const bothEntry: Both = (key, was, mine, theirs) =>
    key === 'ledgerId' && !incoming.ledgers.some((x) => x.id === was) && ledgerIds.has(mine as Id) ? mine : bothTask(key, was, mine, theirs)
  const theirEntry = (l: Entry, t: Entry, was?: Entry) => (was ? threeWay(was, l, t, bothEntry) : t)
  // The ledger an entry was in that is gone took it to another by itself, dragging one numbers them all anew, and where
  // one stood is forgotten after a while.
  const sameEntry = (was: Entry, is: Entry) => (was.ledgerId === null || ledgerIds.has(was.ledgerId) ? sameBut('order', 'was') : sameBut('order', 'was', 'ledgerId', 'clerkFiled'))(was, is)
  // A restore counts as a making: an entry put back since the last sync is kept, like a new one.
  const merged = mergeDeletable(local.entries, incoming.entries, since, (e) => Math.max(e.createdAt, e.restoredAt ?? 0), (l, t, was) => {
    const history = unionLogs(l.history ?? [], t.history ?? [], (l) => l, e => e.at)
    const latest = (e: typeof l) => Math.max(e.doneAt ?? 0, ...(e.history ?? []).map(h => h.at))
    const cleared = latest(l) !== latest(t) ? (latest(l) > latest(t) ? l : t) : (l.doneAt !== null) !== (t.doneAt !== null) ? (l.doneAt !== null ? l : t) : null
    const grown = cleared ?? (l.tomatoes > t.tomatoes ? l : t)
    // Whether it is cleared is the later clear's to say, and its tomatoes the copy's that has more; everything else, the side that changed it.
    // And where it stood is of that clearing, whoever changed what else.
    const { was: _, ...both } = was ? theirEntry(l, t, was) : cleared ?? t
    const stood = [grown, l, t].find((e) => e.was && e.was.at === grown.doneAt)?.was
    return { ...both, doneAt: grown.doneAt, tomatoes: grown.tomatoes, history, ...(stood ? { was: stood } : {}) }
  }, base?.entries, sameEntry)
  // The trash is a log: the later deletion of an id wins. A live entry restored after that
  // deletion stays live and leaves the trash; otherwise the trash takes it off the list.
  // One the two last agreed on that a side has nowhere any more was dropped there for good; without a word of what they
  // agreed on, one that is older than that. What was typed on an entry before its deletion was heard of goes into the
  // trash with it.
  const inBase = (list: MayorlyState['trash'] | MayorlyState['entries'] | undefined, id: Id) => list?.find((x) => x.id === id)
  const sameTrash = sameBut('ledgerId', 'clerkFiled', 'tomatoes', 'was')
  const kept_ = (mine: MayorlyState, other: MayorlyState) => mine.trash.filter((x) => {
    if (inBase(other.trash, x.id) || inBase(other.entries, x.id)) return true
    if (!base) return mine === incoming || x.deletedAt >= since
    const was = inBase(base.trash, x.id)
    return !was || !sameTrash(was, x)
  })
  const trashAll = unionLogs(kept_(local, incoming), kept_(incoming, local), (l, t) => (l.deletedAt >= t.deletedAt ? l : t), (x) => x.deletedAt).map((x) => {
    const [was, live] = [inBase(base?.entries, x.id), inBase(local.entries, x.id) ?? inBase(incoming.entries, x.id)]
    return was && live ? { ...x, ...theirEntry(live, x as Entry, was), doneAt: x.doneAt, tomatoes: x.tomatoes, history: x.history } : x
  })
  const deletedAt = new Map(trashAll.map((t) => [t.id, t.deletedAt]))
  const entries = merged.filter((e) => !deletedAt.has(e.id) || (e.restoredAt ?? 0) > deletedAt.get(e.id)!)
  const live = new Set(entries.map((e) => e.id))
  const trash = trashAll.filter((t) => !live.has(t.id))
  const leisure = mergeDeletable(local.leisure, incoming.leisure, since, (l) => l.createdAt, theirs, base?.leisure)
  const market = mergeDeletable(local.market ?? [], incoming.market ?? [], since, (m) => m.createdAt, theirs, base?.market)
  const houseRules = mergeDeletable(local.houseRules, incoming.houseRules, since, (r) => r.createdAt, theirs, base?.houseRules)
  const recipes = mergeDeletable(local.recipes ?? [], incoming.recipes ?? [], since, (r) => r.createdAt, theirs, base?.recipes)
  // A chore taken off the list stays on it as removed, so its removal wins like any other later change.
  const chores = mergeDeletable(local.chores ?? [], incoming.chores ?? [], since, (c) => c.createdAt, mergeChore, base?.chores)
  // Supersets carry no date: without a base, one only this machine has is kept. A slot goes, or goes on in another
  // ledger, with what it was on, and that is nobody's change to the superset.
  const sameSuperset = (was: Superset, is: Superset) => {
    const off = new Set(was.slots.filter(({ target: x }) => (x.kind === 'ledger' ? !ledgerIds.has(x.ledgerId) : !live.has(x.entryId))).map((x) => x.id))
    const said = (x: Superset) => ({ ...x, slots: x.slots.filter((slot) => !off.has(slot.id)) })
    return sameValue(said(was), said(is))
  }
  const supersets = mergeDeletable(local.supersets, incoming.supersets, since, () => Infinity, theirs, base?.supersets, sameSuperset)
  // The calendar: events and feeds like entries; of a feed, when it was read and what was in it are the fresher
  // read's; blocks and overflow are derived and the next replan here rewrites them anyway. An event is merged by its
  // own rule: when it is stays whole, and the days a series is off are a list.
  const lc = local.calendar
  const ic = incoming.calendar
  const events = mergeDeletable(lc.events, ic.events, since, (e) => e.createdAt, mergeEvent, base?.calendar.events)
  // A device that goes on reading one, or stops, is no reason to keep it where it was taken off; one that begins to is.
  const sameFeed = (was: CalFeed, is: CalFeed) => sameBut('lastFetchedAt', 'error', 'by')(was, is) && readersOf(is).every(([device]) => readersOf(was).some(([d]) => d === device))
  const feeds = mergeDeletable<CalFeed>(lc.feeds, ic.feeds, since, (f) => f.createdAt, (l, t, was) => {
    const { lastFetchedAt, error } = (l.lastFetchedAt ?? 0) >= (t.lastFetchedAt ?? 0) ? l : t
    // Who reads it is each device's own to say; one the last of them left on two copies at once is gone.
    const by = withReaders(l.by, t.by)
    return { ...theirs(l, t, was), lastFetchedAt, error, ...(by ? { by } : {}) }
  }, base?.calendar.feeds, sameFeed).filter(isGiven)
  const feedIds = new Set(feeds.map((f) => f.id))
  const fresherHere = new Set(feeds.filter((f) => lc.feeds.some((x) => x.id === f.id && (x.lastFetchedAt ?? 0) >= (ic.feeds.find((y) => y.id === f.id)?.lastFetchedAt ?? 0))).map((f) => f.id))
  // A read made before its titles were hidden still has them.
  const hidden = new Set(feeds.filter((f) => !f.titles).map((f) => f.id))
  const external = [...lc.external.filter((x) => feedIds.has(x.feedId) && fresherHere.has(x.feedId)), ...ic.external.filter((x) => feedIds.has(x.feedId) && !fresherHere.has(x.feedId))]
    .map((x) => (hidden.has(x.feedId) && x.title !== 'Busy' ? { ...x, title: 'Busy' } : x))
  const newerPlan = (lc.plannedAt ?? 0) >= (ic.plannedAt ?? 0) ? lc : ic
  // A day's work mark: the later one wins.
  const marks = new Map<string, WorkMark>()
  for (const m of [...(lc.workMarks ?? []), ...(ic.workMarks ?? [])]) {
    const had = marks.get(m.day)
    if (!had || m.at > had.at) marks.set(m.day, m)
  }
  const workMarks = [...marks.values()].sort((a, b) => (a.day < b.day ? -1 : 1))
  const calendar = { events, feeds, external, blocks: newerPlan.blocks, overflow: newerPlan.overflow, unpulled: newerPlan.unpulled ?? null, plannedAt: newerPlan.plannedAt, horizonEnd: newerPlan.horizonEnd, plannedMode: newerPlan.plannedMode, plannedWith: newerPlan.plannedWith, workTime: newerPlan.workTime, workMarks }
  const seen = new Set<string>()
  const clerkLog = [...incoming.clerkLog, ...local.clerkLog]
    .filter((x) => {
      const k = `${x.at}|${x.text}`
      if (seen.has(k)) return false
      seen.add(k)
      return true
    })
    .sort((a, b) => a.at - b.at)
    .slice(-CLERK_LOG_CAP)
  // Birthdays: each device's own list, the later reading of it winning.
  const birthdays = mergeBirthdays(local.birthdays, incoming.birthdays)
  // The account's: what a device keeps to itself is put back after (settleHere).
  const settings = base ? threeWay(accountSettings(base), accountSettings(local), incoming.settings, bothSettings) : incoming.settings
  // One made universal and taken back at once is in neither, unless the other side changed it meanwhile.
  const told = base ? threeWay(base.common ?? {}, local.common ?? {}, incoming.common ?? {}, (key, was, mine, theirs) => (theirs === undefined ? mine : bothSettings(key, was, mine, theirs))) : { ...local.common, ...incoming.common }
  const common = Object.fromEntries(Object.entries(told).filter(([, v]) => v !== undefined))
  const ran = new Set(segments.map((g) => g.entryId))
  const both = goingOn(oneClock(housed({ ...incoming, settings, common: Object.keys(common).length ? common : undefined, ledgers, entries: released(oneEach(entries, (id) => ran.has(id))), trash, supersets, leisure, market, houseRules, recipes, chores, sittings, segments, tokens, clerkLog, desk: kept.desk, calendar, birthdays }), kept, other))
  return settled(both, local, incoming)
}
