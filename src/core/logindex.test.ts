import { describe, expect, it } from 'vitest'
import {
  couchCharges, couchCoinsPaid, couchTomatoes, entryTomatoes, harvestedTomatoes, ledgerTomatoes, reconcileTomatoes, unharvestedTomatoes, wholeTomatoes, type CouchCharge,
} from './accounting'
import {
  dayStats, emptyState, entryActivity, entrySpentMs, lastDays, leisureSpentMs, leisureTokensSpent, recentTasks, startOfDay, tomatoesOf,
  type FoundTask, type Id, type MayorlyState, type Segment, type TokenTx,
} from './index'
import { carry, everOn } from './logindex'
import { seeded } from './scale.fixture'

// What the log came to before it had an index: every one of these went through all of it, each time it was asked.
const old = {
  ms: (seg: Segment, now: number) => Math.max(0, (seg.end ?? now) - seg.start),
  lengths(s: MayorlyState): (seg: Segment) => number {
    const sat = new Map(s.sittings.map((x) => [x.id, x.tomatoMs]))
    return (seg) => seg.tomatoMs ?? sat.get(seg.sittingId) ?? s.settings.focusMin * 60_000
  },
  units(s: MayorlyState, now: number, match: (seg: Segment) => boolean, kind: Segment['kind'] = 'focus'): number {
    const length = old.lengths(s)
    const time = new Map<number, number>()
    for (const seg of s.segments) {
      if (seg.kind !== kind || !match(seg)) continue
      const interval = length(seg)
      if (interval <= 0) continue
      time.set(interval, (time.get(interval) ?? 0) + old.ms(seg, now))
    }
    return [...time].reduce((n, [interval, ms]) => n + ms / interval, 0)
  },
  entryTomatoes: (s: MayorlyState, id: Id, now: number) => old.units(s, now, (seg) => seg.entryId === id),
  couchTomatoes: (s: MayorlyState, id: Id, now: number) => old.units(s, now, (seg) => seg.leisureId === id, 'leisure'),
  ledgerTomatoes: (s: MayorlyState, sittingId: Id, ledgerId: Id | null, now: number) => old.units(s, now, (seg) => seg.sittingId === sittingId && seg.entryId === null && seg.ledgerId === ledgerId),
  entrySpentMs: (s: MayorlyState, id: Id, now: number) => s.segments.reduce((n, seg) => (seg.entryId === id && seg.kind === 'focus' ? n + old.ms(seg, now) : n), 0),
  leisureSpentMs: (s: MayorlyState, id: Id, now: number) => s.segments.reduce((n, seg) => (seg.kind === 'leisure' && seg.leisureId === id ? n + old.ms(seg, now) : n), 0),
  couchCoinsPaid: (s: MayorlyState, id: Id) => s.tokens.filter((t) => t.reason === 'leisure' && t.leisureId === id).reduce((n, t) => n - t.amount, 0),
  leisureTokensSpent: (s: MayorlyState, id: Id) => -s.tokens.filter((t) => t.leisureId === id).reduce((n, t) => n + t.amount, 0),
  harvestedTomatoes: (s: MayorlyState, id: Id) => s.tokens.filter((t) => t.reason === 'harvest' && t.entryId === id).reduce((n, t) => n + (t.tomatoes ?? Math.max(0, t.amount)), 0),
  unharvestedTomatoes: (s: MayorlyState, id: Id, now: number) => Math.max(0, wholeTomatoes(old.entryTomatoes(s, id, now)) - old.harvestedTomatoes(s, id)),
  couchCharges(s: MayorlyState, id: Id, now: number): CouchCharge[] {
    const length = old.lengths(s)
    const out: CouchCharge[] = []
    let acc = 0
    for (const seg of s.segments.filter((x) => x.kind === 'leisure' && x.leisureId === id).sort((a, b) => a.start - b.start)) {
      const len = length(seg)
      if (len <= 0) continue
      const end = seg.end ?? now
      const after = acc + Math.max(0, end - seg.start) / len
      for (let k = wholeTomatoes(acc) + 1; k <= wholeTomatoes(after); k++) out.push({ k, at: Math.min(end, Math.round(seg.start + (k - acc) * len)), sittingId: seg.sittingId })
      acc = after
    }
    return out.filter((c) => c.k > old.couchCoinsPaid(s, id))
  },
  recentTasks(s: MayorlyState, limit = 10): FoundTask[] {
    const out: FoundTask[] = []
    const seen = new Set<Id>()
    for (let i = s.segments.length - 1; i >= 0 && out.length < limit; i--) {
      const seg = s.segments[i]
      const id = seg.kind === 'leisure' ? seg.leisureId : seg.kind === 'focus' ? seg.entryId : null
      if (!id || seen.has(id)) continue
      seen.add(id)
      if (seg.kind === 'leisure') {
        const item = s.leisure.find((x) => x.id === id && x.archivedAt === null)
        if (item) out.push({ kind: 'leisure', item })
      } else {
        const entry = s.entries.find((x) => x.id === id && x.doneAt === null)
        if (entry) out.push({ kind: 'entry', entry })
      }
    }
    return out
  },
  dayStats(s: MayorlyState, dayStart: number, now: number) {
    const dayEnd = dayStart + 86_400_000
    const by = new Map<Id | null, number>()
    let focusMs = 0
    for (const seg of s.segments) {
      if (seg.kind !== 'focus') continue
      const a = Math.max(seg.start, dayStart)
      const b = Math.min(seg.end ?? now, dayEnd)
      if (b <= a) continue
      focusMs += b - a
      by.set(seg.ledgerId, (by.get(seg.ledgerId) ?? 0) + (b - a))
    }
    const inDay = (t: number) => t >= dayStart && t < dayEnd
    const txs = s.tokens.filter((t) => inDay(t.at))
    return {
      focusMs,
      tomatoes: txs.reduce((n, t) => n + tomatoesOf(t), 0),
      tokens: txs.reduce((n, t) => n + t.amount, 0),
      cleared: s.entries.filter((e) => e.doneAt !== null && inDay(e.doneAt)).length,
      byLedger: [...by.entries()].map(([ledgerId, ms]) => ({ ledgerId, focusMs: ms })).sort((x, y) => y.focusMs - x.focusMs),
    }
  },
  reconcile(s: MayorlyState): MayorlyState {
    const closed = { ...s, segments: s.segments.filter((seg) => seg.end !== null) }
    const running = s.segments.find((seg) => seg.end === null && seg.kind === 'focus')?.entryId
    return {
      ...s,
      entries: s.entries.map((e) => ({ ...e, tomatoes: e.doneAt === null ? Math.max(old.unharvestedTomatoes(closed, e.id, 0), e.id === running ? e.tomatoes ?? 0 : 0) : 0 })),
      sittings: s.sittings.map((sitting) => {
        if (sitting.ledgerTomatoes) return sitting
        const segments = s.segments.filter((seg) => seg.sittingId === sitting.id && seg.kind === 'focus' && seg.entryId === null)
        const paid = new Map<Id | null, number>()
        for (const tx of s.tokens) {
          if (tx.sittingId !== sitting.id || tx.reason !== 'tomato') continue
          const seg = segments.find((x) => x.start < tx.at && (x.end === null || x.end >= tx.at))
          if (seg) paid.set(seg.ledgerId, (paid.get(seg.ledgerId) ?? 0) + (tx.tomatoes ?? 1))
        }
        return { ...sitting, ledgerTomatoes: Object.fromEntries([...new Set(segments.map((seg) => seg.ledgerId))].map((id) => [id ?? '', Math.max(paid.get(id) ?? 0, wholeTomatoes(old.ledgerTomatoes(closed, sitting.id, id, 0)))])) }
      }),
    }
  },
}

const MIN = 60_000
const T0 = new Date('2026-10-05T07:30:00').getTime()
const [ENTRIES, COUCH, LEDGERS, SITTINGS] = [6, 3, 3, 5].map((n, i) => Array.from({ length: n }, (_, k) => `${'ecls'[i]}${k}`))

/** A log as no person would have one, and an old or merged one may: out of order, on top of itself, open twice, of sittings nobody has, at lengths that do not divide. */
function messy(seed: number): { s: MayorlyState; now: number; next: () => { seg: Segment; coin: TokenTx } } {
  const r = seeded(seed)
  const pick = <T,>(from: T[]) => from[Math.floor(r() * from.length)]
  const s = emptyState()
  s.settings.focusMin = pick([25, 50, 0])
  s.ledgers = LEDGERS.map((id) => ({ id, name: id, code: id, criterion: '', glyph: 'book', handWritten: true, createdAt: T0 }))
  s.entries = ENTRIES.slice(0, 5).map((id, i) => ({ id, title: id, ledgerId: pick([...LEDGERS, null]), estimateMin: null, order: i, createdAt: T0, doneAt: r() < 0.5 ? T0 + Math.floor(r() * 4000) * MIN : null, tomatoes: Math.floor(r() * 3) }))
  s.leisure = COUCH.slice(0, 2).map((id) => ({ id, title: id, createdAt: T0, archivedAt: r() < 0.3 ? T0 : null, cues: [] }))
  s.sittings = SITTINGS.slice(0, 4).map((id) => ({ id, startedAt: T0, endedAt: null, tomatoMs: pick([25, 50, 7, 0]) * MIN, focusMs: 0, tomatoes: 0, tokens: 0, ...(r() < 0.5 ? { ledgerTomatoes: {} } : {}) }))
  let [t, n] = [T0, 0]
  const next = () => {
    const kind = pick(['focus', 'focus', 'focus', 'rest', 'leisure'] as Segment['kind'][])
    const start = (t += Math.floor(r() * 90 - (r() < 0.2 ? 120 : 0)) * MIN + Math.floor(r() * 1000))
    const seg: Segment = {
      id: `g${n++}`, sittingId: pick(SITTINGS), kind, ledgerId: pick([...LEDGERS, null]),
      // One id in both lists, and a rest that names an entry: neither happens, and neither may be read another way than before.
      entryId: r() < 0.2 ? null : pick(kind === 'leisure' ? [...ENTRIES, null, null] : [...ENTRIES, 'c0']),
      ...(kind === 'leisure' || r() < 0.05 ? { leisureId: pick([...COUCH, null]) } : {}),
      ...(r() < 0.25 ? { tomatoMs: pick([25, 13, 0]) * MIN } : {}),
      start, end: r() < 0.06 ? null : start + Math.floor(r() * 80 - 2) * MIN,
    }
    const reason = pick(['tomato', 'harvest', 'leisure', 'purchase', 'refund'] as TokenTx['reason'][])
    const coin: TokenTx = {
      id: `t${n}`, at: start + Math.floor(r() * 60 - 20) * MIN, reason, amount: Math.floor(r() * 5) - 2, sittingId: pick(SITTINGS),
      ...(r() < 0.6 ? { tomatoes: Math.floor(r() * 4) } : {}), ...(reason === 'harvest' ? { entryId: pick(ENTRIES) } : {}), ...(reason === 'leisure' || r() < 0.1 ? { leisureId: pick(COUCH) } : {}),
    }
    return { seg, coin }
  }
  for (let i = Math.floor(r() * 90); i > 0; i--) {
    const { seg, coin } = next()
    s.segments.push(seg)
    if (r() < 0.6) s.tokens.push(coin)
  }
  return { s, now: t + Math.floor(r() * 300 - 60) * MIN, next }
}

/** Everything that reads the log, by the index and as it was. */
function same(s: MayorlyState, now: number): void {
  const said = (f: (id: Id) => unknown, ids: Id[]) => ids.map((id) => f(id))
  for (const at of [now, now + 7 * MIN + 13]) {
    expect(said((id) => entryTomatoes(s, id, at), [...ENTRIES, 'nobody'])).toEqual(said((id) => old.entryTomatoes(s, id, at), [...ENTRIES, 'nobody']))
    expect(said((id) => entrySpentMs(s, id, at), ENTRIES)).toEqual(said((id) => old.entrySpentMs(s, id, at), ENTRIES))
    expect(said((id) => unharvestedTomatoes(s, id, at), ENTRIES)).toEqual(said((id) => old.unharvestedTomatoes(s, id, at), ENTRIES))
    expect(said((id) => couchTomatoes(s, id, at), COUCH)).toEqual(said((id) => old.couchTomatoes(s, id, at), COUCH))
    expect(said((id) => leisureSpentMs(s, id, at), COUCH)).toEqual(said((id) => old.leisureSpentMs(s, id, at), COUCH))
    expect(said((id) => couchCharges(s, id, at), COUCH)).toEqual(said((id) => old.couchCharges(s, id, at), COUCH))
    for (const sitting of SITTINGS) expect(said((id) => ledgerTomatoes(s, sitting, id || null, at), [...LEDGERS, ''])).toEqual(said((id) => old.ledgerTomatoes(s, sitting, id || null, at), [...LEDGERS, '']))
    for (let d = -1; d < 5; d++) expect(dayStats(s, startOfDay(T0) + d * 86_400_000, at)).toEqual(old.dayStats(s, startOfDay(T0) + d * 86_400_000, at))
    expect(lastDays(s, at, 7).map((x) => x.focusMs)).toEqual(lastDays(s, at, 7).map((x) => old.dayStats(s, x.day, at).focusMs))
  }
  expect(said((id) => harvestedTomatoes(s, id), ENTRIES)).toEqual(said((id) => old.harvestedTomatoes(s, id), ENTRIES))
  expect(said((id) => couchCoinsPaid(s, id), COUCH)).toEqual(said((id) => old.couchCoinsPaid(s, id), COUCH))
  expect(said((id) => leisureTokensSpent(s, id), COUCH)).toEqual(said((id) => old.leisureTokensSpent(s, id), COUCH))
  expect(said((id) => everOn(s, id), [...ENTRIES, 'c0', 'nobody'])).toEqual(said((id) => s.segments.some((x) => x.entryId === id), [...ENTRIES, 'c0', 'nobody']))
  for (const limit of [0, 1, 3, 50]) expect(recentTasks(s, limit)).toEqual(old.recentTasks(s, limit))
  for (const e of s.entries) expect(entryActivity(s, e).flatMap((x) => (x.kind === 'focus' ? [x.id] : [])).sort()).toEqual(s.segments.flatMap((x) => (x.entryId === e.id && x.kind === 'focus' ? [x.id] : [])).sort())
}

describe('the index of the log', () => {
  it('says what going through all of it said, of any log at all', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const { s, now } = messy(seed)
      same(s, now)
      expect(reconcileTomatoes(s)).toEqual(old.reconcile(s))
    }
  })

  it('stays right as the desk goes on, from one state to the next', () => {
    for (let seed = 1; seed <= 60; seed++) {
      const { s: first, now, next } = messy(seed)
      const r = seeded(seed + 1000)
      let s = first
      for (let step = 0; step < 12; step++) {
        if (r() < 0.8) same(s, now + step * MIN)
        // As the reducer writes one (`draft`): a copy that holds the same intervals, but for the open ones, and grows at its end.
        const was = s
        s = { ...was, segments: was.segments.map((x) => (x.end === null ? { ...x } : x)), tokens: [...was.tokens], sittings: was.sittings.map((x) => ({ ...x })) }
        carry(was, s)
        if (r() < 0.3) same(s, now + step * MIN)
        if (r() < 0.6) for (const x of s.segments) if (x.end === null && r() < 0.7) x.end = Math.max(x.start, now + step * MIN)
        for (let i = r() < 0.1 ? 80 : Math.floor(r() * 3); i > 0; i--) {
          const { seg, coin } = next()
          s.segments.push(seg)
          s.tokens.push(coin)
        }
        if (r() < 0.3) s.sittings.push({ id: `s${4 + step}`, startedAt: now, endedAt: null, tomatoMs: 13 * MIN, focusMs: 0, tomatoes: 0, tokens: 0, ledgerTomatoes: {} })
        // The state before it is as it was, whoever still shows it.
        if (r() < 0.3) same(was, now + step * MIN)
      }
      same(s, now)
    }
  })
})
