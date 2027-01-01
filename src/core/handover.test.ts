import { describe, expect, it } from 'vitest'
import './frozen.setup'
import {
  balance, blockView, couchTomatoes, entryTomatoes, inPerson, leave, leftAt, meet, reduce, sampleState, unheld, without, wordsOf, SLEEP_GAP_MS,
  type Action, type HudEvent, type MayorlyState,
} from './index'
import { ledgerTomatoes, untangle, withoutTwins } from './accounting'
import { mergeStates, replaceState, yielded } from './merge'

// One desk and several copies of it: the phone in a pocket, a computer that was off or asleep, a second
// computer, and an AI agent acting for one of them on the server's copy. What each may say of the time in between.

const T0 = Date.parse('2026-12-22T15:00:00Z')
const MIN = 60_000
let n = 0

const run = (s: MayorlyState, a: Action, now: number, device: string): { state: MayorlyState; events: HudEvent[] } =>
  reduce(s, a, { now, newId: () => `n${++n}`, random: () => 0.5, device })
const copy = (s: MayorlyState) => JSON.parse(JSON.stringify(s)) as MayorlyState
/** On the desk as a blitz from before 2026-12-27 has it: a block that counts up, with no end. */
const endless = (s: MayorlyState): MayorlyState => ({ ...s, desk: { ...s.desk, block: { ...s.desk.block!, durationMs: null } } })
/** Somebody at a device does something at `now`; `asked`: an agent does, for it. */
const act = (s: MayorlyState, device: string, now: number, a: Action, asked = false) =>
  run(run(copy(s), { type: 'desk/claim', name: device, ...(asked ? { asked } : {}) }, now, device).state, a, now, device).state
const ask = (s: MayorlyState, device: string, now: number, a: Action) => act(run(s, { type: 'desk/tick' }, now, device).state, device, now, a, true)
/** Its clock alone, looked at every `every`: once a second in a computer, once in all in a phone that was locked. */
function clock(s: MayorlyState, device: string, from: number, to: number, every = MIN) {
  for (let t = from; t < to; t += every) s = run(s, { type: 'desk/tick' }, Math.min(to, t + every), device).state
  return s
}
const take = (s: MayorlyState, device: string, now: number, doc: MayorlyState, computer = !device.startsWith('phone-')) =>
  run(s, { type: 'sync/merge', state: copy(doc), syncedAt: T0, agent: 'Claude', computer }, now, device)

/** Report and Dishes to do, Hades on the couch list, `coins` in hand, 25 minutes of focus and 5 of rest that start by themselves. */
function account(coins = 0) {
  let s: MayorlyState = { ...sampleState(T0 - 60 * MIN, () => `s${++n}`), entries: [], leisure: [], tokens: [], segments: [], sittings: [], supersets: [] }
  s = run(s, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, autoStartFocus: true, autoStartRest: true } }, T0, 'x').state
  for (const text of ['legal: Report', 'legal: Dishes']) s = run(s, { type: 'entry/capture', text }, T0, 'x').state
  s = run(s, { type: 'leisure/add', title: 'Hades' }, T0, 'x').state
  if (coins) s = { ...s, tokens: [{ id: 'gift', at: T0 - MIN, amount: coins, reason: 'harvest', tomatoes: coins, sittingId: 'old' }] }
  const id = (title: string) => (s.entries.find((e) => e.title === title) ?? s.leisure.find((x) => x.title === title))!.id
  return { s, report: id('Report'), dishes: id('Dishes'), hades: id('Hades'), legal: s.entries[0].ledgerId! }
}
const minutes = (s: MayorlyState, id: string, now: number) =>
  Math.round(s.segments.filter((x) => (x.entryId === id || x.leisureId === id) && x.kind !== 'rest').reduce((ms, x) => ms + (x.end ?? now) - x.start, 0) / MIN)

/** What must hold of any copy: one open interval at most, and only behind a running desk; none over another; the coins the time gives. */
function sound(s: MayorlyState, now: number) {
  const open = s.segments.filter((x) => x.end === null)
  expect(open.length).toBe(s.desk.status === 'running' ? 1 : 0)
  const spans = s.segments.map((x) => [x.start, x.end ?? now]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
  spans.forEach(([start], i) => expect(i === 0 ? start : spans[i - 1][1]).toBeLessThanOrEqual(start))
  for (const x of s.leisure) expect(s.tokens.filter((t) => t.leisureId === x.id && t.reason === 'leisure').length).toBe(Math.floor(couchTomatoes(s, x.id, now) + 1e-9))
}

describe('a word stamped by a clock that is ahead', () => {
  it('ends this device\'s run at its own now, not in its future', () => {
    const { s, report, dishes } = account()
    // The PC is an hour ahead. Report there; Dishes on the Mac a minute later; Report on the PC again, four minutes after that.
    const off = 60 * MIN
    const pc = act(s, 'pc', T0 + off, { type: 'desk/select', entryId: report })
    const mac = act(take(s, 'mac', T0 + 1000, pc).state, 'mac', T0 + MIN, { type: 'desk/select', entryId: dishes })
    const again = act(take(pc, 'pc', T0 + MIN + 1000 + off, mac).state, 'pc', T0 + 5 * MIN + off, { type: 'desk/select', entryId: report })
    const now = T0 + 5 * MIN + 1000
    for (const type of ['sync/merge', 'sync/replace'] as const) {
      const after = without(mac, again, meet(mac, again).mine.off, now)
      expect(after.segments.find((x) => x.entryId === dishes && x.start === T0 + MIN)?.end, type).toBe(now)
    }
    // One that ended by a clock that was right is cut where the word was given.
    const cut = without(act(mac, 'mac', T0 + 4 * MIN, { type: 'desk/pause' }), again, [[T0 + 2 * MIN, Infinity]], now)
    expect(minutes(cut, dishes, now)).toBe(1)
  })

  it('says nothing of when the desk was last used, when it was left running', () => {
    const { s, report, dishes } = account()
    const pc = act(s, 'pc', T0 + 60 * MIN, { type: 'desk/select', entryId: report })
    const mac = act(take(s, 'mac', T0 + 1000, pc).state, 'mac', T0 + MIN, { type: 'desk/select', entryId: dishes })
    expect(mac.desk.device!.at).toBeGreaterThan(T0 + 60 * MIN)
    expect(leftAt(mac, T0 + 40 * MIN, T0 + 3 * MIN)).toBe(T0 + 3 * MIN)
    expect(leftAt(mac, T0 + 40 * MIN, null)).toBe(T0 + MIN)
    // Once that time has come by this clock too, it is as good as any.
    expect(leftAt(mac, T0 + 14 * 60 * MIN, null)).toBe(T0 + 25 * MIN + 1000)
  })
})

describe('a desk taken while its device ran on', () => {
  it('stops at a pause asked of an agent, though the phone rang every block end since', () => {
    const { s, report } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    const doc = ask(phone, 'phone-1', T0 + 10 * MIN, { type: 'desk/pause' })
    // Locked in a pocket, then opened an hour later: the tick replays it all before the first pull.
    const now = T0 + 70 * MIN
    const woke = clock(phone, 'phone-1', T0, now, 70 * MIN)
    expect(minutes(woke, report, now)).toBeGreaterThan(50)
    const after = take(woke, 'phone-1', now, doc).state
    sound(after, now)
    expect(after.desk.status).toBe('paused')
    expect(minutes(after, report, now)).toBe(10)
    // Taken up again and cleared a minute later: ten minutes grew nothing.
    const later = act(act(after, 'phone-1', now, { type: 'desk/resume' }), 'phone-1', now + MIN, { type: 'entry/complete', id: report })
    expect(balance(later)).toBe(0)
  })

  it('has the other task from the switch on, and counts the blocks that ended since on that one', () => {
    const { s, report, dishes } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    const doc = ask(phone, 'phone-1', T0 + 10 * MIN, { type: 'desk/select', entryId: dishes })
    const now = T0 + 70 * MIN
    let after = take(clock(phone, 'phone-1', T0, now, 70 * MIN), 'phone-1', now, doc).state
    after = run(after, { type: 'desk/tick' }, now, 'phone-1').state
    sound(after, now)
    expect([minutes(after, report, now), minutes(after, dishes, now)]).toEqual([10, 50])
  })

  it('gives back what the server had the phone run on for, when an agent changed something there meanwhile', () => {
    for (const [what, stop] of [['couch', 32], ['ledger', 32], ['task', 32], ['couch', 42], ['ledger', 42], ['task', 42]] as const) {
      const { s: fresh, hades, report, dishes, legal } = account(9)
      const s = what === 'ledger' ? act(fresh, 'phone-1', T0, { type: 'entry/complete', id: dishes }) : fresh
      // Ten minutes of Report, then the other for the rest of the block: its tomato is whole at 40, in the middle of the next one.
      const first = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
      const other: Action = what === 'couch' ? { type: 'desk/select', leisureId: hades } : what === 'task' ? { type: 'desk/select', entryId: dishes } : { type: 'desk/select', ledgerId: legal, entryId: null } as Action
      const phone = act(clock(first, 'phone-1', T0, T0 + 10 * MIN), 'phone-1', T0 + 10 * MIN, what === 'ledger' ? { type: 'entry/complete', id: report } : other)
      const over = T0 + stop * MIN
      const gone = act(clock(phone, 'phone-1', T0 + 10 * MIN, over), 'phone-1', over, { type: 'desk/standDown' })
      const now = T0 + 45 * MIN
      const there = run(clock(copy(phone), 'phone-1', T0 + 10 * MIN, now), { type: 'entry/note', id: dishes, text: 'ask about the date' }, now, 'mayorly-connector').state
      const s2 = run(gone, { type: 'sync/merge', state: copy(there), syncedAt: T0, base: phone }, now + 10 * MIN, 'phone-1').state
      sound(s2, now + 10 * MIN)
      // As it is where nobody changed anything meanwhile.
      const [told, plain] = [s2, gone].map((x) => ({ desk: x.desk.status, coins: balance(x), sittings: x.sittings.map((y) => [y.tomatoes, y.tokens, Object.values(y.ledgerTomatoes ?? {}).filter(Boolean)]), grown: x.entries.map((e) => [e.title, e.tomatoes]) }))
      expect(told, `${what}, ${stop}`).toEqual(plain)
    }
  })
  it('gives back the coins the couch took after the pause', () => {
    const { s, hades } = account(12)
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', leisureId: hades })
    const doc = ask(phone, 'phone-1', T0 + 10 * MIN, { type: 'desk/pause' })
    const now = T0 + 100 * MIN
    const woke = clock(phone, 'phone-1', T0, now, 100 * MIN)
    expect(balance(woke)).toBeLessThan(12)
    const after = take(woke, 'phone-1', now, doc).state
    sound(after, now)
    expect([balance(after), minutes(after, hades, now)]).toEqual([12, 10])
  })

  it('and those ledger time paid, when somebody took it at another computer while this one was cut off', () => {
    const { s: fresh, legal, report, dishes } = account(3)
    const s = run(fresh, { type: 'entry/capture', text: 'dance: Practice' }, T0, 'x').state
    const practice = s.entries.find((e) => e.title === 'Practice')!.id
    // Nothing open in the ledger, so its time pays as it goes.
    let mac = act(act(s, 'mac', T0, { type: 'entry/complete', id: report }), 'mac', T0, { type: 'entry/complete', id: dishes })
    mac = act(mac, 'mac', T0, { type: 'desk/select', ledgerId: legal })
    const at = T0 + 30 * MIN
    // Both had heard of each other until then, and the first block has paid its coin.
    mac = clock(mac, 'mac', T0, at)
    expect(balance(mac)).toBe(4)
    const now = T0 + 120 * MIN
    const pc = clock(act(mac, 'pc', at + 5 * MIN, { type: 'desk/select', entryId: practice }), 'pc', at + 5 * MIN, now)
    const alone = clock(mac, 'mac', at, now)
    expect(balance(alone)).toBeGreaterThan(5)
    const after = take(alone, 'mac', now, pc).state
    sound(after, now)
    expect(after.desk).toMatchObject({ status: 'paused', device: { id: 'pc' } })
    expect(balance(after)).toBe(4)
    const sitting = after.sittings.find((x) => Object.keys(x.ledgerTomatoes ?? {}).length)!
    expect(sitting).toMatchObject({ tomatoes: 1, tokens: 1, ledgerTomatoes: { [legal]: 1 } })
    // And the other computer, hearing back from this one, has the same.
    const there = take(pc, 'pc', now, after).state
    expect([balance(there), there.segments.filter((x) => x.kind === 'focus').length]).toEqual([4, after.segments.filter((x) => x.kind === 'focus').length])
  })

  it('and ledger time only this copy has, of a document that is taken whole, but nothing that was settled long ago', () => {
    const { s: fresh, legal, report, dishes } = account()
    let mac = act(act(fresh, 'mac', T0, { type: 'entry/complete', id: report }), 'mac', T0, { type: 'entry/complete', id: dishes })
    mac = clock(act(mac, 'mac', T0, { type: 'desk/select', ledgerId: legal }), 'mac', T0, T0 + 80 * MIN)
    const done = act(mac, 'mac', T0 + 80 * MIN, { type: 'desk/pause' })
    expect(balance(done)).toBe(2)
    const sitting = done.desk.sittingId!
    const paid = (x: MayorlyState) => [balance(x), x.sittings.find((y) => y.id === sitting)?.ledgerTomatoes?.[legal]]
    // The server's copy has neither the last block nor its coin.
    const last = done.segments.filter((g) => g.kind === 'focus').at(-2)!
    const less = { ...copy(done), segments: done.segments.filter((g) => g.start < last.start), tokens: done.tokens.slice(0, -1), sittings: done.sittings.map((x) => (x.id === sitting ? { ...x, ledgerTomatoes: { [legal]: 1 } } : x)) }
    expect(paid(replaceState(done, less, 'mac'))).toEqual([2, 2])
    // Time both have and neither paid, as an older app left it, is not paid now.
    const old = { ...done, tokens: less.tokens, sittings: less.sittings }
    for (const x of [replaceState(old, copy(old), 'mac'), mergeStates(old, copy(old), T0, 'mac'), mergeStates(old, copy(old), null, 'pc')]) expect(paid(x)).toEqual([1, 1])
  })

  it('pays for all the time on a cleared task, whichever copy had it, but not for what was cleared unpaid long ago', () => {
    const { s, report } = account()
    const harvested = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'harvest' && t.entryId === report).reduce((n, t) => n + (t.tomatoes ?? 0), 0)
    // Two hours of it on the Mac, which has no connection. An agent clears it meanwhile, off the desk of the copy it has.
    const mac = clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, T0 + 120 * MIN)
    const doc = run(copy(s), { type: 'entry/complete', id: report }, T0 + 60 * MIN, 'connector').state
    const now = T0 + 120 * MIN
    for (const type of ['mac', 'pc']) {
      const x = type === 'mac' ? take(mac, 'mac', now, doc).state : take(doc, 'pc', now, mac).state
      sound(x, now)
      expect(x.entries.find((e) => e.id === report)!.doneAt).not.toBeNull()
      // On the Mac the desk has left it, and the block it was in the middle of counts. Elsewhere that one still goes on.
      expect(harvested(x), type).toBe(Math.floor(entryTomatoes(type === 'mac' ? x : unheld(x), report, type === 'mac' ? now : T0 + 115 * MIN) + 1e-9))
      // Dated when that work ended, long after the clear.
      const ended = Math.max(...x.segments.filter((g) => g.entryId === report && g.kind === 'focus').map((g) => g.end ?? 0))
      expect(ended).toBeGreaterThan(T0 + 110 * MIN)
      expect(x.tokens.filter((t) => t.entryId === report).every((t) => t.amount === t.tomatoes && t.at === ended)).toBe(true)
    }
    // Cleared by an older app that did not pay: every copy has it so, and it stays so, whatever is merged.
    const cleared = act(mac, 'mac', now, { type: 'entry/complete', id: report })
    expect(harvested(cleared)).toBe(4)
    const old = { ...cleared, tokens: [] as MayorlyState['tokens'] }
    for (const x of [replaceState(old, copy(old), 'mac'), mergeStates(old, copy(old), T0, 'mac'), mergeStates(old, copy(old), null, 'pc')]) expect(harvested(x)).toBe(0)
    // One tomato more on it elsewhere is paid, and only that one; its sitting has the coin, unless the ledger does not pay.
    const run_ = old.segments.find((g) => g.entryId === report)!
    const more = { ...copy(old), segments: [...old.segments, { ...run_, id: 'more', start: now + 60 * MIN, end: now + 85 * MIN }] }
    const sitting = (x: MayorlyState) => x.sittings.find((y) => y.id === run_.sittingId)!.tokens
    for (const x of [mergeStates(old, more, T0, 'mac'), mergeStates(more, old, T0, 'pc')]) expect([harvested(x), sitting(x) - sitting(old)]).toEqual([1, 1])
    const free = (x: MayorlyState) => ({ ...copy(x), ledgers: x.ledgers.map((l) => ({ ...l, pays: false })) })
    const unpaid = mergeStates(free(old), free(more), T0, 'mac')
    expect([harvested(unpaid), unpaid.tokens.map((t) => t.amount)]).toEqual([1, [0]])
    // One harvest and never two, whoever merges first.
    const [one, two] = [take(mac, 'mac', now, doc).state, take(doc, 'pc', now, mac).state]
    expect(harvested(take(one, 'mac', now + MIN, two).state)).toBe(harvested(one))
    expect(harvested(take(two, 'pc', now + MIN, one).state)).toBe(harvested(one))
  })

  it('pays for the end of a run on a cleared task when somebody takes the desk over from it', () => {
    const { s, report, dishes } = account()
    const harvested = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'harvest' && t.entryId === report).reduce((n, t) => n + (t.tomatoes ?? 0), 0)
    // Ten minutes of it, then a run on the Mac: the fourth tomato is whole fifteen minutes into the fourth block.
    const early = act(act(s, 'mac', T0 - 30 * MIN, { type: 'desk/select', entryId: report }), 'mac', T0 - 20 * MIN, { type: 'desk/standDown' })
    const mac = clock(act(early, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, T0 + 100 * MIN)
    const doc = run(copy(early), { type: 'entry/complete', id: report }, T0 + MIN, 'connector').state
    const on = take(doc, 'pc', T0 + 100 * MIN, mac).state
    expect([on.desk.device!.id, harvested(on)]).toEqual(['mac', 3])
    const over = act(on, 'pc', T0 + 106 * MIN, { type: 'desk/select', entryId: dishes })
    expect([minutes(over, report, T0 + 106 * MIN), harvested(over)]).toEqual([101, 4])
  })

  it('and takes back what it paid when that time turns out to be another device\'s, but not what was paid at the clear', () => {
    const { s, report, dishes } = account()
    const harvested = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'harvest' && t.entryId === report).reduce((n, t) => n + (t.tomatoes ?? 0), 0)
    const start = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // Forty minutes in, an agent clears it on the server's copy: one tomato, paid. The Mac, cut off, works on at it for hours.
    const doc = run(run(copy(clock(start, 'mac', T0, T0 + 40 * MIN)), { type: 'desk/claim', name: 'mac', asked: true }, T0 + 40 * MIN, 'mac').state, { type: 'entry/complete', id: report }, T0 + 40 * MIN, 'mac').state
    expect(harvested(doc)).toBe(1)
    const now = T0 + 400 * MIN
    const mac = clock(act(clock(start, 'mac', T0, T0 + 60 * MIN), 'mac', T0 + 60 * MIN, { type: 'desk/select', entryId: report }), 'mac', T0 + 60 * MIN, now)
    // The PC, cut off too, was told of Dishes a minute after the Mac's own last word.
    const pc = clock(act(s, 'pc', T0 + 61 * MIN, { type: 'desk/select', entryId: dishes }), 'pc', T0 + 61 * MIN, now)
    const back = take(mac, 'mac', now, doc).state
    expect(harvested(back)).toBe(Math.floor(entryTomatoes(back, report, now) + 1e-9))
    expect(harvested(back)).toBeGreaterThan(9)
    for (const x of [take(pc, 'pc', now, back).state, take(back, 'mac', now, pc).state]) {
      sound(x, now)
      expect([minutes(x, report, now), harvested(x)]).toEqual([36, 1])
    }
  })

  it('pays for the hours two devices each counted before they heard of each other, under numbers both had used', () => {
    const { s: fresh, legal, report, dishes } = account(3)
    let mac = act(act(fresh, 'mac', T0, { type: 'entry/complete', id: report }), 'mac', T0, { type: 'entry/complete', id: dishes })
    mac = act(mac, 'mac', T0, { type: 'desk/select', ledgerId: legal })
    // The PC last heard at the start; it finds the Mac gone, and goes on with the same sitting two hours later.
    const at = T0 + 120 * MIN
    const now = T0 + 240 * MIN
    const pc = clock(act(take(fresh, 'pc', T0 + 1000, mac).state, 'pc', at, { type: 'desk/resume' }), 'pc', at, now)
    // The Mac had only lost the network, and its two hours were worked.
    const there = take(clock(mac, 'mac', T0, now), 'mac', now, pc).state
    const time = (x: MayorlyState) => x.segments.filter((g) => g.kind === 'focus' && !g.entryId).reduce((ms, g) => ms + (g.end ?? now) - g.start, 0) / (25 * MIN)
    const paid = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'tomato')
    expect(time(there)).toBeGreaterThan(time(pc) + 3)
    expect(paid(there).length).toBe(Math.floor(time(there) + 1e-9))
    expect(new Set(paid(there).map((t) => t.id)).size).toBe(paid(there).length)
    const sitting = there.sittings.find((x) => x.ledgerTomatoes?.[legal])!
    expect(sitting.ledgerTomatoes![legal]).toBe(paid(there).length)
    // Hearing back, the PC has the same and pays nothing again; nor does either on the next sync.
    const back = take(pc, 'pc', now, there).state
    expect(paid(back).map((t) => t.id).sort()).toEqual(paid(there).map((t) => t.id).sort())
    expect(balance(take(there, 'mac', now + 1000, back).state)).toBe(balance(there))
  })

  it('takes back the end the clock put to a sitting that had gone on elsewhere', () => {
    const { s, hades } = account(1)
    // One coin: the couch ends when it is spent.
    const mac = act(s, 'mac', T0, { type: 'desk/select', leisureId: hades })
    const doc = ask(mac, 'mac', T0 + 5 * MIN, { type: 'desk/pause' })
    const now = T0 + 90 * MIN
    const alone = clock(mac, 'mac', T0, now)
    expect(alone.desk.status).toBe('idle')
    const after = take(alone, 'mac', now, doc).state
    sound(after, now)
    expect(after.desk).toMatchObject({ status: 'paused', block: { leisureId: hades } })
    expect(after.sittings.find((x) => x.id === after.desk.sittingId)?.endedAt).toBeNull()
    expect(balance(after)).toBe(1)
  })

  it('stops at the first time it was taken, not the last, when it slept through several', () => {
    const { s, report, dishes, hades } = account(3)
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // Cut off from here on: the PC takes it, and an agent moves it on for the PC half an hour later.
    let there = act(mac, 'pc', T0 + 10 * MIN, { type: 'desk/select', entryId: dishes })
    there = ask(clock(there, 'pc', T0 + 10 * MIN, T0 + 40 * MIN), 'pc', T0 + 40 * MIN, { type: 'desk/select', leisureId: hades })
    expect(meet(mac, there)).toMatchObject({ mine: { off: [[T0 + 10 * MIN, Infinity]], twice: [] }, theirs: { off: [], twice: [], since: null }, last: 'theirs' })
    const now = T0 + 60 * MIN
    const after = take(clock(mac, 'mac', T0, now), 'mac', now, clock(there, 'pc', T0 + 40 * MIN, now)).state
    sound(after, now)
    expect(minutes(after, report, now)).toBe(10)
    expect(after.desk).toMatchObject({ device: { id: 'pc' }, block: { leisureId: hades } })
    // The record of it outlives a desk that goes idle.
    const idle = act(there, 'pc', now, { type: 'desk/standDown' })
    expect(idle.desk.status).toBe('idle')
    expect(meet(mac, idle).mine).toEqual({ off: [[T0 + 10 * MIN, Infinity]], twice: [], since: T0 + 10 * MIN })
  })

  it('and the copy of the device it was taken from is cut the same way where it was taken', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const at = T0 + 10 * MIN
    // Taken at the PC, which was cut off then: the Mac went on, and has told the server so by the time the PC is back.
    const now = T0 + 90 * MIN
    const pc = clock(act(mac, 'pc', at, { type: 'desk/select', entryId: dishes }), 'pc', at, now)
    const after = take(pc, 'pc', now, clock(mac, 'mac', T0, now)).state
    sound(after, now)
    expect(minutes(after, report, now)).toBe(10)
    expect(minutes(after, dishes, now)).toBe(minutes(pc, dishes, now))
  })

  it('keeps the minutes at another computer in between, on the very block both had', () => {
    const { s, report, dishes } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    // Resumed at the PC ten minutes in: the block goes on there. The phone, not having heard, picks Dishes five minutes later.
    const pc = clock(act(take(s, 'pc', T0 + 1000, phone).state, 'pc', T0 + 10 * MIN, { type: 'desk/resume' }), 'pc', T0 + 10 * MIN, T0 + 15 * MIN)
    const here = act(clock(phone, 'phone-1', T0, T0 + 15 * MIN), 'phone-1', T0 + 15 * MIN, { type: 'desk/select', entryId: dishes })
    const now = T0 + 20 * MIN
    for (const both of [take(here, 'phone-1', now, pc).state, take(clock(pc, 'pc', T0 + 15 * MIN, now), 'pc', now, here).state]) {
      const x = unheld(both)
      expect(x.desk).toMatchObject({ device: { id: 'phone-1' }, block: { entryId: dishes } })
      expect([minutes(x, report, now), minutes(x, dishes, now)]).toEqual([15, 5])
    }
  })

  it('keeps what a person did here since, which is the later word, and not the minute between the two', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const doc = ask(mac, 'mac', T0 + 10 * MIN, { type: 'desk/pause' })
    const here = act(clock(mac, 'mac', T0, T0 + 11 * MIN), 'mac', T0 + 11 * MIN, { type: 'desk/select', entryId: dishes })
    const after = take(here, 'mac', T0 + 12 * MIN, doc)
    expect(after.events).toEqual([])
    expect(after.state.desk).toMatchObject({ status: 'running', block: { entryId: dishes } })
    expect(minutes(after.state, report, T0 + 12 * MIN)).toBe(10)
    expect(minutes(after.state, dishes, T0 + 12 * MIN)).toBe(1)
  })
})

describe('a desk another device holds', () => {
  it('is the running one again when it is acted on or sent, so no time is lost to the hold', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // The PC hears of it five minutes in and holds it there.
    const pc = take(s, 'pc', T0 + 5 * MIN, clock(mac, 'mac', T0, T0 + 5 * MIN)).state
    expect(pc.desk).toMatchObject({ status: 'paused', heldAt: T0 + 5 * MIN })
    const sent = unheld(pc)
    expect(sent.desk).toMatchObject({ status: 'running', heldAt: null, runStartedAt: T0 })
    expect(sent.segments.filter((x) => x.end === null)).toHaveLength(1)
    expect(blockView(sent, T0 + 20 * MIN)?.elapsedMs).toBe(20 * MIN)
    // An agent asked for the Mac's next task at minute 20 finds twenty minutes on the first.
    const asked = ask(sent, 'mac', T0 + 20 * MIN, { type: 'desk/select', entryId: dishes })
    expect(minutes(asked, report, T0 + 20 * MIN)).toBe(20)
    // Nothing to undo in a desk that stands still by itself, or one nobody holds.
    expect(unheld(mac)).toBe(mac)
  })

  it('goes on with what was asked for when it was on that itself, cut off, and stops at the end of a block it never saw', () => {
    const { s, report, dishes } = account()
    const at = (m: number) => T0 + m * MIN
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // Cut off, somebody there goes to Dishes; an agent, who has not heard, puts Dishes on there a second later.
    const alone = act(clock(mac, 'mac', T0, at(40)), 'mac', at(40), { type: 'desk/select', entryId: dishes })
    const doc = ask(mac, 'mac', at(40) + 1000, { type: 'desk/select', entryId: dishes })
    const now = at(95)
    const back = take(clock(alone, 'mac', at(40), now), 'mac', now, doc).state
    sound(back, now)
    expect(back.desk).toMatchObject({ status: 'running', heldAt: null })
    expect(minutes(back, dishes, now)).toBeGreaterThan(40)
    // On Report all that while: nobody there saw Dishes begin.
    const other = take(clock(mac, 'mac', T0, now), 'mac', now, doc).state
    expect(other.desk.status).toBe('paused')
    expect(minutes(other, dishes, now)).toBeLessThanOrEqual(25)
    // Nor is one rest another: it was resting from Dishes, and the agent's follows Report.
    const resting = clock(act(act(mac, 'mac', at(10), { type: 'desk/select', entryId: dishes }), 'mac', at(12), { type: 'desk/skip' }), 'mac', at(12), now)
    const rest = take(resting, 'mac', now, ask(mac, 'mac', at(12) + 1000, { type: 'desk/skip' })).state
    expect(rest.desk.status).toBe('paused')
    // Nor did it run on where it was asleep.
    const slept = run(clock(alone, 'mac', at(40), at(50)), { type: 'desk/pause', at: at(50) }, at(50), 'mac').state
    expect(take(slept, 'mac', now, doc).state.desk.status).toBe('paused')
  })

  it('has all of what was asked for when it was on that itself, cut off, until somebody there did something else', () => {
    const { s, report, dishes } = account()
    const at = (m: number) => T0 + m * MIN
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // Cut off, and on its second block of Report. An agent begins the flow there, which has Report first as well.
    const doc = ask(mac, 'mac', at(31), { type: 'desk/deploy', mode: 'blitz' })
    expect(doc.desk.block?.entryId).toBe(report)
    const on = clock(mac, 'mac', T0, at(75))
    for (const next of [{ type: 'desk/select', entryId: dishes }, { type: 'desk/pause' }] as Action[]) {
      const here = act(on, 'mac', at(75), next)
      const back = take(clock(here, 'mac', at(75), at(80)), 'mac', at(80), doc).state
      sound(back, at(80))
      // Until the flow began, its first block, and 14 minutes of its second behind a rest.
      expect(minutes(back, report, at(80))).toBe(26 + 25 + 14)
      expect(minutes(back, dishes, at(80))).toBe(next.type === 'desk/pause' ? 0 : 5)
    }
    // Closed in the middle of that with its timer left going, it ran its block out and no more: and so does the flow's.
    const left = clock(run(clock(mac, 'mac', T0, at(40)), { type: 'desk/leave', at: at(40), on: true }, at(40), 'mac').state, 'mac', at(40), at(74))
    const opened = act(run(left, { type: 'desk/back' }, at(74), 'mac').state, 'mac', at(75), { type: 'desk/select', entryId: dishes })
    expect(minutes(take(opened, 'mac', at(76), doc).state, report, at(76))).toBe(26 + 25)
    // And one that was on something else never saw the flow begin.
    const other = act(clock(act(clock(mac, 'mac', T0, at(20)), 'mac', at(20), { type: 'desk/select', entryId: dishes }), 'mac', at(20), at(75)), 'mac', at(75), { type: 'desk/pause' })
    expect(minutes(take(other, 'mac', at(76), doc).state, report, at(76))).toBeLessThanOrEqual(20 + 25)
  })

  it('goes by its own word on whether somebody is there, when it was closed with its timer left going and opened again cut off', () => {
    const { s, report } = account()
    const at = (m: number) => T0 + m * MIN
    const closed = run(clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, at(20)), { type: 'desk/leave', at: at(20), on: true }, at(20), 'mac').state
    // All the account knows is that it was closed. Opened two minutes later with no line, somebody went on there.
    const doc = ask(closed, 'mac', at(31), { type: 'desk/deploy', mode: 'blitz' })
    const mac = clock(run(copy(closed), { type: 'desk/back' }, at(22), 'mac').state, 'mac', at(22), at(95))
    const back = take(mac, 'mac', at(95), doc).state
    sound(back, at(95))
    expect(back.desk.status).toBe('running')
    const later = clock(run(back, { type: 'desk/back' }, at(95), 'mac').state, 'mac', at(95), at(100))
    expect(minutes(later, report, at(100))).toBe(26 + 25 + 25 + 9)
  })

  it('runs on when it comes home, and is said only if it was asked just now', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    for (const [gap, said] of [[20_000, ['switch']], [10 * MIN, []]] as const) {
      const at = T0 + 3 * MIN
      const doc = ask(mac, 'mac', at, { type: 'desk/select', entryId: dishes })
      // An app from before this sent its own view: the desk held.
      const held = take(s, 'pc', at + 5000, doc).state
      expect(held.desk.heldAt).toBe(at + 5000)
      const r = take(mac, 'mac', at + gap, held)
      expect(r.state.desk).toMatchObject({ status: 'running', heldAt: null, block: { entryId: dishes } })
      expect(r.events.map((e) => e.type)).toEqual(said)
      sound(r.state, at + gap)
      expect(minutes(r.state, dishes, at + gap)).toBe(Math.round(gap / MIN))
    }
  })
})

describe('a phone that was locked through many blocks', () => {
  it('goes on with what was there to do as each of them began, whenever it is looked at', () => {
    const { s, report, legal } = account()
    const at = (m: number) => T0 + m * MIN
    // Time in a ledger, with one task of it that is put off for three hours.
    const later = run(s, { type: 'entry/update', id: report, patch: { notBefore: at(180) } }, T0, 'phone-1').state
    const only = { ...later, entries: later.entries.filter((e) => e.id === report) }
    const phone = act(only, 'phone-1', T0, { type: 'desk/select', ledgerId: legal, entryId: null })
    expect(phone.desk.block?.entryId).toBeNull()
    const watched = clock(phone, 'phone-1', T0, at(300))
    for (const every of [7 * MIN, 200 * MIN, 300 * MIN]) {
      const locked = clock(phone, 'phone-1', T0, at(300), every)
      expect(locked.segments.map((x) => [x.entryId, x.start, x.end])).toEqual(watched.segments.map((x) => [x.entryId, x.start, x.end]))
    }
    expect(Math.min(...watched.segments.filter((x) => x.entryId === report).map((x) => x.start))).toBeGreaterThanOrEqual(at(180))
  })
})

describe('a block that is over as it begins', () => {
  it('leaves no two intervals of one name, and two copies of it still meet', () => {
    const { s, report, dishes } = account()
    const at = (m: number) => T0 + m * MIN
    // On its second block of focus, which the clock began at minute 30, with more behind it than it lasts.
    const mac = clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, at(30))
    expect(mac.desk.block?.kind).toBe('focus')
    const over = { ...mac, desk: { ...mac.desk, bankMs: 26 * MIN } }
    const on = run(over, { type: 'desk/tick' }, at(31), 'mac').state
    expect(on.desk.block?.kind).toBe('rest')
    expect(new Set(on.segments.map((x) => x.id)).size).toBe(on.segments.length)
    // The same on every copy that replays it.
    expect(run(over, { type: 'desk/tick' }, at(33), 'pc').state.segments.map((x) => x.id)).toEqual(on.segments.map((x) => x.id))
    const pc = act(mac, 'pc', at(32), { type: 'desk/select', entryId: dishes })
    sound(take(on, 'mac', at(34), pc).state, at(34))
    // A copy that has two of one name from before says so by nothing worse than being taken as it is.
    const two = { ...on, segments: on.segments.map((x) => ({ ...x, id: x.id.replace('+', '') })) }
    expect(without(two, two, [], at(34))).toBe(two)
  })
})

describe('a hold an app from before this sent on', () => {
  it('is a run that goes on, to a third device too', () => {
    const { s, report } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const held = take(s, 'pc', T0 + 5 * MIN, mac).state
    expect(held.desk).toMatchObject({ status: 'paused', heldAt: T0 + 5 * MIN })
    const phone = take(s, 'phone-1', T0 + 20 * MIN, held).state
    expect(phone.desk).toMatchObject({ device: { id: 'mac' }, heldAt: T0 + 20 * MIN })
    expect([minutes(phone, report, T0), blockView(phone, T0 + 20 * MIN)?.elapsedMs]).toEqual([20, 20 * MIN])
  })
})

describe('taking a desk another device was last known to run', () => {
  it('counts what the phone did in the pocket meanwhile, block by block', () => {
    const { s, report, dishes } = account()
    // The Mac held it from the start and heard nothing after: the phone was locked.
    const held = take(s, 'mac', T0 + 1000, act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })).state
    const now = T0 + 70 * MIN
    const mac = act(held, 'mac', now, { type: 'desk/select', entryId: dishes })
    sound(mac, now)
    // 25 on, 5 off, 25 on, 5 off, 10 on.
    expect(minutes(mac, report, now)).toBe(60)
    expect(mac.desk).toMatchObject({ status: 'running', heldAt: null, block: { entryId: dishes }, device: { id: 'mac' } })
  })

  it('and of a computer only what is known: it went away, or it would have said its block ended', () => {
    const { s, report, dishes } = account()
    const held = take(s, 'mac', T0 + 3 * MIN, clock(act(s, 'pc', T0, { type: 'desk/select', entryId: report }), 'pc', T0, T0 + 3 * MIN)).state
    const soon = act(held, 'mac', T0 + 20 * MIN, { type: 'desk/select', entryId: dishes })
    expect(minutes(soon, report, T0 + 20 * MIN)).toBe(20)
    const now = T0 + 14 * 60 * MIN
    const later = act(held, 'mac', now, { type: 'desk/select', entryId: dishes })
    sound(later, now)
    expect(minutes(later, report, now)).toBe(0)
  })

  it('counts a run from where it began, even when it was first heard of hours later', () => {
    const { s, report } = account()
    // A block without an end, on a phone since noon; the Mac opened three hours on.
    const phone = endless(act(s, 'phone-1', T0, { type: 'desk/deploy', mode: 'blitz' }))
    expect(phone.desk.block?.entryId).toBe(report)
    const heard = T0 + 180 * MIN
    const held = take(s, 'mac', heard, phone).state
    expect(held.desk.heldAt).toBe(heard)
    expect(unheld(held).desk).toMatchObject({ status: 'running', runStartedAt: T0, bankMs: 0 })
    expect(minutes(unheld(held), report, heard)).toBe(180)
  })

  it('leaves the next block waiting when a computer went at the end of one', () => {
    const { s, report } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const ctx = { now: T0 + 60 * MIN, newId: () => `n${++n}`, random: () => 0.5, device: 'mac' }
    const mid = leave(mac, T0 + 5 * MIN, ctx)
    expect(mid.desk).toMatchObject({ status: 'paused', block: { kind: 'focus' } })
    expect(minutes(mid, report, ctx.now)).toBe(5)
    const end = leave(mac, T0 + 25 * MIN, ctx)
    expect(end.desk.block?.kind).toBe('rest')
    expect(end.desk.status).not.toBe('running')
    expect(minutes(end, report, ctx.now)).toBe(25)
    sound(end, ctx.now)
  })
})

describe('a desk nobody told anything', () => {
  const time = (x: MayorlyState, now: number) => Math.round(x.segments.filter((g) => g.kind === 'focus').reduce((ms, g) => ms + (g.end ?? now) - g.start, 0) / MIN)
  /** Both ways of it: what the one has once it heard of the other, and the other of the one. */
  const both = (one: [MayorlyState, string], other: [MayorlyState, string], now: number) =>
    [take(one[0], one[1], now, other[0]).state, take(other[0], other[1], now, one[0]).state]

  it('runs on where it ran, whatever was typed on a device that had not heard from it for hours', () => {
    const { s, report } = account()
    const pc = act(s, 'pc', T0, { type: 'desk/select', entryId: report })
    const now = T0 + 240 * MIN
    const alone = clock(pc, 'pc', T0, now)
    for (const other of ['phone-1', 'mac']) {
      // It last heard from the PC in the first block, which ended long ago by then: it took the PC for gone.
      const line = act(take(s, other, T0 + 10 * MIN, clock(pc, 'pc', T0, T0 + 10 * MIN)).state, other, T0 + 180 * MIN, { type: 'entry/capture', text: 'legal: Letter' })
      expect(line.words?.at(-1)).toMatchObject({ by: other, kind: 'used' })
      expect(line.words?.at(-1)?.gone).toBeLessThanOrEqual(T0 + 25 * MIN)
      for (const x of both([alone, 'pc'], [line, other], now)) {
        sound(x, now)
        expect(time(x, now), other).toBe(time(alone, now))
        expect(x.entries.find((e) => e.id === report)!.tomatoes).toBe(alone.entries.find((e) => e.id === report)!.tomatoes)
        expect(x.desk.device!.id).toBe('pc')
        expect(x.entries.some((e) => e.title === 'Letter')).toBe(true)
        // The guess was wrong, and every copy says so: nobody was at the PC then, and the desk was still there.
        expect(x.words!.slice(0, 2)).toEqual([{ at: T0, by: 'pc' }, { at: T0 + 180 * MIN, by: 'pc', kind: 'still' }])
        expect(x.words!.filter((w) => inPerson(w, other) || (w.at > T0 && inPerson(w, 'pc')))).toEqual([])
      }
      const [here, there] = both([alone, 'pc'], [line, other], now)
      expect([here.desk.status, there.desk.status, there.desk.heldAt]).toEqual(['running', 'paused', now])
      // To an app from before there were words, which goes by the later claim, it is the PC's as well.
      expect(here.desk.device!.at).toBeGreaterThan(line.desk.device!.at)
      // And it is settled: neither has anything new to say to the other.
      expect(both([here, 'pc'], [there, other], now + MIN).map((x) => x.words)).toEqual([here.words, here.words])
    }
  })

  it('nor by a computer that was used without a connection and closed again', () => {
    const { s, report } = account()
    const pc = act(s, 'pc', T0, { type: 'desk/select', entryId: report })
    // Heard of a minute before, so it is on the desk there too: a line, and ten minutes later the lid.
    const mac = act(take(s, 'mac', T0 + 9 * MIN, clock(pc, 'pc', T0, T0 + 9 * MIN)).state, 'mac', T0 + 10 * MIN, { type: 'leisure/add', title: 'Tetris' })
    expect(mac.desk.device!.id).toBe('mac')
    const shut = run(clock(mac, 'mac', T0 + 10 * MIN, T0 + 20 * MIN), { type: 'desk/pause' }, T0 + 20 * MIN, 'mac').state
    expect(shut.words?.at(-1)).toMatchObject({ by: 'mac', kind: 'away' })
    const now = T0 + 120 * MIN
    const alone = clock(pc, 'pc', T0, now)
    for (const x of both([alone, 'pc'], [shut, 'mac'], now)) {
      sound(x, now)
      expect(time(x, now)).toBe(time(alone, now))
      expect(x.desk.device!.id).toBe('pc')
      expect(x.words!.slice(-2).map((w) => [Math.round((w.at - T0) / MIN), w.by, w.kind])).toContainEqual([20, 'pc', 'still'])
    }
  })

  it('goes to the device somebody used when the computer had gone, as that one took it to be', () => {
    const { s, report } = account()
    const pc = act(s, 'pc', T0, { type: 'desk/select', entryId: report })
    const off = run(clock(pc, 'pc', T0, T0 + 20 * MIN), { type: 'desk/pause' }, T0 + 20 * MIN, 'pc').state
    const line = act(take(s, 'phone-1', T0 + 10 * MIN, clock(pc, 'pc', T0, T0 + 10 * MIN)).state, 'phone-1', T0 + 180 * MIN, { type: 'entry/capture', text: 'legal: Letter' })
    const now = T0 + 190 * MIN
    for (const x of both([off, 'pc'], [line, 'phone-1'], now)) {
      sound(x, now)
      expect(x.desk.device!.id).toBe('phone-1')
      expect(minutes(x, report, now)).toBe(20)
      expect(x.words!.at(-1)).toMatchObject({ at: T0 + 180 * MIN, by: 'phone-1', kind: 'used' })
    }
  })

  it('is counted once where it ran on two devices, and nothing one of them did not see of it is left out', () => {
    const { s, report } = account()
    const pc = act(s, 'pc', T0, { type: 'desk/select', entryId: report })
    // A line on the Mac, which had just heard from the PC, so the desk is its. Then the PC runs on without a word of it, and the Mac too.
    const mac = act(take(s, 'mac', T0 + 9 * MIN, clock(pc, 'pc', T0, T0 + 9 * MIN)).state, 'mac', T0 + 10 * MIN, { type: 'leisure/add', title: 'Tetris' })
    const now = T0 + 100 * MIN
    const [here, there] = [clock(pc, 'pc', T0, now), clock(mac, 'mac', T0 + 10 * MIN, T0 + 40 * MIN)]
    // What the Mac last sent is an hour old: its open block is no proof of that hour, which the PC's clock has.
    const on = take(here, 'pc', now, there).state
    sound(on, now)
    expect(on.desk.device!.id).toBe('mac')
    expect(time(on, now)).toBe(time(here, now))
    // And the Mac, which ran on as well, has every minute of it, once.
    const at = take(clock(there, 'mac', T0 + 40 * MIN, now), 'mac', now, here).state
    sound(at, now)
    expect([at.desk.status, time(at, now)]).toEqual(['running', time(here, now)])
    expect(at.entries.find((e) => e.id === report)!.tomatoes).toBe(here.entries.find((e) => e.id === report)!.tomatoes)
  })

  it('and counts what the computer cut off ran on after the one that had taken it went away, whichever of them is back first', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // The Mac has no connection from here on. A line on the PC takes the desk there, and the PC crashes ten minutes later, unheard.
    const line = act(take(s, 'pc', T0 + 1000, mac).state, 'pc', T0 + MIN, { type: 'entry/capture', text: 'legal: Letter' })
    const crashed = run(clock(line, 'pc', T0 + MIN, T0 + 11 * MIN), { type: 'desk/pause' }, T0 + 11 * MIN, 'pc').state
    const shut = run(clock(mac, 'mac', T0, T0 + 100 * MIN), { type: 'desk/pause' }, T0 + 100 * MIN, 'mac').state
    expect(minutes(shut, report, T0 + 100 * MIN)).toBe(85)
    // Then an agent puts Dishes on, for the PC.
    const now = T0 + 130 * MIN
    const ctx = { now: T0 + 120 * MIN, newId: () => `n${++n}`, random: () => 0.5, device: 'pc' }
    const server = act(leave(line, T0 + 2 * MIN, ctx), 'pc', T0 + 120 * MIN, { type: 'desk/select', entryId: dishes }, true)
    for (const back of [[[shut, 'mac'], [crashed, 'pc']], [[crashed, 'pc'], [shut, 'mac']]] as [MayorlyState, string][][]) {
      const doc = back.reduce((x, [its, device]) => unheld(take(its, device, now, x).state), server)
      sound(doc, now)
      expect([back[0][1], minutes(doc, report, now), minutes(doc, dishes, now)]).toEqual([back[0][1], 85, 10])
      // And once more for both: nothing is left to say.
      expect(minutes(unheld(take(shut, 'mac', now, doc).state), report, now)).toBe(85)
    }
    // Without the Mac, what the PC did not run counts for nothing.
    expect(minutes(unheld(take(crashed, 'pc', now, server).state), report, now)).toBe(11)
  })

  it('is not taken from a computer whose app is from before there were words', () => {
    const { s, report, dishes } = account()
    // The PC's old app says who claimed the desk last, and nothing of what it heard before that.
    const first = act(s, 'mac', T0, { type: 'desk/select', entryId: dishes })
    const heard = take(s, 'pc', T0 + 5 * MIN, first).state
    const old = (x: MayorlyState) => { const { words: _, ...rest } = copy(x); return rest as MayorlyState }
    const pc = clock(act(heard, 'pc', T0 + 10 * MIN, { type: 'desk/select', entryId: report }), 'pc', T0 + 10 * MIN, T0 + 130 * MIN)
    const now = T0 + 131 * MIN
    // The Mac heard of nothing meanwhile, but was looked at in between.
    const mac = act(clock(first, 'mac', T0, T0 + 6 * MIN), 'mac', T0 + 6 * MIN, { type: 'leisure/add', title: 'Tetris' })
    const after = take(clock(mac, 'mac', T0 + 6 * MIN, now), 'mac', now, old(pc)).state
    sound(after, now)
    expect(minutes(after, report, now)).toBe(minutes(pc, report, now))
    expect(after.entries.find((e) => e.id === report)!.tomatoes).toBe(pc.entries.find((e) => e.id === report)!.tomatoes)
    expect(wordsOf(old(pc)).at(-1)).toMatchObject({ by: 'pc', bare: true })
  })

  it('and a sitting that goes on is not over because another copy of the clock had come to its end', () => {
    const { s, report, dishes } = account()
    const pc = act(s, 'pc', T0, { type: 'desk/select', entryId: report })
    const ended = { ...copy(pc), sittings: pc.sittings.map((x) => ({ ...x, endedAt: T0 + 5 * MIN })) }
    for (const x of [mergeStates(pc, ended, T0, 'pc'), replaceState(pc, ended, 'pc')]) expect(x.sittings.find((y) => y.id === x.desk.sittingId)!.endedAt).toBeNull()
    // The one parked behind it too.
    const parked = act(pc, 'pc', T0 + MIN, { type: 'desk/deploy', mode: 'pomodoro', entryId: dishes })
    expect(parked.desk.holster?.sittingId).toBe(pc.desk.sittingId)
    const both = { ...copy(parked), sittings: parked.sittings.map((x) => ({ ...x, endedAt: x.endedAt ?? T0 + 2 * MIN })) }
    const x = mergeStates(parked, both, T0, 'pc')
    expect(x.sittings.filter((y) => y.id === x.desk.sittingId || y.id === x.desk.holster!.sittingId).map((y) => y.endedAt)).toEqual([null, null])
  })
})

describe('two copies that saw one run differently', () => {
  /** The phone on Report, and a copy of its desk whose clock was ahead: the block over at minute eight, a rest begun. */
  function ahead() {
    const { s, report } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    const [seg] = phone.segments
    const at = T0 + 8 * MIN
    const doc = copy(phone)
    doc.segments = [{ ...seg, end: at }, { ...seg, id: `${seg.id}:${at}`, kind: 'rest', entryId: null, start: at, end: null }]
    doc.desk = { ...doc.desk, block: { ...doc.desk.block!, kind: 'rest', entryId: null, label: 'Rest', durationMs: 5 * MIN }, runStartedAt: at }
    return { s, report, phone, doc, at }
  }

  it('leave no mark of a block nobody knows a second of', () => {
    const { report, phone, doc } = ahead()
    const now = T0 + 8 * MIN + 2000
    const x = take(phone, 'phone-1', now, doc).state
    sound(x, now)
    expect(x.segments.map((g) => [g.kind, g.start - T0, g.end])).toEqual([['focus', 0, null]])
    expect(x.desk.block).toMatchObject({ kind: 'focus', entryId: report })
  })

  it('and a computer that held such a block as its view of the desk lets it go with the next news', () => {
    const { s, phone, doc } = ahead()
    // Heard of a minute into that rest.
    const mac = take(s, 'mac', T0 + 9 * MIN, doc).state
    expect([mac.desk.heldAt, mac.desk.block!.kind, mac.segments.at(-1)!.end]).toEqual([T0 + 9 * MIN, 'rest', T0 + 9 * MIN])
    const now = T0 + 10 * MIN
    for (const type of ['sync/merge', 'sync/replace'] as const) {
      const x = run(mac, { type, state: copy(phone), ...(type === 'sync/merge' ? { syncedAt: T0 } : {}), computer: true } as Action, now, 'mac').state
      sound(x, now)
      expect(x.segments.map((g) => [g.kind, g.start - T0, g.end! - T0]), type).toEqual([['focus', 0, 10 * MIN]])
    }
  })

  it('and no empty interval is kept in the middle of another, nor beside one that starts with it', () => {
    const { phone } = ahead()
    const g = (id: string, start: number, end: number | null) => ({ ...phone.segments[0], id, start, end })
    const log = [g('a', 0, 10), g('b', 3, 3), g('c', 10, 10), g('d', 10, 20), g('e', 20, 20), g('f', 25, 25), g('h', 30, null), g('i', 40, 40)]
    expect(withoutTwins(log).map((x) => x.id)).toEqual(['a', 'd', 'e', 'f', 'h'])
    // An older app's log may have a long one under the others.
    expect(withoutTwins([g('long', 0, 100), g('short', 10, 20), g('x', 50, 50), g('y', 100, 100)]).map((x) => x.id)).toEqual(['long', 'short', 'y'])
    const same = [g('a', 0, 10)]
    expect(withoutTwins(same)).toBe(same)
  })

  it('give the coins of couch time back that turned out to be another task\'s', () => {
    const { s, report, hades } = account(5)
    // Claude starts the couch on the Mac. The PC, cut off, is told of Report 45 minutes on, and heard of at 72.
    const mac = clock(ask(s, 'mac', T0, { type: 'desk/select', leisureId: hades }), 'mac', T0, T0 + 72 * MIN)
    expect(mac.tokens.filter((t) => t.leisureId === hades).length).toBe(2)
    const pc = clock(act(s, 'pc', T0 + 45 * MIN, { type: 'desk/select', entryId: report }), 'pc', T0 + 45 * MIN, T0 + 72 * MIN)
    const now = T0 + 72 * MIN
    // And of the couch's last block, still open in what the Mac sent, its coin is the last word.
    const sent = clock(ask(s, 'mac', T0, { type: 'desk/select', leisureId: hades }), 'mac', T0, T0 + 55 * MIN)
    for (const [who, x] of [['mac', take(mac, 'mac', now, pc).state], ['pc', take(pc, 'pc', now, mac).state], ['pc, of an older copy', take(pc, 'pc', now, sent).state]] as const) {
      sound(x, now)
      expect([minutes(x, hades, now), x.tokens.filter((t) => t.leisureId === hades).length, minutes(x, report, now)], who).toEqual([40, 1, 25])
    }
  })
})

describe('a phone nobody opened', () => {
  it('runs on for three weeks of blocks, and then the next one waits for somebody', () => {
    const { s, report } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    const DAY = 1440 * MIN
    const [weeks, month] = [19, 30].map((days) => run(phone, { type: 'desk/tick' }, T0 + days * DAY, 'phone-1').state)
    sound(weeks, T0 + 19 * DAY)
    expect(weeks.desk.status).toBe('running')
    expect(T0 + 19 * DAY - weeks.desk.runStartedAt!).toBeLessThan(25 * MIN)
    // Left behind: two thousand blocks are counted, not a minute after them, and it is not running.
    sound(month, T0 + 30 * DAY)
    expect([month.desk.status, month.desk.runStartedAt, month.segments.length]).toEqual(['ready', null, 2000])
    expect(month.segments.at(-1)!.end).toBeLessThan(T0 + 23 * DAY)
    expect(run(month, { type: 'desk/tick' }, T0 + 31 * DAY, 'phone-1').state).toBe(month)
  })
})

describe('the couch, when nobody looked as the last coin went', () => {
  it('ends at that moment, not at the end of the block', () => {
    const { s, hades } = account(1)
    // A tomato in, one coin: spent 25 minutes later, whether the clock was looked at then or an hour after.
    let phone = act(s, 'phone-1', T0, { type: 'desk/select', leisureId: hades })
    phone = act(phone, 'phone-1', T0 + 10 * MIN, { type: 'desk/pause' })
    phone = act(phone, 'phone-1', T0 + 20 * MIN, { type: 'desk/standDown' })
    phone = act(phone, 'phone-1', T0 + 30 * MIN, { type: 'desk/select', leisureId: hades })
    const now = T0 + 120 * MIN
    const [each, once] = [clock(phone, 'phone-1', T0 + 30 * MIN, now, 1000), run(phone, { type: 'desk/tick' }, now, 'phone-1').state]
    for (const x of [each, once]) {
      sound(x, now)
      expect([x.desk.status, balance(x), minutes(x, hades, now)]).toEqual(['idle', 0, 25])
    }
  })
})

describe('a desk left running on a computer that went away', () => {
  const on = (s: MayorlyState) => ({ ...s, desk: { ...s.desk } })
  it('stopped when it was last heard from, or with nothing to say when, where its run began', () => {
    const { s, report } = account()
    const mac = on(act(s, 'mac', T0, { type: 'desk/select', entryId: report }))
    // There: held open now, or a moment ago.
    expect(leftAt(mac, T0 + 10 * MIN, T0 + 10 * MIN)).toBeNull()
    expect(leftAt(mac, T0 + 10 * MIN, T0 + 9 * MIN)).toBeNull()
    // Gone since minute five; and at the end of its block at the latest.
    expect(leftAt(mac, T0 + 14 * 60 * MIN, T0 + 5 * MIN)).toBe(T0 + 5 * MIN)
    expect(leftAt(mac, T0 + 14 * 60 * MIN, T0 + 40 * MIN)).toBe(T0 + 25 * MIN)
    // Never heard of: a block that goes on may well be, one that ended long ago was not told of.
    expect(leftAt(mac, T0 + 20 * MIN, null)).toBeNull()
    expect(leftAt(mac, T0 + 25 * MIN + SLEEP_GAP_MS, null)).toBeNull()
    expect(leftAt(mac, T0 + 14 * 60 * MIN, null)).toBe(T0)
    // Somebody was there ten minutes in: a line was captured.
    const there = on(act(mac, 'mac', T0 + 10 * MIN, { type: 'entry/capture', text: 'Buy milk' }))
    expect(leftAt(there, T0 + 14 * 60 * MIN, null)).toBe(T0 + 10 * MIN)
  })

  it('and what an agent started there meanwhile runs to the end of its block', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const at = T0 + 60 * MIN
    const asked = act(run(mac, { type: 'desk/pause', at: T0 + 5 * MIN }, at, 'mac').state, 'mac', at, { type: 'desk/select', entryId: dishes }, true)
    const end = at + (blockView(asked, at)!.remainingMs ?? 0)
    expect(leftAt(asked, at + 10 * MIN, T0 + 5 * MIN)).toBeNull()
    expect(leftAt(asked, at + 600 * MIN, T0 + 5 * MIN)).toBe(end)
    expect(leftAt(asked, at + 600 * MIN, null)).toBe(end)
    // Its computer took it up, then went: its own run again.
    expect(leftAt(asked, at + 600 * MIN, at + 7 * MIN)).toBe(at + 7 * MIN)
    // A block of an older app may have no end: one focus block.
    const blitz = endless(act(mac, 'mac', at, { type: 'desk/deploy', mode: 'blitz' }, true))
    expect(blockView(blitz, at)?.remainingMs).toBeNull()
    expect(leftAt(blitz, at + 600 * MIN, T0 + 5 * MIN)).toBe(at + 25 * MIN)
    expect(leftAt(blitz, at + 600 * MIN, null)).toBe(at + 25 * MIN)
  })

  it('and one with no end is followed as far as its computer told of it, a tomato at a time', () => {
    const { s, report } = account()
    // One tomato's worth of Report is behind it already, half of the next one too.
    const before = act(clock(act(s, 'mac', T0 - 60 * MIN, { type: 'desk/select', entryId: report }), 'mac', T0 - 60 * MIN, T0 - 60 * MIN + 12 * MIN), 'mac', T0 - 48 * MIN, { type: 'desk/standDown' })
    const blitz = (min: number) => clock(endless(act(before, 'mac', T0, { type: 'desk/deploy', mode: 'blitz' })), 'mac', T0, T0 + min * MIN)
    const last = (min: number) => { const c = blitz(min); return (now: number) => leftAt(c, T0 + now * MIN, null) }
    // Up and running: what this copy has is its last tomato, sent as it ripened at 13, 38 and 63 minutes.
    for (const [sent, now] of [[0, 10], [0, 26], [13, 37], [38, 62], [63, 87], [63, 89]]) expect(last(sent)(now), `${sent} ${now}`).toBeNull()
    // Gone: nothing after the last it told of.
    expect(last(0)(300)).toBe(T0)
    expect(last(13)(300)).toBe(T0 + 13 * MIN)
    expect(last(63)(300)).toBe(T0 + 63 * MIN)
  })

  it('so the couch an agent started on a sleeping Mac costs that block, not the night', () => {
    const { s, hades } = account(12)
    const asleep = { ...s, desk: { ...s.desk, device: { id: 'mac', name: 'mac', at: T0 } } }
    const doc = ask(asleep, 'mac', T0 + 60 * MIN, { type: 'desk/select', leisureId: hades })
    const now = T0 + 9 * 60 * MIN
    const mac = run(take(asleep, 'mac', now, doc).state, { type: 'desk/tick' }, now, 'mac').state
    sound(mac, now)
    expect(mac.desk.status).toBe('paused')
    expect(balance(mac)).toBe(11)
    // A phone was only locked: its blocks and their coins are meant.
    const phone = take({ ...s, desk: { ...s.desk, device: { id: 'phone-1', name: 'phone', at: T0 } } }, 'phone-1', now, ask({ ...s, desk: { ...s.desk, device: { id: 'phone-1', name: 'phone', at: T0 } } }, 'phone-1', T0 + 60 * MIN, { type: 'desk/select', leisureId: hades })).state
    expect(balance(run(phone, { type: 'desk/tick' }, now, 'phone-1').state)).toBe(0)
  })
})

describe('a claim', () => {
  it('is always later than the one it follows, and an agent\'s says so until somebody is there', () => {
    const { s, report } = account()
    // Its clock runs a minute ahead of the server's.
    const mac = act(s, 'mac', T0 + MIN, { type: 'desk/select', entryId: report })
    const doc = ask(mac, 'mac', T0 + 2000, { type: 'desk/pause' })
    expect(doc.desk.device).toEqual({ id: 'mac', name: 'mac', at: T0 + MIN + 1, asked: true })
    expect(take(mac, 'mac', T0 + MIN + 3000, doc).state.desk.status).toBe('paused')
    expect(act(doc, 'mac', T0 + 2 * MIN, { type: 'desk/resume' }).desk.device).toEqual({ id: 'mac', name: 'mac', at: T0 + 2 * MIN })
  })
})

describe('a harvest', () => {
  it('is paid once when an entry is cleared here and by an agent before either hears', () => {
    const { s, report } = account()
    const mac = clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, T0 + 56 * MIN)
    expect(Math.floor(entryTomatoes(mac, report, T0 + 56 * MIN))).toBe(2)
    // The agent's copy is from before the second tomato was ripe.
    const early = clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, T0 + 40 * MIN)
    const doc = ask(early, 'mac', T0 + 40 * MIN, { type: 'entry/complete', id: report })
    const here = act(mac, 'mac', T0 + 56 * MIN, { type: 'entry/complete', id: report })
    expect([balance(doc), balance(here)]).toEqual([1, 2])
    // From the agent's clear on the desk was on the next thing, whatever this Mac's clock was timing: its coins are for the time that counts.
    for (const both of [take(here, 'mac', T0 + 57 * MIN, doc).state, take(doc, 'mac', T0 + 57 * MIN, here).state]) {
      expect(both.tokens.filter((t) => t.reason === 'harvest').map((t) => [t.tomatoes, t.amount])).toEqual([[1, 1]])
      expect(balance(both)).toBe(1)
      expect(minutes(both, report, T0 + 57 * MIN)).toBe(35)
    }
  })

  it('is another one after the entry came back and grew more', () => {
    const { s, report } = account()
    let mac = clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, T0 + 26 * MIN)
    mac = act(mac, 'mac', T0 + 26 * MIN, { type: 'entry/complete', id: report })
    mac = act(mac, 'mac', T0 + 27 * MIN, { type: 'entry/reopen', id: report })
    mac = clock(act(mac, 'mac', T0 + 27 * MIN, { type: 'desk/select', entryId: report }), 'mac', T0 + 27 * MIN, T0 + 60 * MIN)
    mac = act(mac, 'mac', T0 + 60 * MIN, { type: 'entry/complete', id: report })
    expect(mac.tokens.filter((t) => t.reason === 'harvest').map((t) => t.tomatoes)).toEqual([1, 1])
  })
})

describe('the last word on the desk', () => {
  it('is not taken by a line captured on a device that has not heard who has the desk', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const pc = take(s, 'pc', T0 + 1000, mac).state
    const phone = act(take(s, 'phone-1', T0 + 1000, mac).state, 'phone-1', T0 + 10 * MIN, { type: 'desk/select', entryId: dishes })
    // The PC, cut off, shows Report on the Mac all along.
    const wrote = act(pc, 'pc', T0 + 20 * MIN, { type: 'entry/capture', text: 'legal: Call Ann' })
    expect(wrote.desk.device?.id).toBe('pc')
    const now = T0 + 40 * MIN
    for (const both of [take(wrote, 'pc', now, phone).state, take(phone, 'phone-1', now, wrote).state]) {
      expect(both.desk.device?.id).toBe('phone-1')
      expect(both.desk.block?.entryId).toBe(dishes)
      expect(both.entries.some((e) => e.title === 'Call Ann')).toBe(true)
      expect(wordsOf(both).some((w) => w.by === 'pc')).toBe(false)
      expect(minutes(both, report, now)).toBe(10)
    }
  })

  it('and one that did not stand is not taken for one let go of later', () => {
    const { s, report, dishes, hades } = account(3)
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const phone = act(mac, 'phone-1', T0 + 5 * MIN, { type: 'desk/select', entryId: dishes })
    // Nobody has heard of the phone. A line is written at the PC, an agent acts for it, and it is used again.
    const wrote = act(take(s, 'pc', T0 + 1000, mac).state, 'pc', T0 + 10 * MIN, { type: 'entry/capture', text: 'legal: Call Ann' })
    let pc = ask(wrote, 'pc', T0 + 20 * MIN, { type: 'desk/select', leisureId: hades })
    pc = act(pc, 'pc', T0 + 22 * MIN, { type: 'entry/capture', text: 'legal: Call Bob' })
    const now = T0 + 30 * MIN
    const back = take(clock(phone, 'phone-1', T0 + 5 * MIN, now), 'phone-1', now, pc).state
    expect(minutes(back, dishes, now)).toBe(15)
    // The Mac has the PC's words as they were written, that line's among them, and now hears what became of them.
    const there = take(take(mac, 'mac', T0 + 23 * MIN, pc).state, 'mac', now, back).state
    for (const both of [there, take(back, 'phone-1', now, there).state]) expect([minutes(both, report, now), minutes(both, dishes, now)]).toEqual([5, 15])
  })

  it('is not a sleeping Mac\'s own, when somebody was at the PC since', () => {
    const { s, report } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // A line written at the PC has the desk there. The Mac has not heard when its lid closes.
    const pc = act(take(s, 'pc', T0 + 1000, mac).state, 'pc', T0 + 10 * MIN, { type: 'entry/capture', text: 'legal: Call Ann' })
    const slept = run(clock(mac, 'mac', T0, T0 + 12 * MIN), { type: 'desk/pause', at: T0 + 12 * MIN }, T0 + 12 * MIN, 'mac').state
    expect(slept.words?.at(-1)).toMatchObject({ by: 'mac', kind: 'away' })
    const now = T0 + 20 * MIN
    for (const both of [take(slept, 'mac', now, pc).state, take(clock(pc, 'pc', T0 + 10 * MIN, now), 'pc', now, slept).state]) {
      expect(both.desk.device?.id).toBe('pc')
      expect(both.words?.map((w) => w.by)).toEqual(['mac', 'pc'])
      expect(minutes(unheld(both), report, now)).toBe(20)
    }
  })

  it('counts every minute of a device used again and again, however few of the times are kept', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const at = (m: number) => T0 + m * MIN
    // An agent puts Dishes on at the PC, and somebody writes three lines there. The Mac heard after the first.
    let pc = ask(act(mac, 'pc', at(5), { type: 'desk/resume' }), 'pc', at(8), { type: 'desk/select', entryId: dishes })
    pc = act(pc, 'pc', at(10), { type: 'entry/capture', text: 'legal: One' })
    const heard = take(mac, 'mac', at(11), pc).state
    for (const [m, text] of [[13, 'Two'], [16, 'Three']] as const) pc = act(pc, 'pc', at(m), { type: 'entry/capture', text: `legal: ${text}` })
    // Kept: the agent's, the first after it and the last.
    expect(pc.words?.slice(-3)).toEqual([{ at: at(8), by: 'pc', asked: true }, { at: at(10), by: 'pc', kind: 'used' }, { at: at(16), by: 'pc', kind: 'used' }])
    for (const both of [take(heard, 'mac', at(20), pc).state, take(clock(pc, 'pc', at(16), at(20)), 'pc', at(20), heard).state]) {
      expect([minutes(unheld(both), report, at(20)), minutes(unheld(both), dishes, at(20))]).toEqual([8, 12])
    }
  })

  it('has it from the first time it was used after a rule moved it there, to every copy the same', () => {
    const { s, report, dishes } = account()
    const at = (m: number) => T0 + m * MIN
    const pc = act(s, 'pc', T0, { type: 'desk/select', entryId: report })
    // A line written on a phone that is cut off has the desk there. At the PC, which has not heard, a rule goes to
    // Dishes by itself; then a line is written there too, and later somebody switches back.
    const phone = act(take(s, 'phone-1', at(1), pc).state, 'phone-1', at(5), { type: 'entry/capture', text: 'legal: Call Ann' })
    const ruled = run(clock(pc, 'pc', T0, at(10)), { type: 'desk/select', entryId: dishes }, at(10), 'pc').state
    const wrote = act(ruled, 'pc', at(14), { type: 'entry/capture', text: 'legal: Call Bob' })
    const mac = take(s, 'mac', at(15), wrote).state
    const back = act(wrote, 'pc', at(20), { type: 'desk/select', entryId: report })
    expect(back.words?.map((w) => [w.by, w.kind, (w.at - T0) / MIN])).toEqual([['pc', undefined, 0], ['pc', 'self', 10], ['pc', 'used', 14], ['pc', undefined, 20]])
    const now = at(24)
    const home = clock(phone, 'phone-1', at(5), now)
    // The Mac heard of the line, whether the PC still tells of it or not.
    for (const both of [take(home, 'phone-1', now, back).state, take(take(mac, 'mac', at(21), back).state, 'mac', now, home).state]) {
      expect([minutes(unheld(both), report, now), minutes(unheld(both), dishes, now)]).toEqual([18, 6])
    }
    // Asleep instead of moved by a rule: the phone's clock counts until the line written once it was up again.
    const slept = act(run(clock(pc, 'pc', T0, at(10)), { type: 'desk/pause', at: at(10) }, at(10), 'pc').state, 'pc', at(14), { type: 'entry/capture', text: 'legal: Call Bob' })
    const on = act(slept, 'pc', at(20), { type: 'desk/resume' })
    expect(on.words?.map((w) => w.kind)).toEqual([undefined, 'away', 'used', undefined])
    expect(minutes(unheld(take(home, 'phone-1', now, on).state), report, now)).toBe(18)
  })

  it('is given by any of its buttons, even one that changes nothing', () => {
    const { s, report } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const pc = take(s, 'pc', T0 + 1000, mac).state
    // Resume of a desk shown running on the Mac, and Skip rest outside a rest.
    for (const type of ['desk/resume', 'desk/skipRest'] as const) {
      const taken = act(pc, 'pc', T0 + 5 * MIN, { type })
      expect(taken.words?.at(-1)).toEqual({ at: T0 + 5 * MIN, by: 'pc' })
      expect(taken.desk).toMatchObject({ status: 'running', block: { entryId: report } })
      // The Mac, which paused itself for a moment meanwhile, does not have the last word for it.
      const slept = run(mac, { type: 'desk/pause', at: T0 + 6 * MIN }, T0 + 6 * MIN, 'mac').state
      expect(take(slept, 'mac', T0 + 7 * MIN, taken).state.desk).toMatchObject({ status: 'paused', heldAt: T0 + 7 * MIN, device: { id: 'pc' } })
    }
    // By nobody, it is nothing.
    expect(run(mac, { type: 'desk/skipRest' }, T0 + MIN, 'mac').state).toBe(mac)
  })

  it('leaves the desk that runs one open interval, whatever an older app had in the middle of it', () => {
    const { s, report, dishes } = account()
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const old = { ...copy(s), segments: [{ ...mac.segments[0], id: 'old', sittingId: 'old', entryId: dishes, start: T0 + 5 * MIN, end: T0 + 8 * MIN }] }
    for (const both of [mergeStates(copy(mac), old, T0, 'mac'), mergeStates(old, copy(mac), T0, 'pc')]) {
      sound(both, T0 + 10 * MIN)
      expect([minutes(both, report, T0 + 10 * MIN), minutes(both, dishes, T0 + 10 * MIN)]).toEqual([7, 3])
    }
  })

  it('is read off the claims of an app from before there were words', () => {
    const { s, report, dishes } = account()
    const old = (x: MayorlyState) => ({ ...copy(x), words: undefined })
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    const pc = old(clock(act(mac, 'pc', T0 + 10 * MIN, { type: 'desk/select', entryId: dishes }), 'pc', T0 + 10 * MIN, T0 + 20 * MIN))
    expect(wordsOf(pc)).toEqual([{ at: T0 + 10 * MIN, by: 'pc', bare: true }])
    const now = T0 + 20 * MIN
    const after = take(clock(mac, 'mac', T0, now), 'mac', now, pc).state
    sound(after, now)
    expect(after.desk).toMatchObject({ device: { id: 'pc' }, block: { entryId: dishes } })
    expect([minutes(after, report, now), minutes(after, dishes, now)]).toEqual([10, 10])
  })
})

describe('a block the clock itself begins', () => {
  it('is the same one on every copy that works it out', () => {
    const { s, report } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    const now = T0 + 100 * MIN
    const [here, there] = [clock(phone, 'phone-1', T0, now, 100 * MIN), clock(copy(phone), 'phone-1', T0, now)]
    expect(there.segments.length).toBeGreaterThan(5)
    expect(there.segments.map((x) => x.id)).toEqual(here.segments.map((x) => x.id))
    expect(new Set(here.segments.map((x) => x.id)).size).toBe(here.segments.length)
    expect(take(here, 'phone-1', now, there).state.segments).toEqual(here.segments)
  })

  it('and is one block when an older app gave it another name', () => {
    const { s, report } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    const now = T0 + 70 * MIN
    const here = clock(phone, 'phone-1', T0, now)
    const there = { ...clock(phone, 'phone-1', T0, now) }
    there.segments = there.segments.map((x) => ({ ...x, id: `old-${x.start}` }))
    const both = take(here, 'phone-1', now, there).state
    sound(both, now)
    expect(both.segments.map((x) => [x.start, x.end, x.kind])).toEqual(here.segments.map((x) => [x.start, x.end, x.kind]))
    // Two that begin together on different tasks: the one that goes on from the task before it stands, and no empty one stays beside it.
    for (const ids of [['a', 'b'], ['b', 'a']]) {
      const [other, mine] = ids.map((id, i) => ({ ...here.segments[2], id, entryId: i ? report : 'other' }))
      const one = untangle({ ...here, segments: [here.segments[0], here.segments[1], other, mine] })
      expect(one.segments.filter((x) => x.start === mine.start).map((x) => x.entryId)).toEqual([report])
    }
  })

  it('counts for one task when two copies had it on different ones, and pays for that one', () => {
    const { s: fresh, legal, report, dishes } = account(3)
    const s = act(act(fresh, 'phone-1', T0, { type: 'entry/complete', id: report }), 'phone-1', T0, { type: 'entry/complete', id: dishes })
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', ledgerId: legal })
    // In a pocket, on ledger time. An agent files a line there, which the blocks after go on with on the server's copy.
    const filed = run(phone, { type: 'entry/capture', text: 'legal: Letter' }, T0 + 26 * MIN, 'connector').state
    const letter = filed.entries.find((e) => e.title === 'Letter')!.id
    const doc = ask(filed, 'phone-1', T0 + 65 * MIN, { type: 'desk/pause' })
    expect([minutes(doc, letter, T0), doc.tokens.filter((t) => t.reason === 'tomato').length]).toEqual([30, 1])
    const now = T0 + 100 * MIN
    const alone = clock(phone, 'phone-1', T0, now)
    expect(alone.tokens.filter((t) => t.reason === 'tomato').length).toBe(3)
    for (const both of [take(alone, 'phone-1', now, doc).state, take(doc, 'phone-1', now, alone).state]) {
      sound(both, now)
      const time = ledgerTomatoes(both, phone.desk.sittingId!, legal, now)
      expect(both.tokens.filter((t) => t.reason === 'tomato').length).toBe(Math.floor(time + 1e-9))
      expect(both.entries.find((e) => e.id === letter)!.tomatoes).toBe(Math.floor(entryTomatoes(both, letter, now) + 1e-9))
      expect(minutes(both, letter, now) + Math.round(time * 25)).toBe(55)
    }
  })

  it('goes with all the blocks after it, when what one copy had heard made them begin at other times', () => {
    const { s: fresh, legal, report, dishes } = account()
    const garden = fresh.ledgers.find((l) => l.id !== legal && l.pays !== false)!.id
    const slots = [{ id: 'a', target: { kind: 'entry' as const, entryId: report }, minutes: 25 }, { id: 'b', target: { kind: 'ledger' as const, ledgerId: garden }, minutes: 20 }]
    const s = run(fresh, { type: 'superset/save', superset: { id: 'ss', name: 'Both', slots, rounds: 0, restMin: 5, roundRestMin: 5, order: 'fixed', onClear: 'next-in-ledger' } }, T0, 'x').state
    const phone = act(s, 'phone-1', T0, { type: 'desk/deploy', mode: 'superset', supersetId: 'ss' })
    // In a pocket, going round. An agent deletes Report, which leaves the rotation the one place, or has the clock
    // go by other lengths, and hours later starts Dishes there.
    const [at, now] = [T0 + 600 * MIN, T0 + 600 * MIN + 2000]
    const alone = clock(phone, 'phone-1', T0, now, 601 * MIN)
    const starts = (x: MayorlyState) => x.segments.filter((g) => g.kind === 'focus' && g.start < at).map((g) => g.start)
    for (const edit of [{ type: 'entry/delete', id: report }, { type: 'superset/save', superset: { ...s.supersets[0], slots: slots.map((x) => ({ ...x, minutes: 50 })) } }] as Action[]) {
      const told = run({ ...phone, desk: s.desk }, edit, T0 + 40 * MIN, 'connector').state
      const doc = ask({ ...told, desk: phone.desk }, 'phone-1', at, { type: 'desk/select', entryId: dishes })
      expect(starts(doc)[0]).toBe(starts(alone)[0])
      expect(starts(doc)[3]).not.toBe(starts(alone)[3])
      const all = [take(alone, 'phone-1', now, doc).state, take(doc, 'phone-1', now, alone).state]
      for (const both of all) {
        sound(both, now)
        expect([starts(doc), starts(alone)], edit.type).toContainEqual(starts(both))
        const time = ledgerTomatoes(both, phone.desk.sittingId!, garden, now)
        expect(both.tokens.filter((t) => t.reason === 'tomato').length).toBe(Math.floor(time + 1e-9))
      }
      expect(all[0].segments).toEqual(all[1].segments)
      // Up to where they first say another thing was on, they are the same time, and nobody's gives way.
      const on = (x: MayorlyState, t: number) => { const g = x.segments.find((y) => y.start <= t && (y.end ?? Infinity) > t); return g && `${g.kind} ${g.entryId ?? g.ledgerId}` }
      let parts = T0
      while (on(alone, parts) === on(doc, parts)) parts += MIN
      const [less, fewer] = yielded(alone, doc, 'incoming', false, 'phone-1')
      expect(Math.min(...[...less, ...fewer].map(([from]) => from))).toBe(parts)
    }
  })

  it('and is what the desk goes on with, when somebody took it over in the middle of it', () => {
    const { s: fresh, legal, report, dishes } = account()
    const s = act(act(fresh, 'phone-1', T0, { type: 'entry/complete', id: report }), 'phone-1', T0, { type: 'entry/complete', id: dishes })
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', ledgerId: legal })
    // A line filed there while the phone was in a pocket, which only one of the two had heard of.
    const filed = run(phone, { type: 'entry/capture', text: 'legal: Letter' }, T0 + 10 * MIN, 'connector').state
    const now = T0 + 80 * MIN
    for (const [mine, theirs] of [[phone, filed], [filed, phone]]) {
      const pc = act(take(s, 'pc', T0 + 65 * MIN, theirs).state, 'pc', T0 + 70 * MIN, { type: 'leisure/add', title: 'Tetris' })
      const [alone, there] = [clock(mine, 'phone-1', T0, now, 80 * MIN), clock(pc, 'pc', T0 + 70 * MIN, now)]
      const on = (x: MayorlyState) => x.segments.map((g) => [g.id, g.start, g.end, g.entryId])
      expect(on(there)).not.toEqual(on(alone))
      expect(on(unheld(take(alone, 'phone-1', now, there).state))).toEqual(on(there))
      const both = take(there, 'pc', now, alone).state
      expect(on(both)).toEqual(on(there))
      // Paused there since. The Mac had last heard of it from the phone, and takes the document whole: what it says is right, coins and all.
      const [mac, doc] = [take(s, 'mac', now, alone).state, act(both, 'pc', now + MIN, { type: 'desk/pause' })]
      const after = run(mac, { type: 'sync/replace', state: copy(doc) }, now + 2 * MIN, 'mac').state
      expect(on(after)).toEqual(on(doc))
      expect(after.tokens).toEqual(doc.tokens)
    }
    // The line filed only after that, and the desk left since: from there the phone's clock counts for nothing anyway.
    const pc = act(take(s, 'pc', T0 + 65 * MIN, phone).state, 'pc', T0 + 70 * MIN, { type: 'entry/capture', text: 'legal: Letter' })
    const later = T0 + 120 * MIN
    const there = act(clock(pc, 'pc', T0 + 70 * MIN, later), 'pc', later, { type: 'desk/pause' })
    const alone = clock(phone, 'phone-1', T0, later, 120 * MIN)
    expect(there.segments.filter((g) => g.kind === 'focus').map((g) => !!g.entryId)).toEqual([false, false, false, true])
    for (const both of [take(alone, 'phone-1', later, there).state, take(there, 'pc', later, alone).state]) {
      sound(both, later)
      expect(both.segments).toEqual(there.segments)
    }
  })

  it('is as the device that ran it says, where it was only watched from', () => {
    const { s, report, dishes, hades } = account(12)
    const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    // Asked of the Mac while it had no network, for the fifteen minutes that were left of the block. The phone saw it running half an hour in.
    const doc = ask(mac, 'mac', T0 + 10 * MIN, { type: 'desk/select', leisureId: hades })
    const phone = take(s, 'phone-1', T0 + 40 * MIN, doc).state
    expect(minutes(phone, hades, T0)).toBe(30)
    // Somebody used the Mac again a minute before that, not having heard, and now it has a network.
    const at = T0 + 39 * MIN
    const alone = act(clock(mac, 'mac', T0, at), 'mac', at, { type: 'desk/select', entryId: dishes })
    const now = T0 + 41 * MIN
    const told = take(alone, 'mac', now, doc).state
    expect(minutes(told, hades, now)).toBe(15)
    const after = take(phone, 'phone-1', now, told).state
    sound(after, now)
    expect(minutes(after, hades, now)).toBe(15)
  })

  it('is what a document says that knows of all there is here, coins and all', () => {
    const { s: fresh, legal, report, dishes } = account()
    const s = act(act(fresh, 'pc', T0, { type: 'entry/complete', id: report }), 'pc', T0, { type: 'entry/complete', id: dishes })
    // Ledger time on the PC, which crashed ten minutes in. At the Mac nobody could know, and it went on there from minute 14 as if the PC had run.
    const pc = act(s, 'pc', T0, { type: 'desk/select', ledgerId: legal })
    const now = T0 + 70 * MIN
    const mac = clock(act(take(s, 'mac', T0 + 1000, pc).state, 'mac', T0 + 14 * MIN, { type: 'desk/resume' }), 'mac', T0 + 14 * MIN, now)
    const phone = take(s, 'phone-1', now, mac).state
    // The PC is opened again, stopped at its last beat, and says so.
    const up = run(clock(pc, 'pc', T0, T0 + 10 * MIN), { type: 'desk/pause', at: T0 + 10 * MIN }, now, 'pc').state
    const doc = take(up, 'pc', now, mac).state
    const paid = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'tomato').map((t) => t.id)
    expect([paid(mac).length, paid(doc).length]).toEqual([2, 1])
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const after = run(phone, { type, state: copy(doc), syncedAt: now }, now + 1000, 'phone-1').state
      expect(paid(after), type).toEqual(paid(doc))
      expect(after.segments.filter((g) => g.end !== null && g.end < now)).toEqual(doc.segments.filter((g) => g.end !== null && g.end < now))
    }
  })

  it('is there however many ended before somebody looked', () => {
    const { s, report, dishes } = account()
    const phone = act(s, 'phone-1', T0, { type: 'desk/select', entryId: report })
    // Two days in a drawer: 22 times round a hundred minutes of focus and thirty of rest, and twenty minutes more.
    const now = T0 + 48 * 60 * MIN
    const looked = act(clock(phone, 'phone-1', T0, now, now - T0), 'phone-1', now, { type: 'desk/select', entryId: dishes })
    for (const after of [looked, ask(phone, 'phone-1', now, { type: 'desk/select', entryId: dishes })]) {
      sound(after, now)
      expect(minutes(after, report, now)).toBe(2220)
      expect(after.entries.find((e) => e.id === report)!.tomatoes).toBe(88)
    }
  })
})

describe('time that turned out to count for nothing', () => {
  const now = T0 + 600 * MIN
  /** Ledger time in one sitting, `spans` in minutes, and coins numbered as given with when each was paid. */
  function paid(spans: [number, number][], coins: [number, number][], entryId: string | null = null) {
    const { s, legal } = account()
    const at = (m: number) => T0 + m * MIN
    return {
      legal,
      s: {
        ...s,
        sittings: [{ id: 'sit', startedAt: T0, endedAt: null, tomatoMs: 25 * MIN, focusMs: 0, tomatoes: coins.length, tokens: coins.length, mode: 'pomodoro', supersetId: null, ledgerTomatoes: { [legal]: coins.length } }] as unknown as MayorlyState['sittings'],
        segments: spans.map(([from, to], i) => ({ id: `g${i}`, sittingId: 'sit', kind: 'focus' as const, ledgerId: legal, entryId, start: at(from), end: at(to) })),
        tokens: coins.map(([k, m]) => ({ id: `sit:ledger:${legal}:${k}`, at: at(m), amount: 1, reason: 'tomato' as const, sittingId: 'sit', ledgerId: legal })),
      } as MayorlyState,
    }
  }

  it('takes the coins of its tomatoes back, whenever they were dated, and no others', () => {
    // Fifty minutes, two coins, the second paid before the cut on a reckoning that has changed since; and a third from older rules.
    const { s, legal } = paid([[0, 10], [15, 35], [40, 60]], [[1, 30], [2, 42], [3, 44]])
    const cut = without(s, s, [[T0 + 45 * MIN, Infinity]], now)
    expect(cut.tokens.map((t) => t.id)).toEqual([1, 3].map((k) => `sit:ledger:${legal}:${k}`))
    expect(cut.sittings[0]).toMatchObject({ tomatoes: 2, tokens: 2, ledgerTomatoes: { [legal]: 2 } })
    // Nothing cut, nothing touched.
    expect(without(s, s, [[T0 + 70 * MIN, Infinity]], now)).toBe(s)
  })

  it('nor stands behind a run that has begun again since, further than that was seen to get', () => {
    const { s: fresh, legal, report, dishes } = account()
    const s = act(act(fresh, 'mac', T0, { type: 'entry/complete', id: report }), 'mac', T0, { type: 'entry/complete', id: dishes })
    // An hour of ledger time on the Mac pays two coins; then its lid closes, and an agent starts it again.
    const mac = act(s, 'mac', T0, { type: 'desk/select', ledgerId: legal })
    const slept = run(clock(mac, 'mac', T0, T0 + 60 * MIN), { type: 'desk/pause', at: T0 + 60 * MIN }, T0 + 60 * MIN, 'mac').state
    const doc = ask(slept, 'mac', T0 + 61 * MIN, { type: 'desk/resume' })
    expect(doc.tokens.filter((t) => t.reason === 'tomato')).toHaveLength(2)
    // Somebody had paused it on the phone a minute in, with no network. Whatever the agent's run comes to is not known yet.
    const phone = act(take(s, 'phone-1', T0 + 1000, mac).state, 'phone-1', T0 + MIN, { type: 'desk/pause' })
    const after = take(phone, 'phone-1', T0 + 100 * MIN, doc).state
    expect(after.tokens.filter((t) => t.reason === 'tomato')).toEqual([])
    expect(after.sittings.at(-1)!.ledgerTomatoes?.[legal]).toBe(0)
  })

  it('takes them off the harvests that paid for them, and leaves what was harvested before', () => {
    const { s: fresh, report } = account()
    const s = paid([[0, 25], [30, 55], [60, 85]], [], report).s
    const harvest = (tomatoes: number, m: number) => ({ id: `${report}:harvest:${m}`, at: T0 + m * MIN, amount: tomatoes, tomatoes, reason: 'harvest' as const, sittingId: 'sit', entryId: report })
    const entries = fresh.entries.map((e) => (e.id === report ? { ...e, doneAt: T0 + 86 * MIN } : e))
    const grown = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'harvest').map((t) => [t.tomatoes, t.amount])
    // The first at 26 minutes, the rest at 86; the last block was not.
    expect(grown(without({ ...s, entries, tokens: [harvest(1, 26), harvest(2, 86)] }, s, [[T0 + 60 * MIN, Infinity]], now))).toEqual([[1, 1], [1, 1]])
    expect(grown(without({ ...s, entries, tokens: [harvest(1, 26), harvest(2, 86)] }, s, [[T0 + 30 * MIN, Infinity]], now))).toEqual([[1, 1]])
    // Five were paid for two tomatoes once, by older rules: they stay, and only what this takes away goes.
    expect(grown(without({ ...s, entries, tokens: [harvest(5, 26)] }, s, [[T0 + 60 * MIN, Infinity]], now))).toEqual([[5, 5]])
    expect(grown(without({ ...s, entries, tokens: [harvest(5, 26), harvest(1, 86)] }, s, [[T0 + 60 * MIN, Infinity]], now))).toEqual([[5, 5]])
  })
})

describe('a task on the desk that is done or gone by the time the desk hears', () => {
  const taskOf = (s: MayorlyState) => s.desk.block?.leisureId ?? s.desk.block?.entryId ?? null

  it('is left for the next, as when it is cleared or deleted at the desk, the clock going on', () => {
    for (const type of ['entry/complete', 'entry/delete'] as const) {
      const { s, report, dishes } = account()
      const mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
      const at = T0 + 10 * MIN
      // Off the lists on the phone, in a train, which never heard of the Mac's desk.
      const doc = act(s, 'phone-1', at - MIN, { type, id: report })
      const r = take(clock(mac, 'mac', T0, at), 'mac', at, doc)
      sound(r.state, at)
      expect(r.state.desk).toMatchObject({ status: 'running', heldAt: null, block: { entryId: dishes } })
      expect(r.state.words?.at(-1)).toEqual({ at, by: 'mac', kind: 'self' })
      expect(blockView(r.state, at)?.elapsedMs).toBe(10 * MIN)
      expect([minutes(r.state, report, at), minutes(r.state, dishes, at + 5 * MIN)]).toEqual([10, 5])
      // On the phone it is still the Mac's, on what the Mac went on to.
      const phone = take(doc, 'phone-1', at + 1000, r.state).state
      expect(phone.desk).toMatchObject({ device: { id: 'mac' }, heldAt: at + 1000, block: { entryId: dishes } })
    }
  })

  it('is left where it stands when nobody is at the desk', () => {
    const { s, report, dishes } = account()
    for (const mode of ['pomodoro', 'blitz'] as const) {
      const mac = act(act(s, 'mac', T0, { type: 'desk/deploy', mode, entryId: report }), 'mac', T0 + 5 * MIN, { type: 'desk/pause' })
      const doc = act(s, 'phone-1', T0 + 7 * MIN, { type: 'entry/complete', id: report })
      const now = T0 + 60 * MIN
      const after = take(mac, 'mac', now, doc).state
      sound(after, now)
      expect(after.desk, mode).toMatchObject({ status: 'paused', runStartedAt: null, block: { entryId: dishes } })
      expect(minutes(after, dishes, now)).toBe(0)
      const on = act(after, 'mac', now, { type: 'desk/resume' })
      sound(on, now)
      expect(on.desk.status).toBe('running')
    }
  })

  it('has had its blocks up to then, on a phone that was locked', () => {
    const { s, report, dishes } = account()
    // Deleted on the phone in a tunnel, and put on its desk by an agent before anybody heard.
    const gone = run(s, { type: 'entry/delete', id: report }, T0, 'phone-1').state
    const mine = act(gone, 'phone-1', T0, { type: 'desk/select', entryId: dishes })
    const doc = ask({ ...s, desk: { ...s.desk, device: mine.desk.device } }, 'phone-1', T0 + 10 * MIN, { type: 'desk/select', entryId: report })
    const now = T0 + 300 * MIN
    const after = run(take(clock(mine, 'phone-1', T0, now), 'phone-1', now, doc).state, { type: 'desk/tick' }, now, 'phone-1').state
    sound(after, now)
    expect(taskOf(after)).not.toBe(report)
    // One block of it at the most, and then what there is to do.
    expect(minutes(after, report, now)).toBeLessThanOrEqual(25)
    expect(minutes(after, dishes, now)).toBeGreaterThan(200)
  })

  it('is left too when an agent put it there, not having heard', () => {
    const { s, report, dishes } = account()
    // Cleared on the Mac with the network down, and Dishes begun.
    const mac = act(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0 + 10 * MIN, { type: 'entry/complete', id: report })
    expect(taskOf(mac)).toBe(dishes)
    const doc = ask(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0 + 12 * MIN, { type: 'desk/pause' })
    const again = ask(doc, 'mac', T0 + 13 * MIN, { type: 'desk/resume' })
    const now = T0 + 15 * MIN
    const after = take(clock(mac, 'mac', T0 + 10 * MIN, now), 'mac', now, again).state
    sound(after, now)
    expect(after.desk).toMatchObject({ status: 'running', block: { entryId: dishes } })
    expect(after.words?.at(-1)).toMatchObject({ by: 'mac', kind: 'self' })
  })

  it('goes from the couch back to the task it was swapped in from', () => {
    const { s, report, hades } = account(3)
    const mac = act(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0 + 10 * MIN, { type: 'desk/select', leisureId: hades })
    const doc = act(s, 'pc', T0 + 12 * MIN, { type: 'leisure/clear', id: hades })
    const now = T0 + 14 * MIN
    const after = take(clock(mac, 'mac', T0 + 10 * MIN, now), 'mac', now, doc).state
    sound(after, now)
    expect(after.desk).toMatchObject({ status: 'running', block: { kind: 'focus', entryId: report } })
    expect([minutes(after, hades, now), minutes(after, report, now + 6 * MIN)]).toEqual([4, 16])
    expect(balance(after)).toBe(3)
  })

  it('is still the one on the desk when it was only renamed or filed elsewhere, under its new name', () => {
    const { s, legal, report, hades } = account(12)
    const dance = s.ledgers.find((l) => l.id !== legal)!
    // Hades on the Mac, Report put aside for it.
    const mac = act(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0 + MIN, { type: 'desk/deploy', mode: 'couch', leisureId: hades })
    const edits: Action[] = [{ type: 'leisure/update', id: hades, patch: { title: 'Hades II' } }, { type: 'entry/update', id: report, patch: { ledgerId: dance.id } }]
    const doc = edits.reduce((x, a) => run(x, a, T0 + 2 * MIN, 'connector').state, s)
    const now = T0 + 3 * MIN
    const after = take(mac, 'mac', now, doc).state
    expect(after.desk.block).toEqual({ ...mac.desk.block, label: 'Hades II' })
    expect(after.desk.holster!.block).toEqual({ ...mac.desk.holster!.block, ledgerId: dance.id, label: dance.name })
    expect([after.desk.status, after.desk.runStartedAt, after.words]).toEqual(['running', T0 + MIN, mac.words])
    // Time in a ledger that was deleted there stays that ledger's until the desk is told something else.
    const on = act(s, 'mac', T0, { type: 'desk/select', ledgerId: dance.id, entryId: null })
    const gone = take(on, 'mac', now, run(s, { type: 'ledger/delete', id: dance.id }, T0 + 2 * MIN, 'connector').state).state
    expect(gone.ledgers.some((l) => l.id === dance.id)).toBe(false)
    expect(gone.desk.block).toEqual(on.desk.block)
  })

  it('goes on in the ledger its task is in now when the one it began in is gone, folded or deleted, here or elsewhere', () => {
    const { s: two, legal } = account()
    let s = run(run(two, { type: 'ledger/create', name: 'Garden', criterion: '', glyph: 'plant' } as Action, T0 - 30 * MIN, 'x').state, { type: 'entry/capture', text: 'garden: Weed' }, T0 - 30 * MIN, 'x').state
    s = run(s, { type: 'entry/capture', text: 'garden: Rake' }, T0 - 30 * MIN, 'x').state
    const garden = s.ledgers.find((l) => l.name === 'Garden')!
    s = { ...s, ledgers: s.ledgers.map((l) => (l === garden ? { ...l, handWritten: false } : l)) }
    const id = (title: string) => s.entries.find((e) => e.title === title)!.id
    const mac = act(act(s, 'mac', T0, { type: 'desk/select', entryId: id('Rake') }), 'mac', T0 + MIN, { type: 'desk/select', entryId: id('Weed') })
    expect([mac.desk.plan?.anchorLedgerId, mac.desk.previous]).toEqual([garden.id, { entryId: id('Rake'), ledgerId: garden.id }])
    for (const [gone, into] of [[{ type: 'ledger/merge', from: garden.id, into: legal }, legal], [{ type: 'ledger/delete', id: garden.id }, null]] as [Action, string | null][]) {
      const there = take(mac, 'mac', T0 + 3 * MIN, run(s, gone, T0 + 2 * MIN, 'connector').state).state
      const here = act(mac, 'mac', T0 + 3 * MIN, gone)
      for (const after of [there, here]) {
        expect(after.desk.plan?.anchorLedgerId).toBe(into)
        expect(after.desk.block).toMatchObject({ entryId: id('Weed'), ledgerId: into })
      }
      expect(there.desk.previous?.ledgerId).toBe(into)
      expect(there.words).toEqual(mac.words)
    }
    // Only filed elsewhere, the sitting stays where it began.
    const moved = take(mac, 'mac', T0 + 3 * MIN, run(s, { type: 'entry/update', id: id('Weed'), patch: { ledgerId: legal } }, T0 + 2 * MIN, 'connector').state).state
    expect([moved.desk.block?.ledgerId, moved.desk.plan?.anchorLedgerId]).toEqual([legal, garden.id])
  })

  it('is not what a rest goes back to', () => {
    const { s, report, hades } = account(12)
    // A game on the phone, as a sitting of its own or swapped for a task, and its first rest, in a tunnel. The game is finished on the Mac.
    const alone = act(s, 'phone-1', T0, { type: 'desk/select', leisureId: hades })
    const swapped = act(act(s, 'phone-1', T0, { type: 'desk/select', entryId: report }), 'phone-1', T0 + MIN, { type: 'desk/select', leisureId: hades })
    const doc = act(s, 'mac', T0 - MIN, { type: 'leisure/clear', id: hades })
    const now = T0 + 27 * MIN
    // A save from before a rest kept its task has the couch in its plan alone.
    const old = structuredClone(clock(alone, 'phone-1', T0, now))
    delete old.desk.restTask
    for (const phone of [alone, swapped, old]) {
      const rest = clock(phone, 'phone-1', phone === old ? now : T0 + MIN, now)
      expect(rest.desk.block?.kind).toBe('rest')
      const after = take(rest, 'phone-1', now, doc).state
      sound(after, now)
      expect(after.desk).toMatchObject({ status: 'idle', block: null })
      expect(minutes(clock(after, 'phone-1', now, now + 30 * MIN), hades, now)).toBe(minutes(rest, hades, now))
    }
    // A rest from a task that is gone finds the next by itself.
    const other = clock(act(s, 'phone-1', T0, { type: 'desk/select', entryId: report }), 'phone-1', T0, now)
    const gone = take(other, 'phone-1', now, act(s, 'mac', T0 - MIN, { type: 'entry/delete', id: report })).state
    expect(gone.desk).toMatchObject({ status: 'running', block: { kind: 'rest' } })
  })

  it('is left by whoever takes the desk over, before anything is done, and Alt+Q goes where it showed it would', () => {
    const { s: two, report, dishes } = account()
    const s = run(two, { type: 'entry/capture', text: 'legal: Letter' }, T0, 'x').state
    const letter = s.entries.find((e) => e.title === 'Letter')!.id
    const mac = act(act(s, 'mac', T0, { type: 'desk/select', entryId: letter }), 'mac', T0 + 5 * MIN, { type: 'desk/select', entryId: report })
    // Deleted on the phone in a train, which hears of the Mac's desk only now.
    const phone = act(s, 'phone-1', T0 + 6 * MIN, { type: 'entry/delete', id: report })
    const now = T0 + 10 * MIN
    const held = take(phone, 'phone-1', now, mac).state
    expect(held.desk).toMatchObject({ heldAt: now, block: { entryId: report } })
    const on = act(held, 'phone-1', now + MIN, { type: 'desk/resume' })
    sound(on, now + MIN)
    expect(on.desk).toMatchObject({ status: 'running', device: { id: 'phone-1' }, block: { entryId: dishes } })
    expect(blockView(on, now + MIN)?.elapsedMs).toBe(11 * MIN)
    expect([minutes(on, letter, now + MIN), minutes(on, report, now + MIN)]).toEqual([5, 6])
    expect(taskOf(act(held, 'phone-1', now + MIN, { type: 'desk/switch' }))).toBe(letter)
    // One that stood goes on standing, on the next.
    const stood = take(phone, 'phone-1', now, act(mac, 'mac', T0 + 8 * MIN, { type: 'desk/pause' })).state
    const after = act(stood, 'phone-1', now + MIN, { type: 'entry/capture', text: 'legal: Call' })
    sound(after, now + MIN)
    expect(after.desk).toMatchObject({ status: 'paused', device: { id: 'phone-1' }, block: { entryId: dishes } })
  })

  it('is another device\'s to leave while it has the desk', () => {
    const { s, report } = account()
    const cleared = act(s, 'pc', T0 + MIN, { type: 'entry/complete', id: report })
    const after = take(cleared, 'pc', T0 + 2 * MIN, act(s, 'mac', T0, { type: 'desk/select', entryId: report })).state
    expect(after.desk).toMatchObject({ device: { id: 'mac' }, block: { entryId: report }, heldAt: T0 + 2 * MIN })
    expect(after.words?.map((w) => w.by)).toEqual(['mac'])
  })
})

describe('a session put aside, when its task is done or gone meanwhile', () => {
  it('comes back on the next in its ledger, its clock as it was', () => {
    for (const type of ['entry/complete', 'entry/delete'] as const) {
      const { s, report, dishes, hades } = account(3)
      // Report for ten minutes, put aside for the couch as a sitting of its own.
      let mac = clock(act(s, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', T0, T0 + 10 * MIN)
      mac = act(mac, 'mac', T0 + 10 * MIN, { type: 'desk/deploy', mode: 'couch', leisureId: hades })
      expect(mac.desk.holster?.block.entryId).toBe(report)
      mac = act(mac, 'mac', T0 + 12 * MIN, { type, id: report })
      mac = act(mac, 'mac', T0 + 15 * MIN, { type: 'desk/standDown' })
      sound(mac, T0 + 15 * MIN)
      expect(mac.desk).toMatchObject({ status: 'paused', bankMs: 10 * MIN, block: { entryId: dishes } })
      expect(blockView(act(mac, 'mac', T0 + 20 * MIN, { type: 'desk/resume' }), T0 + 21 * MIN)?.elapsedMs).toBe(11 * MIN)
    }
  })

  it('or, the flow, on the next of the list, its clock as it was, and is over with none', () => {
    const { s, report, dishes, hades } = account(3)
    let mac = clock(act(s, 'mac', T0, { type: 'desk/deploy', mode: 'blitz', entryId: report }), 'mac', T0, T0 + 10 * MIN)
    mac = act(mac, 'mac', T0 + 10 * MIN, { type: 'desk/deploy', mode: 'couch', leisureId: hades })
    mac = act(mac, 'mac', T0 + 12 * MIN, { type: 'entry/complete', id: report })
    const next = act(mac, 'mac', T0 + 15 * MIN, { type: 'desk/standDown' })
    expect(next.desk).toMatchObject({ status: 'paused', bankMs: 10 * MIN, block: { entryId: dishes }, plan: { mode: 'blitz' } })
    const none = act(act(mac, 'mac', T0 + 13 * MIN, { type: 'entry/complete', id: dishes }), 'mac', T0 + 15 * MIN, { type: 'desk/standDown' })
    expect(none.desk).toMatchObject({ status: 'idle', block: null })
  })

  it('and Alt+Q does not put a cleared task back on the desk', () => {
    const { s, report, dishes, hades } = account(3)
    let mac = act(s, 'mac', T0, { type: 'desk/select', entryId: report })
    mac = act(mac, 'mac', T0 + 10 * MIN, { type: 'desk/deploy', mode: 'couch', leisureId: hades })
    mac = act(act(mac, 'mac', T0 + 12 * MIN, { type: 'entry/complete', id: report }), 'mac', T0 + 15 * MIN, { type: 'desk/switch' })
    sound(mac, T0 + 15 * MIN)
    expect(mac.desk).toMatchObject({ status: 'running', block: { entryId: dishes } })
  })
})
