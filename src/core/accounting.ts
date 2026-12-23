import type { Id, MayorlyState, Segment, TokenTx } from './model'
import { COUCH_COINS_PER_TOMATO, tokensForTomato } from './rules'

/** Both time and tomatoes come from the same start/end intervals. */
export function segmentMs(seg: Segment, now: number): number {
  return Math.max(0, (seg.end ?? now) - seg.start)
}

export function wholeTomatoes(n: number): number {
  return Math.floor(n + 1e-9)
}

/** How long a tomato is in each interval: as long as the focus block it grew in, whatever Settings say now. */
function lengths(s: MayorlyState): (seg: Segment) => number {
  const sat = new Map(s.sittings.map(x => [x.id, x.tomatoMs]))
  return seg => seg.tomatoMs ?? sat.get(seg.sittingId) ?? s.settings.focusMin * 60_000
}

/** Tomatoes in these intervals. Focus time unless told otherwise. */
function units(s: MayorlyState, now: number, match: (seg: Segment) => boolean, kind: Segment['kind'] = 'focus'): number {
  const length = lengths(s)
  const time = new Map<number, number>()
  for (const seg of s.segments) {
    if (seg.kind !== kind || !match(seg)) continue
    const interval = length(seg)
    if (interval <= 0) continue
    time.set(interval, (time.get(interval) ?? 0) + segmentMs(seg, now))
  }
  return [...time].reduce((n, [interval, ms]) => n + ms / interval, 0)
}

/** Lifetime work on this entry, including partial tomatoes while away from the desk. */
export function entryTomatoes(s: MayorlyState, entryId: Id, now: number): number {
  return units(s, now, seg => seg.entryId === entryId)
}

/** Lifetime time on a couch item in tomatoes, each as long as in the block it was spent in, as for a task. */
export function couchTomatoes(s: MayorlyState, leisureId: Id, now: number): number {
  return units(s, now, seg => seg.leisureId === leisureId, 'leisure')
}

/** Coins a couch item has paid, under this rule or the per-block one before it. */
export function couchCoinsPaid(s: MayorlyState, leisureId: Id): number {
  return s.tokens.filter(t => t.reason === 'leisure' && t.leisureId === leisureId).reduce((n, t) => n - t.amount, 0)
}

export type CouchCharge = { k: number; at: number; sittingId: Id }

/** Every whole tomato these intervals come to, counted over them in order, dated when it was complete. */
function completed(s: MayorlyState, segs: Segment[], now: number): CouchCharge[] {
  const length = lengths(s)
  const out: CouchCharge[] = []
  let acc = 0
  for (const seg of [...segs].sort((a, b) => a.start - b.start)) {
    const len = length(seg)
    if (len <= 0) continue
    const end = seg.end ?? now
    const after = acc + Math.max(0, end - seg.start) / len
    for (let k = wholeTomatoes(acc) + 1; k <= wholeTomatoes(after); k++) out.push({ k, at: Math.min(end, Math.round(seg.start + (k - acc) * len)), sittingId: seg.sittingId })
    acc = after
  }
  return out
}

/**
 * The coins a couch item owes at `now`: one for each whole tomato of its couch time not yet paid,
 * each dated when that tomato completed. The k-th tomato is counted over all its intervals in order,
 * so however the time was split, the coins paid come to its whole tomatoes. Coins the per-block rule
 * took cover the first tomatoes, and one it took for a block partly spent on a task covers the next.
 */
export function couchCharges(s: MayorlyState, leisureId: Id, now: number): CouchCharge[] {
  const paid = couchCoinsPaid(s, leisureId)
  return completed(s, s.segments.filter(seg => seg.kind === 'leisure' && seg.leisureId === leisureId), now).filter(c => c.k > paid)
}

/** The coin record for a couch tomato. Its id is the item and the count, so two computers that settle the same time make one record. */
export function couchCoin(leisureId: Id, c: CouchCharge): TokenTx {
  return { id: `couch:${leisureId}:${c.k}`, at: c.at, amount: -COUCH_COINS_PER_TOMATO, reason: 'leisure', sittingId: c.sittingId, leisureId }
}

/**
 * Settles the couch time in closed intervals that has not been paid for, on load and after a merge,
 * quietly: a save from before this rule, or time another computer sat, comes to what it cost.
 */
export function settleCouch(s: MayorlyState): MayorlyState {
  const closed = { ...s, segments: s.segments.filter(seg => seg.end !== null) }
  const items = new Set(closed.segments.flatMap(seg => (seg.kind === 'leisure' && seg.leisureId ? [seg.leisureId] : [])))
  const add = [...items].flatMap(id => couchCharges(closed, id, 0).map(c => couchCoin(id, c)))
  const have = new Set(s.tokens.map(t => t.id))
  const fresh = add.filter(t => !have.has(t.id))
  return fresh.length ? { ...s, tokens: [...s.tokens, ...fresh] } : s
}

/** The tomatoes on an entry that its harvests have paid for. */
export function harvestedTomatoes(s: MayorlyState, entryId: Id): number {
  return s.tokens.filter(t => t.reason === 'harvest' && t.entryId === entryId)
    .reduce((n, t) => n + (t.tomatoes ?? Math.max(0, t.amount)), 0)
}

/** Only whole, unpaid tomatoes can be harvested. Existing coin records stay unchanged. */
export function unharvestedTomatoes(s: MayorlyState, entryId: Id, now: number): number {
  return Math.max(0, wholeTomatoes(entryTomatoes(s, entryId, now)) - harvestedTomatoes(s, entryId))
}

export const ledgerKey = (ledgerId: Id | null): string => ledgerId ?? ''

export function ledgerTomatoes(s: MayorlyState, sittingId: Id, ledgerId: Id | null, now: number): number {
  return units(s, now, seg => seg.sittingId === sittingId && seg.entryId === null && seg.ledgerId === ledgerId)
}

/** Whether desk time in this ledger mints coins; the tray and a missing ledger do. */
export function ledgerPays(s: MayorlyState, ledgerId: Id | null): boolean {
  const l = ledgerId ? s.ledgers.find((x) => x.id === ledgerId) : null
  return !l || l.pays !== false
}

/** The coin record for a tomato of ledger time. Its id is the sitting, the ledger and the count, so two copies that ripen the same one make one record. */
export function ledgerCoin(s: MayorlyState, sittingId: Id, ledgerId: Id | null, n: number, at: number): TokenTx {
  return { id: `${sittingId}:ledger:${ledgerKey(ledgerId)}:${n}`, at, amount: ledgerPays(s, ledgerId) ? tokensForTomato(n) : 0, reason: 'tomato', tomatoes: 1, sittingId }
}

const least = (counts: number[]): number => (counts.length ? Math.max(0, Math.min(...counts)) : 0)

/**
 * Pays, quietly, for ledger time that is whole tomatoes only now that two copies are one: hours counted on
 * two devices that had not heard of each other were paid under the same numbers, so one of the two payments
 * is gone, and two parts of a tomato were paid by neither. Never more than the merge added: what every copy
 * of a sitting had and never paid was settled long ago, by whatever rule.
 */
export function settleLedgers(s: MayorlyState, one: MayorlyState, other: MayorlyState): MayorlyState {
  // Ledger time by its sitting. What is open yet is paid by the clock.
  const [now, ...before] = [s, one, other].map(x => {
    const by = new Map<Id, Segment[]>()
    for (const seg of x.segments) {
      if (seg.end === null || seg.kind !== 'focus' || seg.entryId !== null) continue
      const list = by.get(seg.sittingId)
      if (list) list.push(seg)
      else by.set(seg.sittingId, [seg])
    }
    return { by, settled: new Map(x.sittings.map(y => [y.id, y.ledgerTomatoes])) }
  })
  const fresh: TokenTx[] = []
  const sittings = s.sittings.map(sitting => {
    const mine = now.by.get(sitting.id) ?? []
    let out = sitting
    for (const ledgerId of new Set(mine.map(seg => seg.ledgerId))) {
      const key = ledgerKey(ledgerId)
      const whole = (list: Segment[] | undefined) => completed(s, (list ?? []).filter(seg => seg.ledgerId === ledgerId), 0)
      const old = least(before.flatMap(c => (c.settled.has(sitting.id) ? [whole(c.by.get(sitting.id)).length - (c.settled.get(sitting.id)?.[key] ?? 0)] : [])))
      const due = whole(mine)
      const add = due.slice((out.ledgerTomatoes?.[key] ?? 0) + old).map(c => ledgerCoin(s, sitting.id, ledgerId, c.k, c.at))
      if (!add.length) continue
      fresh.push(...add)
      out = { ...out, tomatoes: out.tomatoes + add.length, tokens: out.tokens + add.reduce((n, t) => n + t.amount, 0), ledgerTomatoes: { ...out.ledgerTomatoes, [key]: due.length } }
    }
    return out
  })
  return fresh.length ? { ...s, sittings, tokens: [...s.tokens, ...fresh] } : s
}

/**
 * Pays, quietly, for what a cleared entry's time comes to only now that two copies are one: the one gave back what it
 * was paid for time that is the other's, or somebody worked on it elsewhere before it was heard there that it was cleared.
 * Never what every copy that has it had cleared and not paid: that was settled long ago, by whatever rule. Dated when
 * the work ended, which may be hours after the clear: should that time turn out to be another task's, `without` takes
 * back only what was paid since.
 */
export function settleHarvests(s: MayorlyState, one: MayorlyState, other: MayorlyState): MayorlyState {
  const owed = (x: MayorlyState) => {
    const grown = new Map<Id, number>()
    const of = lengths(x)
    for (const seg of x.segments) {
      const length = of(seg)
      if (seg.kind === 'focus' && seg.entryId && seg.end !== null && length > 0) grown.set(seg.entryId, (grown.get(seg.entryId) ?? 0) + Math.max(0, seg.end - seg.start) / length)
    }
    const paid = new Map<Id, number>()
    for (const t of x.tokens) if (t.reason === 'harvest' && t.entryId) paid.set(t.entryId, (paid.get(t.entryId) ?? 0) + (t.tomatoes ?? Math.max(0, t.amount)))
    return new Map(x.entries.map(e => [e.id, e.doneAt === null ? 0 : wholeTomatoes(grown.get(e.id) ?? 0) - (paid.get(e.id) ?? 0)]))
  }
  const due = owed(s)
  if (![...due.values()].some(n => n > 0)) return s
  const before = [owed(one), owed(other)]
  const have = new Set(s.tokens.map(t => t.id))
  const fresh = s.entries.flatMap((e): TokenTx[] => {
    const add = due.get(e.id)! - least(before.flatMap(x => x.get(e.id) ?? []))
    const id = `${e.id}:harvest:${add > 0 ? harvestedTomatoes(s, e.id) : 0}`
    if (add <= 0 || have.has(id)) return []
    const last = s.segments.findLast(x => x.entryId === e.id && x.kind === 'focus' && x.end !== null)
    return [{ id, at: Math.max(e.doneAt!, last?.end ?? 0), amount: ledgerPays(s, e.ledgerId) ? add * tokensForTomato(1) : 0, reason: 'harvest', tomatoes: add, sittingId: last?.sittingId ?? e.id, entryId: e.id }]
  })
  if (!fresh.length) return s
  const paid = (id: Id) => fresh.reduce((n, t) => (t.sittingId === id ? n + t.amount : n), 0)
  return { ...s, tokens: [...s.tokens, ...fresh], sittings: s.sittings.map(x => (paid(x.id) ? { ...x, tokens: x.tokens + paid(x.id) } : x)) }
}

/**
 * The first Windows build paid a coin the minute a tomato ripened, entry or not, as a tomato record
 * with no count and no entry. Under the harvest those coins would be paid a second time when the
 * entry is cleared. Each such record whose minute fell in a focus segment on an entry becomes a
 * one-tomato harvest on that entry, once; id and amount stay, so the balance and the coin history
 * do not change. Records for ledger time are left as they are.
 */
export function settleLegacyCoins(s: MayorlyState): MayorlyState {
  const tokens = s.tokens.map(tx => {
    if (tx.reason !== 'tomato' || tx.tomatoes !== undefined) return tx
    const seg = s.segments.find(seg => seg.sittingId === tx.sittingId && seg.kind === 'focus' && seg.start < tx.at && (seg.end === null || seg.end >= tx.at))
    if (!seg || seg.entryId === null) return tx
    return { ...tx, reason: 'harvest' as const, tomatoes: 1, entryId: seg.entryId }
  })
  return { ...s, tokens }
}

/**
 * The desk has one clock, so its intervals follow one another and never overlap. From 2026-11-19 two
 * copies of the desk each ended one block and both rests came through a merge, so two intervals were
 * open at once; closing only the first open one then kept a stray open through every switch after it,
 * and time was counted two and three times over. Each interval ends no later than the next one
 * starts, which is when the desk moved on. Run on load and after every merge, so a copy that still
 * has the longer ends cannot bring them back: the same intervals always come out the same, whatever order
 * they came in. Two that start together are one block whose end two copies replayed, each under its own
 * id: the longer one counts, or, being equal, the later id. Of two equal ones on different tasks, one was replayed
 * by a device that had not heard of a switch, and the one that goes on with what the desk was on counts. The
 * other holds no time then, and is left out: an app from before this gives such a pair's time to whichever it has last.
 * An empty one ends nobody else's: an agent's switch, stamped by the server's clock, may stand a few seconds after
 * the pick that followed it on a computer whose clock is behind, and would take all of that pick's time.
 */
export function untangle(s: MayorlyState): MayorlyState {
  const order = s.segments.filter((x) => x.end !== x.start)
    .sort((a, b) => a.start - b.start || (a.end ?? Infinity) - (b.end ?? Infinity) || (a.id < b.id ? -1 : 1))
  const task = (x: Segment) => (x.kind === 'rest' ? undefined : x.leisureId ?? x.entryId ?? x.ledgerId)
  let on: Id | null | undefined
  order.forEach((x, n) => {
    const twin = order[n + 1]
    if (twin?.start !== x.start) { if (x.kind !== 'rest') on = task(x) }
    else if (twin.end === x.end && on !== undefined && task(x) === on && task(twin) !== on) [order[n], order[n + 1]] = [twin, x]
  })
  const ends = new Map<Segment, number>()
  order.forEach((x, n) => {
    const next = order[n + 1]?.start
    if (next !== undefined && (x.end === null || x.end > next)) ends.set(x, next)
  })
  const one = withoutTwins(s.segments.map((x) => (ends.has(x) ? { ...x, end: ends.get(x)! } : x)))
  return ends.size || one.length < s.segments.length ? { ...s, segments: one } : s
}

/** The log without the empty intervals that stand in another, or beside one that starts with them: the desk was on that one. */
export function withoutTwins(segments: Segment[]): Segment[] {
  const empty = (x: Segment) => x.end === x.start
  if (!segments.some(empty)) return segments
  const full = segments.filter((x) => !empty(x)).sort((a, b) => a.start - b.start)
  // How far those up to each one go: in an older app's log they may overlap.
  let far = 0
  const reach = full.map((x) => (far = Math.max(far, x.end ?? Infinity)))
  const inside = (at: number) => {
    let [lo, hi] = [0, full.length]
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (full[mid].start <= at) lo = mid + 1
      else hi = mid
    }
    return lo > 0 && reach[lo - 1] > at
  }
  return segments.filter((x) => !empty(x) || !inside(x.start))
}

/** Nothing is lost with a ledger that is gone: its entries go back to the tray, and a superset's slot on it goes. */
export function housed(s: MayorlyState): MayorlyState {
  const gone = (id: Id | null) => id !== null && !s.ledgers.some((l) => l.id === id)
  return {
    ...s,
    entries: s.entries.map((e) => (gone(e.ledgerId) ? { ...e, ledgerId: null } : e)),
    supersets: s.supersets.map((x) => ({ ...x, slots: x.slots.filter((sl) => sl.target.kind !== 'ledger' || !gone(sl.target.ledgerId)) })),
  }
}

/** A sitting's focus time is what its closed intervals add up to: the log is the record, this only sums it. */
export function focusFromLog(s: MayorlyState): MayorlyState {
  const spent = new Map<Id, number>()
  for (const seg of s.segments) {
    if (seg.kind === 'focus') spent.set(seg.sittingId, (spent.get(seg.sittingId) ?? 0) + (seg.end === null ? 0 : seg.end - seg.start))
  }
  return { ...s, sittings: s.sittings.map((x) => (spent.has(x.id) ? { ...x, focusMs: spent.get(x.id)! } : x)) }
}

/**
 * Rebuild derived counts from closed intervals on load/merge, never replay old payments. The entry whose
 * interval is open keeps what its clock has counted so far, or the next tick would count the same tomatoes again.
 */
export function reconcileTomatoes(s: MayorlyState): MayorlyState {
  const closed = { ...s, segments: s.segments.filter(seg => seg.end !== null) }
  const running = s.segments.find(seg => seg.end === null && seg.kind === 'focus')?.entryId
  return {
    ...s,
    entries: s.entries.map(e => ({ ...e, tomatoes: e.doneAt === null ? Math.max(unharvestedTomatoes(closed, e.id, 0), e.id === running ? e.tomatoes ?? 0 : 0) : 0 })),
    sittings: s.sittings.map(sitting => {
      if (sitting.ledgerTomatoes) return sitting
      const segments = s.segments.filter(seg => seg.sittingId === sitting.id && seg.kind === 'focus' && seg.entryId === null)
      const ledgerIds = new Set(segments.map(seg => seg.ledgerId))
      const paid = new Map<Id | null, number>()
      for (const tx of s.tokens) {
        if (tx.sittingId !== sitting.id || tx.reason !== 'tomato') continue
        const seg = segments.find(seg => seg.start < tx.at && (seg.end === null || seg.end >= tx.at))
        if (seg) paid.set(seg.ledgerId, (paid.get(seg.ledgerId) ?? 0) + (tx.tomatoes ?? 1))
      }
      return { ...sitting, ledgerTomatoes: Object.fromEntries([...ledgerIds].map(id => [ledgerKey(id), Math.max(paid.get(id) ?? 0, wholeTomatoes(ledgerTomatoes(closed, sitting.id, id, 0)))])) }
    }),
  }
}
