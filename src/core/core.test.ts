import { eyeClock, eyeStep, type EyeLook } from '../shared/eyes'
import { describe, expect, it } from 'vitest'
import './frozen.setup'
import { DEFAULT_HOTKEYS, DEFAULT_SETTINGS, firstRunState, migrate, RULE_HOTKEY } from './seed'
import { ownSettings } from './reducer'
import { DEVICE_SETTINGS, isDeviceOnly, YOUNG_SETTINGS } from './scope'
import { clampScale, dragScale } from '../shared/pet'
import {
  plannedMs,
  type Action, type HudEvent, type MayorlyState,
  balance, blockView, clock, dayStats, deriveCode, entryTomatoes, sampleState, formatSuperset, objectives, switchTarget,
  findTasks, afterRest, taskTomatoes, tomatoLabel, onDeskId, recentTasks, switchToAction, switcherAction, mergeStates, parseSuperset, prefixClerk, reduce, tokensForSitting, tokensForTomato,
  scheduledNow, nextBlock, nextSecond, randomTask, marketList, marketBought, purchases, MARKET_UNDO_MS, couchTomatoes,
} from './index'

const MIN = 60_000
const T0 = new Date('2026-10-09T09:00:00').getTime()

function world(seed?: (s: MayorlyState) => void, prefix = '') {
  let n = 0
  const newId = () => `${prefix}id${++n}`
  let now = T0
  let state = sampleState(now, newId)
  seed?.(state)
  const events: HudEvent[] = []
  const w = {
    get s() { return state },
    get now() { return now },
    events,
    do(action: Action) {
      const r = reduce(state, action, { now, newId, random: () => 0.5, device: prefix || 'here' })
      state = r.state
      events.push(...r.events)
      return r
    },
    /** Move the clock forward, ticking every second like the main process heartbeat. */
    wait(ms: number) {
      const end = now + ms
      while (now < end) {
        now = Math.min(end, now + 1000)
        w.do({ type: 'desk/tick' })
      }
    },
    ledger(code: string) { return state.ledgers.find((l) => l.code === code)! },
    entry(title: string) { return state.entries.find((e) => e.title === title)! },
    /** The state as something else made it: an old save, a merge. The one there was stays as it is. */
    edit(change: (s: MayorlyState) => void) {
      state = structuredClone(state)
      change(state)
    },
  }
  return w
}

describe('token economy', () => {
  it('pays one token per tomato, no bonus for long sittings', () => {
    expect([1, 2, 3, 4].map(tokensForTomato)).toEqual([1, 1, 1, 1])
    expect(tokensForSitting(1)).toBe(1)
    expect(tokensForSitting(3)).toBe(3)
    expect(tokensForSitting(5)).toBe(5)
  })
})

describe('clerk', () => {
  const s = sampleState(T0, () => Math.random().toString())
  it('files by prefix, by tag, or leaves it in the tray', () => {
    expect(prefixClerk.file('legal: read the lease ~30', s.ledgers)).toMatchObject({
      title: 'read the lease', ledgerId: s.ledgers[0].id, estimateMin: 30,
    })
    expect(prefixClerk.file('drill footwork #dnc ~1h', s.ledgers)).toMatchObject({
      title: 'drill footwork', ledgerId: s.ledgers[1].id, estimateMin: 60,
    })
    const tray = prefixClerk.file('buy milk', s.ledgers)
    expect(tray.ledgerId).toBeNull()
    expect(tray.log).toMatch(/^tray 'buy milk'/)
  })
  it('takes a length off the end, and leaves a time to come where it is', () => {
    const of = (text: string) => { const f = prefixClerk.file(text, s.ledgers); return [f.title, f.estimateMin] }
    expect(of('call mom 15m')).toEqual(['call mom', 15])
    expect(of('meditate for 20 minutes')).toEqual(['meditate', 20])
    expect(of('check the oven in 10 minutes')).toEqual(['check the oven in 10 minutes', null])
    expect(of('30 minutes of reading')).toEqual(['reading', 30])
    expect(of('30 minutes')).toEqual(['', 30])
  })
  it('does not treat an unknown prefix as a ledger', () => {
    expect(prefixClerk.file('note: call mom', s.ledgers)).toMatchObject({ title: 'note: call mom', ledgerId: null })
  })
  it('derives unique callsigns', () => {
    expect(deriveCode('Legal', [])).toBe('LGL')
    expect(deriveCode('Dance', [])).toBe('DNC')
    expect(deriveCode('Legal', ['LGL'])).toBe('LG2')
  })
})

describe('ledger shelf', () => {
  it('caps at nine and says so', () => {
    const w = world()
    for (let i = 0; i < 8; i++) w.do({ type: 'ledger/create', name: `Ledger ${i}`, criterion: '', glyph: 'book' })
    expect(w.s.ledgers).toHaveLength(9)
    expect(w.events.at(-1)).toMatchObject({ type: 'notice', text: 'Shelf is full: 9 ledgers' })
  })
  it('sends entries back to the tray when a ledger is removed', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: sign it' })
    w.do({ type: 'ledger/delete', id: w.ledger('LGL').id })
    expect(w.entry('sign it').ledgerId).toBeNull()
    expect(w.s.supersets[0].slots).toHaveLength(2)
  })
})

describe('pomodoro', () => {
  it('runs focus then rest, mints a tomato, and keeps going', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'career: tailor resume' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', label: 'Career' })
    w.wait(25 * MIN)
    expect(w.s.desk.block).toMatchObject({ kind: 'rest', label: 'Rest' })
    // The tomato grew on the entry; it pays when the entry is cleared.
    expect(balance(w.s)).toBe(0)
    expect(w.entry('tailor resume').tomatoes).toBe(1)
    w.wait(5 * MIN)
    expect(w.s.desk.block?.kind).toBe('focus')
    expect(w.s.desk.block?.entryId).toBe(w.entry('tailor resume').id)
  })
  it('deploys on a ledger with no entries as ledger time', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: unrelated' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('DNC').id })
    expect(w.s.desk.block).toMatchObject({ ledgerId: w.ledger('DNC').id, entryId: null, label: 'Dance' })
    w.wait(30 * MIN)
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', ledgerId: w.ledger('DNC').id })
  })
  it('stays in the ledger when the entry is cleared', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: one' })
    w.do({ type: 'entry/capture', text: 'career: other' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    w.do({ type: 'entry/complete', id: w.entry('one').id })
    expect(w.s.desk.block).toMatchObject({ ledgerId: w.ledger('LGL').id, entryId: null })
  })
  it('takes a long rest every fourth focus', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    w.wait(4 * 25 * MIN + 3 * 5 * MIN)
    expect(w.s.desk.block).toMatchObject({ kind: 'rest', label: 'Long rest', durationMs: 15 * MIN })
    expect(balance(w.s)).toBe(4)
  })
  it('pausing banks block time and pays nothing while paused', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    w.wait(10 * MIN)
    w.do({ type: 'desk/pause' })
    w.wait(60 * MIN)
    expect(balance(w.s)).toBe(0)
    w.do({ type: 'desk/resume' })
    expect(blockView(w.s, w.now)!.remainingMs).toBe(15 * MIN)
    w.wait(15 * MIN)
    expect(balance(w.s)).toBe(1)
  })
})

describe('superset rotation', () => {
  it('rotates ledgers with rests between, then a round rest', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    const seen: string[] = []
    const label = () => `${w.s.desk.block!.kind}:${w.s.desk.block!.label}`
    seen.push(label())
    for (const ms of [25, 5, 25, 5, 25]) {
      w.wait(ms * MIN)
      seen.push(label())
    }
    expect(seen).toEqual([
      'focus:Legal', 'rest:Rest', 'focus:Dance', 'rest:Rest', 'focus:Career', 'rest:Round rest',
    ])
    expect(w.s.desk.plan?.round).toBe(2)
  })
  it('finishes after the last round and pays a token a tomato', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    // 3 rounds: 9 focus blocks, 6 rests, 2 round rests.
    w.wait(9 * 25 * MIN + 6 * 5 * MIN + 2 * 15 * MIN)
    expect(w.s.desk.status).toBe('idle')
    const end = w.events.find((e) => e.type === 'sitting-end')
    expect(end).toMatchObject({ reason: 'complete', tomatoes: 9, tokens: 9 })
  })
  it('pulls the next entry from the same ledger when one is cleared mid-block', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: one' })
    w.do({ type: 'entry/capture', text: 'legal: two' })
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    expect(w.s.desk.block?.entryId).toBe(w.entry('one').id)
    w.wait(3 * MIN)
    w.do({ type: 'entry/complete', id: w.entry('one').id })
    expect(w.s.desk.block?.entryId).toBe(w.entry('two').id)
    expect(blockView(w.s, w.now)!.remainingMs).toBe(22 * MIN)
  })
  it('shows objectives with the active slot', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    w.wait(31 * MIN)
    expect(objectives(w.s)!.slots.map((o) => `${o.letter}${o.code}:${o.state}`)).toEqual([
      'ALGL:done', 'BDNC:active', 'CCAR:queued',
    ])
  })
})

describe('when the desk\'s clock shows another second', () => {
  /** The clock as the pet writes it. */
  const label = (s: MayorlyState, now: number) => {
    const v = blockView(s, now)!
    return v.remainingMs === null ? clock(v.elapsedMs, false) : v.overtimeMs > 0 ? `+${clock(v.overtimeMs, false)}` : clock(v.remainingMs)
  }

  it('is told to the millisecond: down, past the end and counting up', () => {
    // A block with a length, one held here past its minute, and one of an older app that has no end.
    for (const length of [25 * MIN, MIN, null]) {
      const w = world()
      w.do({ type: 'entry/add', title: 'Read', ledgerId: w.s.ledgers[0].id, estimateMin: null })
      w.do({ type: 'desk/select', entryId: w.entry('Read').id, mode: 'pomodoro' })
      w.s.desk.block!.durationMs = length
      let now = w.now
      let looks = 0
      for (const until = now + 90_000; now < until; looks++) {
        const ms = nextSecond(w.s, now)!
        expect(ms).toBeGreaterThan(0)
        expect(ms).toBeLessThanOrEqual(1000)
        expect(label(w.s, now + ms - 1), `${length} ${now - w.now}`).toBe(label(w.s, now))
        expect(label(w.s, now + ms), `${length} ${now - w.now}`).not.toBe(label(w.s, now))
        now += ms + (looks % 3) * 137
      }
    }
  })

  it('is never while it stands: idle, paused, waiting', () => {
    const w = world()
    expect(nextSecond(w.s, w.now)).toBeNull()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.s.ledgers[0].id })
    expect(nextSecond(w.s, w.now)).toBe(1000)
    w.do({ type: 'desk/pause' })
    expect(nextSecond(w.s, w.now + 5000)).toBeNull()
  })
})

describe('the flow', () => {
  /** Three tasks in three ledgers, and nothing else on the list. */
  const flow = () => {
    const w = world((s) => { s.entries = []; s.settings.focusMin = 25; s.settings.shortRestMin = 5; s.settings.autoStartRest = true; s.settings.autoStartFocus = true })
    for (const text of ['legal: first ~10', 'career: second', 'dance: third', 'legal: fourth']) w.do({ type: 'entry/capture', text })
    return w
  }
  const left = (w: ReturnType<typeof world>) => blockView(w.s, w.now)!.remainingMs! / MIN
  const on = (w: ReturnType<typeof world>) => { const b = w.s.desk.block; return b?.kind === 'focus' ? w.s.entries.find((e) => e.id === b.entryId)?.title : b?.kind }
  const start = (title = 'first') => { const w = flow(); w.do({ type: 'desk/deploy', mode: 'blitz', entryId: w.entry(title).id }); return w }

  it('runs on focus and rest whatever a task is thought to take, and stays on it until it is cleared', () => {
    const w = start()
    expect([on(w), left(w), w.s.desk.block!.label]).toEqual(['first', 25, w.ledger('LGL').name])
    w.wait(12 * MIN)
    expect([on(w), left(w), blockView(w.s, w.now)!.overtimeMs]).toEqual(['first', 13, 0])
    w.wait(14 * MIN)
    expect([on(w), left(w), afterRest(w.s)!.title]).toEqual(['rest', 4, 'first'])
    w.wait(5 * MIN)
    expect([on(w), left(w), w.s.desk.block!.round]).toEqual(['first', 24, 2])
    // The fourth rest is a long one, as a pomodoro's.
    w.wait(84 * MIN)
    expect(w.s.desk.block).toMatchObject({ kind: 'rest', durationMs: w.s.settings.longRestMin * MIN })
  })

  it('goes down the whole list as tasks are cleared, the block where it was', () => {
    const w = start()
    w.wait(12 * MIN)
    w.do({ type: 'entry/complete', id: w.entry('first').id })
    // The next one, not the next in its ledger.
    expect([on(w), left(w), w.s.desk.status, w.s.desk.plan!.mode]).toEqual(['second', 13, 'running', 'blitz'])
    w.wait(20 * MIN)
    expect([on(w), entryTomatoes(w.s, w.entry('second').id, w.now)]).toEqual(['second', 13 / 25 + 2 / 25])
    w.do({ type: 'entry/complete', id: w.entry('second').id })
    w.do({ type: 'entry/complete', id: w.entry('third').id })
    w.do({ type: 'entry/complete', id: w.entry('fourth').id })
    expect(w.s.desk.status).toBe('idle')
    expect(w.events.at(-1)).toMatchObject({ type: 'sitting-end', reason: 'flow-clear' })
  })

  it('is clear only when nothing on it is open: what was picked past comes after the last', () => {
    const w = start('fourth')
    w.do({ type: 'entry/complete', id: w.entry('fourth').id })
    expect(on(w)).toBe('first')
    w.do({ type: 'entry/delete', id: w.entry('first').id })
    expect([on(w), w.s.desk.plan!.mode]).toEqual(['second', 'blitz'])
  })

  it('finds the next one after a rest its task was cleared in, and ends when that was the last', () => {
    for (const how of ['wait', 'skip', 'skipRest'] as const) {
      const w = start()
      w.wait(26 * MIN)
      const over = () => (how === 'wait' ? w.wait(5 * MIN) : void w.do({ type: how === 'skip' ? 'desk/skip' : 'desk/skipRest' }))
      w.do({ type: 'entry/complete', id: w.entry('first').id })
      expect(afterRest(w.s)!.title).toBe('second')
      const { s } = w
      over()
      expect([how, on(w), w.s.desk.plan!.mode], how).toEqual([how, 'second', 'blitz'])
      const last = start()
      last.wait(26 * MIN)
      for (const title of ['first', 'second', 'third', 'fourth']) last.do({ type: 'entry/complete', id: last.entry(title).id })
      expect(afterRest(last.s)).toBeNull()
      if (how === 'wait') last.wait(5 * MIN)
      else last.do({ type: how === 'skip' ? 'desk/skip' : 'desk/skipRest' })
      expect([how, last.s.desk.status]).toEqual([how, 'idle'])
      expect(last.events.at(-1)).toMatchObject({ type: 'sitting-end', reason: 'flow-clear' })
      expect(s.desk.block!.kind).toBe('rest')
    }
  })

  it('goes on from a task picked, from the couch and from a break, with its clock', () => {
    const w = start()
    w.s.tokens.push({ id: 'gift', at: w.now, amount: 5, reason: 'harvest', tomatoes: 5, sittingId: 'old' })
    w.wait(5 * MIN)
    w.do({ type: 'desk/select', entryId: w.entry('third').id })
    expect([on(w), left(w), w.s.desk.plan!.mode]).toEqual(['third', 20, 'blitz'])
    w.do({ type: 'leisure/add', title: 'Hades' })
    w.do({ type: 'desk/select', leisureId: w.s.leisure.find((x) => x.title === 'Hades')!.id })
    w.wait(5 * MIN)
    expect([on(w), left(w), w.s.desk.plan!.mode]).toEqual(['leisure', 15, 'couch'])
    w.do({ type: 'desk/switch' })
    expect([on(w), left(w), w.s.desk.plan!.mode, 'flow' in w.s.desk.plan!]).toEqual(['third', 15, 'blitz', false])
    w.do({ type: 'entry/complete', id: w.entry('third').id })
    expect([on(w), left(w)]).toEqual(['fourth', 15])
    // Picked in a rest, it is the flow's next, with a block of its own.
    w.wait(16 * MIN)
    w.do({ type: 'desk/select', entryId: w.entry('second').id })
    expect([on(w), left(w), w.s.desk.plan!.mode]).toEqual(['second', 25, 'blitz'])
  })

  it('has its breaks taken back as a pomodoro has: the block, or the rest, where it was', () => {
    const w = start()
    w.wait(10 * MIN)
    const { block } = structuredClone(w.s.desk)
    w.do({ type: 'desk/skip' })
    expect(on(w)).toBe('rest')
    w.do({ type: 'desk/skipRest', cut: { durationMs: block!.durationMs, spentMs: 10 * MIN } })
    expect([on(w), left(w), w.s.desk.block!.round, w.s.desk.plan!.focusCount]).toEqual(['first', 15, 1, 0])
    w.wait(17 * MIN)
    const rest = structuredClone(w.s.desk.block!)
    w.do({ type: 'desk/skipRest' })
    expect([on(w), left(w)]).toEqual(['first', 25])
    w.do({ type: 'desk/rest', block: rest, spentMs: 2 * MIN })
    expect([on(w), left(w), w.s.desk.plan!.mode, afterRest(w.s)!.title]).toEqual(['rest', 3, 'blitz', 'first'])
  })

  it('waits aside with its clock, on the next of the list when its task is cleared meanwhile', () => {
    const w = start()
    w.wait(5 * MIN)
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('fourth').id })
    w.do({ type: 'entry/complete', id: w.entry('first').id })
    w.do({ type: 'desk/switch' })
    expect([on(w), left(w), w.s.desk.plan!.mode]).toEqual(['second', 20, 'blitz'])
  })

  it('gives a block that counted up, from an app before it had a timer, the end of the focus block it has got to', () => {
    for (const [ran, end] of [[4, 25], [25, 50], [60, 75]]) {
      const old = () => { const w = start(); w.s.desk.block!.durationMs = null; w.wait(ran * MIN); return w }
      // It goes on as it was until somebody does something there.
      expect(blockView(old().s, T0 + ran * MIN)).toMatchObject({ remainingMs: null, elapsedMs: ran * MIN })
      const cleared = old()
      cleared.do({ type: 'entry/complete', id: cleared.entry('first').id })
      expect([on(cleared), left(cleared)]).toEqual(['second', end - ran])
      const paused = old()
      paused.do({ type: 'desk/pause' })
      paused.do({ type: 'desk/resume' })
      expect([on(paused), left(paused)]).toEqual(['first', end - ran])
      const parked = old()
      parked.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: parked.entry('fourth').id })
      parked.do({ type: 'desk/switch' })
      expect([on(parked), left(parked)]).toEqual(['first', end - ran])
    }
    // Past an estimate it was timed against.
    const over = start()
    over.do({ type: 'desk/pause' })
    over.s.desk.block!.durationMs = 10 * MIN
    over.s.desk.bankMs = 12 * MIN
    over.do({ type: 'desk/resume' })
    expect([on(over), left(over)]).toEqual(['first', 13])
  })
})

describe('swap', () => {
  it('switches the entry without resetting the block clock', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    w.wait(7 * MIN)
    w.do({ type: 'desk/swap', ledgerId: w.ledger('DNC').id })
    const v = blockView(w.s, w.now)!
    expect(v.block.label).toBe('Dance')
    expect(v.remainingMs).toBe(18 * MIN)
    const today = dayStats(w.s, new Date(T0).setHours(0, 0, 0, 0), w.now + 3 * MIN)
    const byCode = Object.fromEntries(today.byLedger.map((b) => [w.s.ledgers.find((l) => l.id === b.ledgerId)?.code, b.focusMs]))
    expect(byCode).toEqual({ LGL: 7 * MIN, DNC: 3 * MIN })
  })
  it('a swap you ask for resumes a desk on hold, the clock where it was; an automatic one does not', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'dance: b' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(15 * MIN)
    w.do({ type: 'desk/pause' })
    w.wait(3 * MIN)
    w.do({ type: 'desk/swap', entryId: w.entry('b').id })
    expect(w.s.desk.status).toBe('running')
    expect(blockView(w.s, w.now)?.remainingMs).toBe(10 * MIN)
    // Option+Q back while on hold resumes too.
    w.do({ type: 'desk/pause' })
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.status).toBe('running')
    expect(w.s.desk.block?.entryId).toBe(w.entry('a').id)
    // Clearing the entry while on hold moves the desk on but leaves the hold.
    w.do({ type: 'desk/pause' })
    w.do({ type: 'entry/complete', id: w.entry('a').id })
    expect(w.s.desk.status).toBe('paused')
  })

  it('redeploying parks the running session for the quick switch; its tomato is kept', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    w.wait(40 * MIN)
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    expect(w.s.sittings).toHaveLength(2)
    expect(w.s.sittings[0].tomatoes).toBe(1)
    expect(w.s.desk.holster?.plan.mode).toBe('pomodoro')
    expect(w.s.desk.plan?.mode).toBe('superset')
  })
})

describe('superset syntax', () => {
  it('parses slots and options', () => {
    let k = 0
    const s = sampleState(T0, () => `L${++k}`)
    let n = 0
    const r = parseSuperset('legal 25, dance 20 > career x2 rest 3 rr 10 shuffle', s.ledgers, () => `p${++n}`)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.superset).toMatchObject({ rounds: 2, restMin: 3, roundRestMin: 10, order: 'shuffle', name: 'LGL / DNC / CAR' })
    expect(r.superset.slots.map((sl) => sl.minutes)).toEqual([25, 20, 25])
    expect(formatSuperset(r.superset, s.ledgers, [])).toBe('lgl 25, dnc 20, car 25 x2 rest 3 rr 10 shuffle')
  })
  it('names the ledger it could not find', () => {
    let k = 0
    const s = sampleState(T0, () => `L${++k}`)
    expect(parseSuperset('legal 25, cooking 20', s.ledgers, () => 'y')).toEqual({ ok: false, error: 'No ledger called "cooking"' })
    expect(parseSuperset('legal 25 dance', s.ledgers, () => 'y')).toEqual({ ok: false, error: 'Put a comma between slots, like: legal 25, dance 20' })
  })
})

describe('capture and start', () => {
  it('puts the new entry on the desk: a pomodoro when idle, a swap with the clock kept while a block runs, a resume on hold', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a', start: true })
    expect(w.s.desk.status).toBe('running')
    expect(w.s.desk.plan?.mode).toBe('pomodoro')
    expect(w.s.desk.block?.entryId).toBe(w.entry('a').id)
    w.wait(7 * MIN)
    w.do({ type: 'entry/capture', text: 'dance: b', start: true })
    expect(w.s.desk.block?.entryId).toBe(w.entry('b').id)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(18 * MIN)
    expect(w.s.sittings).toHaveLength(1)
    w.do({ type: 'desk/pause' })
    w.do({ type: 'entry/capture', text: 'career: c', start: true })
    expect(w.s.desk.status).toBe('running')
    expect(w.s.desk.block?.entryId).toBe(w.entry('c').id)
  })

  it('the clerk filing it afterwards takes the desk along to the ledger', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'a plain line', start: true })
    const e = w.entry('a plain line')
    expect(e.ledgerId).toBeNull()
    expect(w.s.desk.block?.entryId).toBe(e.id)
    w.do({ type: 'entry/file', id: e.id, ledgerId: w.ledger('LGL').id, estimateMin: null, log: 'filed by the clerk' })
    expect(w.s.desk.block?.ledgerId).toBe(w.ledger('LGL').id)
    expect(w.s.desk.block?.label).toBe('Legal')
  })
})

describe('the calendar', () => {
  const windows = (w: typeof world extends (...a: never[]) => infer R ? R : never) => [{ start: w.now, end: w.now + 8 * 60 * MIN }, { start: w.now + 24 * 60 * MIN, end: w.now + 32 * 60 * MIN }]
  // The calendar plans in sessions, 30 minutes to two hours by default, back to back.
  const calWorld = () => world()
  const replan = (w: ReturnType<typeof world>, work: { start: number; end: number }[] = []) => w.do({ type: 'schedule/replan', windows: windows(w), horizonEnd: w.now + 14 * 24 * 60 * MIN, work })

  it('plans entries in sessions with no gap between, and a quiet replan returns the same state', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~90' })
    w.do({ type: 'entry/capture', text: 'dance: b ~30' })
    w.do({ type: 'entry/capture', text: 'dance: c ~300' })
    replan(w)
    const blocks = w.s.calendar.blocks
    const name = (id: string) => ['a', 'b', 'c'].find((t) => w.entry(t).id === id)
    expect(blocks.map((b) => [name(b.entryId), (b.end - b.start) / MIN])).toEqual([['a', 90], ['b', 30], ['c', 120], ['c', 120], ['c', 60]])
    expect(blocks[0].id).toBe(`${w.entry('a').id}#1`)
    for (let i = 1; i < 4; i++) expect(blocks[i].start).toBe(blocks[i - 1].end)
    const before = w.s
    replan(w)
    expect(w.s).toBe(before)
  })

  it('an entry keeps its own session length, between the shortest and the longest', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: study ~180' })
    w.do({ type: 'entry/update', id: w.entry('study').id, patch: { maxChunkMin: 45 } })
    w.do({ type: 'entry/capture', text: 'legal: deep ~180' })
    w.do({ type: 'entry/update', id: w.entry('deep').id, patch: { maxChunkMin: 600 } })
    replan(w)
    const lengths = (t: string) => w.s.calendar.blocks.filter((b) => b.entryId === w.entry(t).id).map((b) => (b.end - b.start) / MIN)
    expect(lengths('study')).toEqual([45, 45, 45, 45])
    expect(lengths('deep')).toEqual([120, 60])
  })

  it('sessions of exactly 15 minutes keep an entry of 20 on the calendar, as 15 and 5', () => {
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, sessionMin: 15, sessionMax: 15 } } })
    w.do({ type: 'entry/capture', text: 'legal: brief ~20' })
    w.do({ type: 'entry/capture', text: 'dance: drills ~45' })
    replan(w)
    const of = (t: string) => w.s.calendar.blocks.filter((b) => b.entryId === w.entry(t).id).map((b) => [(b.start - w.now) / MIN, (b.end - w.now) / MIN])
    expect(of('brief')).toEqual([[0, 15], [15, 20]])
    expect(of('drills')).toEqual([[20, 35], [35, 50], [50, 65]])
    expect(w.s.calendar.overflow).toEqual([])
    // The next replan keeps them where they are.
    const before = w.s
    replan(w)
    expect(w.s).toBe(before)
  })

  it('the clerk sets a session length only where nobody did', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'study for the exam', filing: { title: 'study for the exam', ledgerId: w.ledger('LGL').id, estimateMin: 240, log: 'filed', model: 'm', confidence: 'sure', sessionMin: 92 } })
    expect(w.entry('study for the exam').maxChunkMin).toBe(90)
    w.do({ type: 'entry/capture', text: 'dance: drills' })
    const drills = w.entry('drills')
    w.do({ type: 'entry/update', id: drills.id, patch: { maxChunkMin: 40 } })
    w.do({ type: 'entry/file', id: drills.id, ledgerId: drills.ledgerId, estimateMin: null, log: 'filed', sessionMin: 120 })
    expect(w.entry('drills').maxChunkMin).toBe(40)
  })

  it('nothing is planned in blocked hours, what is for work neither; that is left out where somebody says so', () => {
    const w = calWorld()
    const blocked = (tasks: 'around' | 'off') => w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, work: { hours: [[], [{ start: 420, end: 960 }], [], [], [], [], []], tasks, ledgerIds: [w.ledger('LGL').id], usHolidays: true } } } })
    blocked('around')
    w.do({ type: 'entry/capture', text: 'legal: job ~60' })
    w.do({ type: 'entry/capture', text: 'dance: fun ~120' })
    const work = [{ start: w.now + 90 * MIN, end: w.now + 180 * MIN }]
    replan(w, work)
    const of = (t: string) => w.s.calendar.blocks.filter((b) => b.entryId === w.entry(t).id).map((b) => [(b.start - w.now) / MIN, (b.end - w.now) / MIN])
    expect(of('job')).toEqual([[0, 60]])
    expect(of('fun')).toEqual([[60, 90], [180, 270]])
    expect(w.s.calendar.workTime).toEqual(work)
    // The clerk does not put anything there either; a hand may.
    w.do({ type: 'schedule/apply', log: 'x', commands: [{ op: 'place', entryId: w.entry('job').id, start: w.now + 100 * MIN, minutes: 30 }, { op: 'block', title: 'Gym', start: w.now + 120 * MIN, minutes: 30 }] })
    expect(w.s.calendar.events).toEqual([])
    w.do({ type: 'calendar/event-add', title: '', start: w.now + 100 * MIN, end: w.now + 130 * MIN, entryId: w.entry('job').id })
    expect(w.s.calendar.events).toHaveLength(1)
    w.do({ type: 'calendar/event-delete', id: w.s.calendar.events[0].id })
    // Off the plan altogether, and said nowhere to have no room.
    blocked('off')
    replan(w, work)
    expect(of('job')).toEqual([])
    expect(of('fun')).toEqual([[0, 90], [180, 210]])
    expect(w.s.calendar.overflow).toEqual([])
    // With nothing blocked it is a ledger as any other.
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, work: { ...w.s.settings.calendar.work, hours: [[], [], [], [], [], [], []] } } } })
    replan(w)
    expect(of('job')).toEqual([[0, 60]])
  })

  it('worked on in blocked hours, a task shows there for as long as the desk is on it', () => {
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, work: { hours: [[], [{ start: 420, end: 960 }], [], [], [], [], []], tasks: 'around', ledgerIds: [], usHolidays: true } } } })
    w.do({ type: 'entry/capture', text: 'dance: fun ~60' })
    const work = [{ start: w.now, end: w.now + 180 * MIN }]
    replan(w, work)
    const first = () => w.s.calendar.blocks[0]
    expect((first().start - w.now) / MIN).toBe(180)
    w.do({ type: 'desk/select', entryId: w.entry('fun').id })
    replan(w, work)
    expect(first()).toMatchObject({ entryId: w.entry('fun').id, start: w.now, pulled: true })
  })

  it('work time holds only the work ledgers, and the rest goes around it, where work is planned in it', () => {
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, work: { hours: [[], [{ start: 420, end: 960 }], [], [], [], [], []], tasks: 'inside', ledgerIds: [w.ledger('LGL').id], usHolidays: true } } } })
    w.do({ type: 'entry/capture', text: 'legal: job ~60' })
    w.do({ type: 'entry/capture', text: 'dance: fun ~120' })
    const work = [{ start: w.now + 60 * MIN, end: w.now + 180 * MIN }]
    replan(w, work)
    const of = (t: string) => w.s.calendar.blocks.filter((b) => b.entryId === w.entry(t).id).map((b) => [(b.start - w.now) / MIN, (b.end - w.now) / MIN])
    expect(of('job')).toEqual([[60, 120]])
    expect(of('fun')).toEqual([[0, 60], [180, 240]])
    expect(w.s.calendar.workTime).toEqual(work)
    // A day with no work: the job waits; the rest stays where it was.
    replan(w, [])
    expect(of('job')).toEqual([])
    expect(w.s.calendar.overflow).toEqual([{ entryId: w.entry('job').id, kind: 'no-room', minutes: 60 }])
    expect(of('fun')).toEqual([[0, 60], [180, 240]])
  })

  it('the clerk cannot place anything but work in work time', () => {
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, work: { hours: [[], [{ start: 420, end: 960 }], [], [], [], [], []], tasks: 'inside', ledgerIds: [w.ledger('LGL').id], usHolidays: true } } } })
    w.do({ type: 'entry/capture', text: 'legal: job ~60' })
    w.do({ type: 'entry/capture', text: 'dance: fun ~60' })
    replan(w, [{ start: w.now + 60 * MIN, end: w.now + 180 * MIN }])
    w.do({ type: 'schedule/apply', log: 'x', commands: [
      { op: 'place', entryId: w.entry('fun').id, start: w.now + 90 * MIN, minutes: 30 },
      { op: 'block', title: 'Gym', start: w.now + 150 * MIN, minutes: 60 },
      { op: 'place', entryId: w.entry('job').id, start: w.now + 90 * MIN, minutes: 30 },
    ] })
    expect(w.s.calendar.events.map((e) => [e.title, (e.start - w.now) / MIN])).toEqual([['job', 90]])
  })

  it('with nothing scheduled, a task at random, never the one on the desk', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~60', start: true })
    w.do({ type: 'entry/capture', text: 'dance: b ~60' })
    w.do({ type: 'entry/capture', text: 'dance: c ~60' })
    const open = ['b', 'c'].map((t) => w.entry(t).id)
    expect(randomTask(w.s, 0)?.id).toBe(open[0])
    expect(randomTask(w.s, 0.99)?.id).toBe(open[1])
    for (const r of [0, 0.3, 0.6, 0.999]) expect(randomTask(w.s, r)?.id).not.toBe(w.entry('a').id)
    w.do({ type: 'entry/complete', id: w.entry('b').id })
    w.do({ type: 'entry/complete', id: w.entry('c').id })
    expect(randomTask(w.s, 0.5)).toBeNull()
  })

  it('what is scheduled now is a pin of yours over the plan, and nothing between blocks', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~60' })
    w.do({ type: 'entry/capture', text: 'dance: b ~60' })
    replan(w)
    expect(scheduledNow(w.s, w.now + 10 * MIN)?.entryId).toBe(w.entry('a').id)
    expect(scheduledNow(w.s, w.now + 70 * MIN)?.entryId).toBe(w.entry('b').id)
    expect(scheduledNow(w.s, w.now + 9 * 60 * MIN)).toBeNull()
    w.do({ type: 'calendar/event-add', title: '', start: w.now + 5 * MIN, end: w.now + 20 * MIN, entryId: w.entry('b').id })
    expect(scheduledNow(w.s, w.now + 10 * MIN)?.entryId).toBe(w.entry('b').id)
    w.do({ type: 'entry/complete', id: w.entry('b').id })
    expect(scheduledNow(w.s, w.now + 10 * MIN)?.entryId).toBe(w.entry('a').id)
  })

  it('a day off work is a mark; the later mark for a day wins in a merge', () => {
    const w = calWorld()
    w.do({ type: 'calendar/work-day', day: '2026-11-18', off: true })
    w.do({ type: 'calendar/work-day', day: 'not a day', off: true })
    expect(w.s.calendar.workMarks).toEqual([{ day: '2026-11-18', off: true, at: w.now }])
    const other = structuredClone(w.s)
    other.calendar.workMarks = [{ day: '2026-11-18', off: false, at: w.now + MIN }, { day: '2026-11-19', off: true, at: w.now }]
    w.wait(2 * MIN)
    w.do({ type: 'calendar/work-day', day: '2026-11-19', off: false })
    w.do({ type: 'sync/merge', state: other, syncedAt: null })
    expect(w.s.calendar.workMarks).toEqual([{ day: '2026-11-18', off: false, at: w.now - MIN }, { day: '2026-11-19', off: false, at: w.now }])
  })

  it('a pin is busy to the planner and credit to its entry; a cleared entry leaves the calendar', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~90' })
    const a = w.entry('a')
    w.do({ type: 'calendar/event-add', title: '', start: w.now + 60 * MIN, end: w.now + 120 * MIN, entryId: a.id })
    expect(w.s.calendar.events[0].title).toBe('a')
    replan(w)
    const mine = w.s.calendar.blocks.filter((b) => b.entryId === a.id)
    expect(mine.map((b) => (b.end - b.start) / MIN)).toEqual([30])
    expect(mine[0].start).toBe(w.now)
    w.do({ type: 'calendar/event-add', title: 'Dentist', start: w.now + 3 * 60 * MIN, end: w.now + 4 * 60 * MIN })
    w.do({ type: 'entry/complete', id: a.id })
    expect(w.s.calendar.blocks).toEqual([])
    expect(w.s.calendar.events.map((e) => [e.title, e.entryId])).toEqual([['a', null], ['Dentist', null]])
  })

  it('refuses a backwards event, an empty one, and a stale pin; editing bumps the sequence', () => {
    const w = calWorld()
    w.do({ type: 'calendar/event-add', title: 'x', start: w.now + MIN, end: w.now })
    w.do({ type: 'calendar/event-add', title: '   ', start: w.now, end: w.now + MIN })
    expect(w.s.calendar.events).toHaveLength(0)
    w.do({ type: 'calendar/event-add', title: 'Standup', start: w.now, end: w.now + 30 * MIN })
    const id = w.s.calendar.events[0].id
    w.do({ type: 'calendar/event-update', id, patch: { start: w.now + 10 * MIN, end: w.now + 40 * MIN } })
    expect(w.s.calendar.events[0].seq).toBe(1)
    w.do({ type: 'calendar/event-update', id, patch: { title: 'Standup, moved' } })
    expect(w.s.calendar.events[0].seq).toBe(2)
    w.do({ type: 'calendar/event-delete', id })
    expect(w.s.calendar.events).toHaveLength(0)
  })

  it('a block can be pinned, and the due and not-before knobs are checked', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~30' })
    const a = w.entry('a')
    w.do({ type: 'entry/update', id: a.id, patch: { due: w.now + 2 * 60 * MIN, notBefore: w.now + 3 * 60 * MIN } })
    expect(w.entry('a').due).toBe(w.now + 2 * 60 * MIN)
    expect(w.entry('a').notBefore).toBeNull()
    replan(w)
    const b = w.s.calendar.blocks[0]
    w.do({ type: 'calendar/pin', blockId: b.id })
    expect(w.s.calendar.events[0]).toMatchObject({ entryId: a.id, start: b.start, end: b.end, origin: 'user' })
    replan(w)
    expect(w.s.calendar.blocks).toEqual([])
  })

  it('an entry without an estimate gets one shortest session and is marked assumed; an estimate is kept to five minutes; the range may be one day', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: no number' })
    w.do({ type: 'entry/capture', text: 'legal: with ~50' })
    replan(w)
    const a = w.s.calendar.blocks.find((b) => b.entryId === w.entry('no number').id)!
    const b = w.s.calendar.blocks.find((b) => b.entryId === w.entry('with').id)!
    expect(a.assumed).toBe(true)
    expect(a.end - a.start).toBe(w.s.settings.calendar.sessionMin * MIN)
    expect(b.assumed).toBe(false)
    expect(w.s.calendar.blocks.filter((x) => x.entryId === w.entry('with').id).map((x) => (x.end - x.start) / MIN)).toEqual([50])
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, horizonDays: 1, defaultMin: 45, mode: 'rotate' } } })
    expect(w.s.settings.calendar).toMatchObject({ horizonDays: 1, defaultMin: 45, mode: 'rotate' })
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, mode: 'sideways' as never, horizonDays: -3 } } })
    expect(w.s.settings.calendar).toMatchObject({ horizonDays: 1, mode: 'done' })
  })

  it('the block under the desk stays while the desk works it, started late and through a rest', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: deep ~110' })
    const id = w.entry('deep').id
    replan(w)
    const block = w.s.calendar.blocks.find((b) => b.entryId === id)!
    // Started three minutes into its block, then a pomodoro: 25 minutes of focus and a rest.
    w.wait(3 * MIN)
    w.do({ type: 'desk/select', entryId: id })
    let rested = false
    for (let m = 0; m < 40; m++) {
      w.wait(MIN)
      replan(w)
      if (w.s.desk.block?.kind === 'rest') rested = true
      const under = w.s.calendar.blocks.find((b) => b.start <= w.now && w.now < b.end)
      expect(under?.entryId).toBe(id)
      expect(under?.end).toBe(block.end)
    }
    expect(rested).toBe(true)
  })

  it('a pause keeps the block under the desk and every block after it where they were', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: deep ~110' })
    w.do({ type: 'entry/capture', text: 'legal: drills ~45' })
    const deep = w.entry('deep').id
    const drills = w.entry('drills').id
    replan(w)
    const under = w.s.calendar.blocks.find((b) => b.entryId === deep)!
    const next = w.s.calendar.blocks.find((b) => b.entryId === drills)!
    w.do({ type: 'desk/select', entryId: deep })
    const check = () => {
      replan(w)
      const now = w.s.calendar.blocks.find((b) => b.start <= w.now && w.now < b.end)
      expect(now?.entryId).toBe(deep)
      expect(now?.end).toBe(under.end)
      expect(w.s.calendar.blocks.find((b) => b.entryId === drills)).toMatchObject({ start: next.start, end: next.end })
    }
    for (let m = 0; m < 10; m++) { w.wait(MIN); check() }
    w.do({ type: 'desk/pause' })
    for (let m = 0; m < 12; m++) { w.wait(MIN); check() }
    w.do({ type: 'desk/resume' })
    for (let m = 0; m < 5; m++) { w.wait(MIN); check() }
  })

  it('an assumed length remains on the plan after more than that much desk time', () => {
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, sessionMin: 60 } } })
    w.do({ type: 'entry/capture', text: 'legal: ongoing', start: true })
    const id = w.entry('ongoing').id
    replan(w)
    const first = w.s.calendar.blocks.filter((b) => b.entryId === id)
    expect(first).toHaveLength(1)
    // The session the desk is on keeps its end, and nothing more is planned while it runs: an
    // assumed length is not used up by desk time, so what it had after the session would grow with
    // the clock.
    w.wait(35 * MIN)
    replan(w)
    const during = w.s.calendar.blocks.filter((b) => b.entryId === id)
    expect(during.map((b) => b.end)).toEqual([first[0].end])
    expect(during.every((b) => b.assumed)).toBe(true)
    // Past the assumed length, with the desk still on it, its next session starts under the desk.
    w.wait(30 * MIN)
    replan(w)
    const later = w.s.calendar.blocks.filter((b) => b.entryId === id)
    expect(later.some((b) => b.start <= w.now && w.now < b.end)).toBe(true)
    expect(later.every((b) => b.assumed)).toBe(true)
    expect(w.entry('ongoing').doneAt).toBeNull()
    w.do({ type: 'entry/complete', id })
    replan(w)
    expect(w.s.calendar.blocks.some((b) => b.entryId === id)).toBe(false)
  })

  it('changing mode reorders future blocks without resetting feed sequences or moving events', () => {
    const w = calWorld()
    for (const text of ['legal: a ~30', 'legal: b ~30', 'dance: c ~30']) w.do({ type: 'entry/capture', text })
    w.do({ type: 'calendar/event-add', title: 'Appointment', start: w.now + 180 * MIN, end: w.now + 210 * MIN })
    replan(w)
    const ids = ['a', 'b', 'c'].map((title) => w.entry(title).id)
    expect(w.s.calendar.blocks.map((b) => b.entryId)).toEqual(ids)
    const before = new Map(w.s.calendar.blocks.map((b) => [b.id, b]))
    const fixed = structuredClone(w.s.calendar.events)
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, mode: 'rotate' } } })
    replan(w)
    expect(w.s.calendar.blocks.map((b) => b.entryId)).toEqual([ids[0], ids[2], ids[1]])
    for (const b of w.s.calendar.blocks) {
      const old = before.get(b.id)!
      expect(b.seq).toBe(old.seq + Number(old.start !== b.start || old.end !== b.end))
    }
    expect(w.s.calendar.events).toEqual(fixed)
    expect(w.s.calendar.plannedMode).toBe('rotate')
    const stable = w.s
    replan(w)
    expect(w.s).toBe(stable)
  })

  it.each(['sync/replace', 'sync/merge'] as const)('%s preserves planner controls stripped by an older build, and accepts current ones', (type) => {
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, mode: 'rotate', defaultMin: 45, horizonDays: 1, weekBegins: 'monday', asTaken: true } } })
    const old = structuredClone(w.s)
    const oldCalendar = old.settings.calendar as Partial<typeof old.settings.calendar>
    delete oldCalendar.mode
    delete oldCalendar.defaultMin
    delete oldCalendar.weekBegins
    delete oldCalendar.asTaken
    oldCalendar.horizonDays = 7
    oldCalendar.breakMin = 10
    old.calendar.plannedMode = 'rotate'
    old.calendar.plannedAt = w.now
    w.do(type === 'sync/merge' ? { type, state: old, syncedAt: null } : { type, state: old })
    expect(w.s.settings.calendar).toMatchObject({ mode: 'rotate', defaultMin: 45, horizonDays: 1, breakMin: 10, weekBegins: 'monday', asTaken: true })
    expect(w.s.calendar.plannedMode).toBe('done')
    const current = structuredClone(w.s)
    current.settings.calendar = { ...current.settings.calendar, mode: 'done', defaultMin: 60, horizonDays: 2 }
    w.do(type === 'sync/merge' ? { type, state: current, syncedAt: null } : { type, state: current })
    expect(w.s.settings.calendar).toMatchObject({ mode: 'done', defaultMin: 60, horizonDays: 2 })
  })

  it('a mode change keeps the task in progress at the front, whole, never a scrap', () => {
    const w = calWorld()
    for (const text of ['legal: a ~60', 'legal: b ~30', 'dance: c ~30']) w.do({ type: 'entry/capture', text })
    replan(w)
    const current = w.s.calendar.blocks[0]
    w.wait(10 * MIN)
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, mode: 'rotate' } } })
    replan(w)
    expect(w.s.calendar.blocks[0]).toMatchObject({ entryId: current.entryId, start: w.now, end: w.now + 60 * MIN })
    expect(w.s.calendar.blocks.map((b) => [b.entryId, (b.end - b.start) / MIN])).toEqual([[current.entryId, 60], [w.entry('c').id, 30], [w.entry('b').id, 30]])
  })

  it('a task started with nothing kept at now holds now on the calendar, and the scheduled key still goes by the plan', () => {
    // Was: a change released the plan at 6:15 and the fresh plan had nothing at now, emails at 6:20
    // and the task on the desk at 7:00.
    const w = calWorld()
    for (const text of ['legal: a ~30', 'legal: b ~30', 'dance: c ~30']) w.do({ type: 'entry/capture', text })
    replan(w)
    w.wait(2 * MIN)
    w.do({ type: 'entry/complete', id: w.entry('a').id })
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, sessionMin: 25 } } })
    const b = w.entry('b').id
    const c = w.entry('c').id
    w.do({ type: 'desk/select', entryId: c })
    replan(w)
    const atNow = () => w.s.calendar.blocks.find((x) => x.start <= w.now && w.now < x.end)
    const first = atNow()!
    expect(first).toMatchObject({ entryId: c, start: w.now, pulled: true })
    expect(w.s.calendar.blocks.filter((x) => x.entryId === c)).toHaveLength(1)
    expect(w.s.calendar.blocks.find((x) => x.entryId === b)!.start).toBeGreaterThanOrEqual(first.end)
    // The plan without the desk had b at the next five: the scheduled key and the nudge go by it.
    expect(scheduledNow(w.s, w.now)?.entryId).toBe(b)
    expect(nextBlock(w.s, w.now)?.entryId).toBe(b)
    for (let m = 0; m < 20; m++) {
      w.wait(MIN)
      replan(w)
      expect(atNow()).toMatchObject({ entryId: c, end: first.end, pulled: true })
      expect(scheduledNow(w.s, w.now)?.entryId).toBe(b)
    }
    // The scheduled key goes to b: on schedule now, so a second press stays.
    w.do({ type: 'desk/select', entryId: b })
    replan(w)
    expect(atNow()).toMatchObject({ entryId: b, start: w.now })
    expect(scheduledNow(w.s, w.now)?.entryId).toBe(b)
    // Stood down, the plan is the plan again.
    w.do({ type: 'desk/standDown' })
    replan(w)
    expect(w.s.calendar.blocks.some((x) => x.pulled)).toBe(false)
    expect(w.s.calendar.unpulled ?? null).toBeNull()
  })

  it('a pick off the plan while another task is kept at now leaves the plan alone', () => {
    const w = calWorld()
    for (const text of ['legal: a ~60', 'dance: b ~30']) w.do({ type: 'entry/capture', text })
    replan(w)
    const before = w.s.calendar.blocks.map((x) => [x.entryId, x.start, x.end])
    w.wait(3 * MIN)
    w.do({ type: 'desk/select', entryId: w.entry('b').id })
    replan(w)
    expect(w.s.calendar.blocks.some((x) => x.pulled)).toBe(false)
    expect(w.s.calendar.blocks.find((x) => x.start <= w.now && w.now < x.end)?.entryId).toBe(w.entry('a').id)
    expect(w.s.calendar.blocks.find((x) => x.entryId === w.entry('b').id)).toMatchObject({ start: before[1][1], end: before[1][2] })
    expect(scheduledNow(w.s, w.now)?.entryId).toBe(w.entry('a').id)
  })

  it('a task started before your hours shows from now, and holds still while the desk works it', () => {
    // Was: started before the hours, nothing at now, the task's block later in the day outlined as the desk's.
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~45' })
    const t0 = w.now
    const go = () => w.do({ type: 'schedule/replan', windows: [{ start: t0 + 90 * MIN, end: t0 + 8 * 60 * MIN }], horizonEnd: t0 + 14 * 24 * 60 * MIN, work: [] })
    go()
    const a = w.entry('a').id
    expect(w.s.calendar.blocks.map((b) => [b.entryId, b.start])).toEqual([[a, t0 + 90 * MIN]])
    w.wait(4 * MIN)
    w.do({ type: 'desk/select', entryId: a })
    go()
    expect(w.s.calendar.blocks).toEqual([expect.objectContaining({ entryId: a, start: w.now, end: t0 + 50 * MIN, pulled: true })])
    for (let m = 0; m < 10; m++) {
      w.wait(MIN)
      go()
      expect(w.s.calendar.blocks).toEqual([expect.objectContaining({ entryId: a, start: w.now, end: t0 + 50 * MIN, pulled: true })])
    }
  })

  it('leaving a session placed at now for the desk puts its entry back where the plan had it', () => {
    // Was: picking another task, the entry just left came back at now, in front of the new one.
    const w = calWorld()
    for (const text of ['legal: x ~20', 'legal: c ~15', 'dance: d ~45']) w.do({ type: 'entry/capture', text })
    const t0 = w.now
    w.do({ type: 'entry/update', id: w.entry('x').id, patch: { notBefore: t0 + 10 * MIN } })
    replan(w)
    const [x, c, d] = ['x', 'c', 'd'].map((t) => w.entry(t).id)
    const spans = (id: string) => w.s.calendar.blocks.filter((b) => b.entryId === id).map((b) => [(b.start - t0) / MIN, (b.end - t0) / MIN])
    expect([spans(x), spans(c), spans(d)]).toEqual([[[10, 30]], [[30, 45]], [[45, 90]]])
    w.do({ type: 'desk/select', entryId: c })
    replan(w)
    expect(spans(c)).toEqual([[0, 10], [30, 35]])
    w.wait(3 * MIN)
    replan(w)
    w.do({ type: 'desk/select', entryId: d })
    replan(w)
    expect(w.s.calendar.blocks.find((b) => b.start <= w.now && w.now < b.end)).toMatchObject({ entryId: d, pulled: true, end: t0 + 10 * MIN })
    expect(spans(c)).toEqual([[30, 45]])
    expect(spans(x)).toEqual([[10, 30]])
  })

  it("a superset's next slot shows from now when its rest ends", () => {
    // Was: after the rest the desk was on the next slot, and the slot it left held now.
    const w = calWorld()
    for (const text of ['legal: l ~60', 'dance: m ~60']) w.do({ type: 'entry/capture', text })
    const t0 = w.now
    replan(w)
    const [l, m] = ['l', 'm'].map((t) => w.entry(t).id)
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    replan(w)
    const atNow = () => w.s.calendar.blocks.find((b) => b.start <= w.now && w.now < b.end)
    expect(atNow()).toMatchObject({ entryId: l })
    // The rest is the slot's: its session holds now.
    w.wait(27 * MIN)
    replan(w)
    expect(w.s.desk.block?.kind).toBe('rest')
    expect(atNow()).toMatchObject({ entryId: l })
    w.wait(3 * MIN)
    expect(w.s.desk.block?.entryId).toBe(m)
    replan(w)
    expect(atNow()).toMatchObject({ entryId: m, start: w.now, end: t0 + 90 * MIN, pulled: true })
    expect(w.s.calendar.blocks.filter((b) => b.entryId === l).every((b) => b.start >= t0 + 90 * MIN)).toBe(true)
  })

  it("the desk's session placed at now keeps out of work time's blocks, and shows in work time nothing else holds", () => {
    const w = calWorld()
    const career = w.ledger('CAR').id
    const cal = w.s.settings.calendar
    w.do({ type: 'settings/update', patch: { calendar: { ...cal, work: { ...cal.work, hours: cal.hours.map(() => [{ start: 9 * 60 + 30, end: 13 * 60 }]), tasks: 'inside', ledgerIds: [career] } } } })
    for (const text of ['career: job ~60', 'dance: p ~45']) w.do({ type: 'entry/capture', text })
    const t0 = w.now
    const work = [{ start: t0 + 30 * MIN, end: t0 + 4 * 60 * MIN }]
    const go = () => w.do({ type: 'schedule/replan', windows: [{ start: t0, end: t0 + 8 * 60 * MIN }], horizonEnd: t0 + 14 * 24 * 60 * MIN, work })
    go()
    const [job, p] = ['job', 'p'].map((t) => w.entry(t).id)
    expect(w.s.calendar.blocks.find((b) => b.entryId === job)).toMatchObject({ start: t0 + 30 * MIN, end: t0 + 90 * MIN })
    w.do({ type: 'desk/select', entryId: p })
    go()
    const blocks = w.s.calendar.blocks
    expect(blocks[0]).toMatchObject({ entryId: p, start: w.now, end: t0 + 30 * MIN, pulled: true })
    for (let i = 1; i < blocks.length; i++) expect(blocks[i].start).toBeGreaterThanOrEqual(blocks[i - 1].end)
    expect(blocks.find((b) => b.entryId === job)).toMatchObject({ start: t0 + 30 * MIN, end: t0 + 90 * MIN })
  })

  it('minutes with no room stay reported while the desk works the session before them', () => {
    // Was: no-room 60 on the first plan, and none at all on the next while the desk worked it.
    const w = calWorld()
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, sessionMin: 60 } } })
    w.do({ type: 'entry/capture', text: 'legal: a ~120' })
    const t0 = w.now
    const go = () => w.do({ type: 'schedule/replan', windows: [{ start: t0, end: t0 + 60 * MIN }], horizonEnd: t0 + 14 * 24 * 60 * MIN, work: [] })
    go()
    const a = w.entry('a').id
    expect(w.s.calendar.overflow).toEqual([{ entryId: a, kind: 'no-room', minutes: 60 }])
    w.do({ type: 'desk/select', entryId: a })
    for (let m = 0; m < 30; m++) {
      w.wait(MIN)
      go()
      expect(w.s.calendar.overflow).toEqual([{ entryId: a, kind: 'no-room', minutes: 60 }])
    }
  })

  it('your hours or a day marked off release the plan, as a change of mode does', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~60' })
    const go = (from: number) => w.do({ type: 'schedule/replan', windows: [{ start: w.now + from * MIN, end: w.now + 8 * 60 * MIN }], horizonEnd: w.now + 14 * 24 * 60 * MIN, work: [] })
    const a = () => w.s.calendar.blocks.filter((x) => x.entryId === w.entry('a').id).map((x) => (x.start - w.now) / MIN)
    go(120)
    expect(a()).toEqual([120])
    // Room sooner alone keeps a block ahead where it is.
    go(0)
    expect(a()).toEqual([120])
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, hours: w.s.settings.calendar.hours.map((d, i) => (i === 0 ? [{ start: 420, end: 1260 }] : d)) } } })
    go(0)
    expect(a()).toEqual([0])
    go(120)
    expect(a()).toEqual([120])
    go(0)
    expect(a()).toEqual([120])
    w.do({ type: 'calendar/work-day', day: '2026-10-20', off: true })
    go(0)
    expect(a()).toEqual([0])
  })

  it('a desk held here while another computer runs it is planned as that computer plans it', () => {
    const mac = world(undefined, 'mac')
    const win = world(undefined, 'win')
    const plan = (w: typeof mac) => w.do({ type: 'schedule/replan', windows: windows(w), horizonEnd: w.now + 14 * 24 * 60 * MIN, work: [] })
    const shown = (w: typeof mac) => w.s.calendar.blocks.map((x) => [x.entryId, x.start, x.end])
    // More than one session's worth, so what it has after the session in progress shows the hold.
    mac.do({ type: 'entry/capture', text: 'legal: deep ~150' })
    mac.do({ type: 'entry/capture', text: 'dance: next ~30' })
    plan(mac)
    mac.do({ type: 'desk/claim', name: 'Mac' })
    mac.do({ type: 'desk/select', entryId: mac.entry('deep').id })
    mac.wait(7 * MIN)
    win.wait(7 * MIN)
    plan(mac)
    win.do({ type: 'sync/replace', state: JSON.parse(JSON.stringify(mac.s)) })
    expect(win.s.desk).toMatchObject({ status: 'paused', device: { name: 'Mac' } })
    // Until the focus block ends, which the held copy cannot know past.
    for (let m = 0; m < 17; m++) {
      mac.wait(MIN)
      win.wait(MIN)
      plan(mac)
      plan(win)
      expect(shown(win)).toEqual(shown(mac))
    }
  })

  it('a block dragged to another time pins there, never before now, and planned time is summed', () => {
    const w = calWorld()
    w.do({ type: 'entry/capture', text: 'legal: a ~60' })
    replan(w)
    const b = w.s.calendar.blocks[0]
    expect(plannedMs(w.s, w.now, w.now + 24 * 60 * MIN)).toBe(60 * MIN)
    w.do({ type: 'calendar/pin', blockId: b.id, start: w.now - 30 * MIN, end: w.now + 30 * MIN })
    expect(w.s.calendar.events[0]).toMatchObject({ entryId: w.entry('a').id, start: w.now, end: w.now + 30 * MIN })
    w.do({ type: 'calendar/event-delete', id: w.s.calendar.events[0].id })
    w.do({ type: 'calendar/pin', blockId: b.id, start: w.now + 5 * 60 * MIN, end: w.now + 4 * 60 * MIN })
    expect(w.s.calendar.events[0]).toMatchObject({ start: Math.max(b.start, w.now), end: b.end })
  })

  it('outside events are busy unless free or all-day, and a feed keeps titles out when told to', () => {
    const w = world()
    w.do({ type: 'calendar/feed-add', id: 'g1', label: 'Google', titles: false })
    w.do({ type: 'calendar/external', feedId: 'g1', fetchedAt: w.now, error: null, events: [
      { id: 'g1:u1:1', feedId: 'g1', title: 'Secret meeting', start: w.now, end: w.now + 60 * MIN, allDay: false, free: false },
      { id: 'g1:u2:1', feedId: 'g1', title: 'Holiday', start: w.now, end: w.now + 24 * 60 * MIN, allDay: true, free: false },
      { id: 'other:u3:1', feedId: 'g1', title: 'Not mine', start: w.now, end: w.now + 60 * MIN, allDay: false, free: false },
    ] })
    expect(w.s.calendar.external.map((x) => x.title)).toEqual(['Busy', 'Busy'])
    w.do({ type: 'entry/capture', text: 'legal: a ~30' })
    replan(w)
    expect(w.s.calendar.blocks[0].start).toBe(w.now + 60 * MIN)
    w.do({ type: 'calendar/feed-remove', id: 'g1' })
    expect(w.s.calendar.external).toEqual([])
  })

  it('calendar settings are sanitised and an old save loads with defaults', () => {
    const w = world()
    w.do({ type: 'settings/update', patch: { calendar: { tz: 'America/Chicago', hours: [[], [{ start: 600, end: 540 }, { start: 480, end: 720 }, { start: 700, end: 900 }], [], [], [], [], []], breakMin: 7, minChunkMin: 2, horizonDays: 99, spill: false, defaultMin: 1000, mode: 'rotate', work: { hours: [[], [{ start: 420, end: 960 }, { start: 900, end: 1000 }], [], [], [], [], []], tasks: 'inside', ledgerIds: ['a', 'a', 3 as never], usHolidays: false }, sessionMin: 47, sessionMax: 20, weekBegins: 'someday' as never, asTaken: 1 as never } } })
    expect(w.s.settings.calendar).toEqual({ tz: 'America/Chicago', hours: [[], [{ start: 480, end: 900 }], [], [], [], [], []], breakMin: 5, minChunkMin: 5, horizonDays: 28, spill: false, defaultMin: 240, mode: 'rotate', work: { hours: [[], [{ start: 420, end: 1000 }], [], [], [], [], []], tasks: 'inside', ledgerIds: ['a'], usHolidays: false }, sessionMin: 45, sessionMax: 45, weekBegins: 'system', asTaken: false })
    w.do({ type: 'settings/update', patch: { calendar: { ...w.s.settings.calendar, weekBegins: 'monday' } } })
    expect(w.s.settings.calendar).toMatchObject({ weekBegins: 'monday', mode: 'rotate' })
    const old = JSON.parse(JSON.stringify(w.s)) as Record<string, unknown>
    delete old.calendar
    delete (old.settings as Record<string, unknown>).calendar
    const back = migrate(old)!
    expect(back.calendar.blocks).toEqual([])
    expect(back.settings.calendar.minChunkMin).toBe(25)
    expect(back.settings.calendar).toMatchObject({ defaultMin: 30, mode: 'done', sessionMin: 30, sessionMax: 120, work: { hours: [[], [], [], [], [], [], []], ledgerIds: [], usHolidays: true } })
  })
})

describe('an act made for this computer elsewhere', () => {
  let n = 0
  /** One act on a copy of the state, at a time, by a computer: what the connector does to the server's. */
  const at = (s: MayorlyState, a: Action, now: number, device: string) => reduce(s, a, { now, newId: () => `x${++n}`, random: () => 0.5, device })
  const copy = (s: MayorlyState) => JSON.parse(JSON.stringify(s)) as MayorlyState
  /** Somebody at `device`, at `now`: claimed first, then done. */
  const by = (s: MayorlyState, device: string, now: number, a: Action) => at(at(copy(s), { type: 'desk/claim', name: device }, now, device).state, a, now, device).state
  /** An agent acting for it: the claim says so. */
  const as = (s: MayorlyState, device: string, now: number, a: Action) => at(at(copy(s), { type: 'desk/claim', name: device, asked: true }, now, device).state, a, now, device).state
  /** The Mac, half an hour into alpha. */
  function mac() {
    const w = world(undefined, 'mac')
    for (const text of ['legal: beta', 'legal: alpha']) w.do({ type: 'entry/capture', text })
    w.do({ type: 'leisure/add', title: 'Hades' })
    w.s.tokens.push({ id: 'gift', at: T0, amount: 5, reason: 'harvest', tomatoes: 5, sittingId: 'old' })
    w.do({ type: 'desk/claim', name: 'mac' })
    w.do({ type: 'desk/select', entryId: w.entry('alpha').id })
    w.wait(20 * MIN)
    return { w, beta: w.entry('beta').id, alpha: w.entry('alpha').id, hades: w.s.leisure.find((x) => x.title === 'Hades')!.id }
  }
  const types = (r: { events: HudEvent[] }) => r.events.map((e) => e.type)

  it.each(['sync/replace', 'sync/merge'] as const)('says a switch as one made here, on %s', (type) => {
    for (const to of ['beta', 'hades'] as const) {
      const { w, beta, hades } = mac()
      const doc = as(w.s, 'mac', w.now + 500, to === 'beta' ? { type: 'desk/select', entryId: beta } : { type: 'desk/select', leisureId: hades })
      w.wait(1000)
      const r = w.do(type === 'sync/replace' ? { type, state: doc, agent: 'Claude' } : { type, state: doc, syncedAt: 0, agent: 'Claude' })
      expect(types(r)).toEqual(['switch'])
      expect(r.state.desk).toMatchObject({ status: 'running', heldAt: null })
      // The same copy again is no news.
      expect(types(w.do({ type: 'sync/replace', state: doc, agent: 'Claude' }))).toEqual([])
    }
  })

  it('says a clear with its ding, its coins and what came next', () => {
    const { w, alpha } = mac()
    // Into the second block, with a tomato grown on alpha.
    w.wait(15 * MIN)
    const r = w.do({ type: 'sync/replace', state: as(w.s, 'mac', w.now + 1, { type: 'entry/complete', id: alpha }) })
    expect(types(r).slice(0, 2)).toEqual(['cleared', 'harvest'])
    expect(r.events[1]).toMatchObject({ title: 'alpha', tomatoes: 1, tokens: 1 })
    expect(types(r).length).toBe(3)
  })

  it('says a stand down, and a start from an idle desk', () => {
    const { w, beta } = mac()
    expect(w.do({ type: 'sync/replace', state: as(w.s, 'mac', w.now + 1, { type: 'desk/standDown' }) }).events).toMatchObject([{ type: 'sitting-end', reason: 'stood' }])
    expect(w.s.desk.status).toBe('idle')
    expect(w.do({ type: 'sync/replace', state: as(w.s, 'mac', w.now + 2, { type: 'desk/select', entryId: beta }) }).events).toMatchObject([{ type: 'block', started: true }])
  })

  it('says nothing of a pause or a resume, which the desk itself shows', () => {
    const { w } = mac()
    expect(types(w.do({ type: 'sync/replace', state: as(w.s, 'mac', w.now + 1, { type: 'desk/pause' }) }))).toEqual([])
    expect(w.s.desk.status).toBe('paused')
    expect(types(w.do({ type: 'sync/replace', state: as(w.s, 'mac', w.now + 2, { type: 'desk/resume' }) }))).toEqual([])
    expect(w.s.desk.status).toBe('running')
  })

  it('rings no alarm again for a block that waits for you and still does, and rings it when that block is let go', () => {
    const waiting = (patch: object, till: 'rest' | 'focus') => {
      const m = mac()
      m.w.do({ type: 'settings/update', patch })
      while (m.w.s.desk.status !== 'ready') m.w.wait(MIN)
      expect(m.w.s.desk.block!.kind).toBe(till)
      return m
    }
    const heard = ({ w }: ReturnType<typeof mac>, a: Action) => types(w.do({ type: 'sync/replace', state: as(w.s, 'mac', w.now + 1, a), agent: 'Claude' }))
    const rest = () => waiting({ autoStartRest: false }, 'rest')
    const work = () => waiting({ autoStartRest: true, autoStartFocus: false }, 'focus')
    let m = rest()
    expect(heard(m, { type: 'entry/complete', id: m.alpha })).toEqual(['cleared', 'harvest'])
    expect(m.w.s.desk).toMatchObject({ status: 'ready', block: { kind: 'rest' } })
    m = rest()
    expect(heard(m, { type: 'entry/delete', id: m.alpha })).toEqual([])
    m = work()
    expect(heard(m, { type: 'entry/complete', id: m.alpha })).toEqual(['cleared', 'harvest'])
    m = work()
    expect(heard(m, { type: 'entry/delete', id: m.alpha })).toEqual(['switch'])
    expect(m.w.s.desk.status).toBe('ready')
    // Started: as the press here says it, the rest's alarm or the work's.
    for (const make of [rest, work]) {
      m = make()
      expect(heard(m, { type: 'desk/resume' })).toEqual(['block'])
      expect(m.w.s.desk.status).toBe('running')
    }
    // Paused before a second of it ran, by a computer that was closed: the same. Paused later, it only goes on.
    m = work()
    m.w.do({ type: 'desk/resume' })
    m.w.do({ type: 'desk/pause' })
    expect(heard(m, { type: 'desk/resume' })).toEqual(['block'])
    m.w.wait(MIN)
    m.w.do({ type: 'desk/pause' })
    expect(heard(m, { type: 'desk/resume' })).toEqual([])
  })

  it('says nothing of another computer taking the desk, nor of an act made for that one', () => {
    const { w, alpha, beta } = mac()
    const pc = by(w.s, 'pc', w.now + 1, { type: 'desk/select', entryId: beta })
    expect(types(w.do({ type: 'sync/replace', state: pc, agent: 'Claude' }))).toEqual([])
    expect(w.s.desk).toMatchObject({ status: 'paused', device: { id: 'pc' } })
    expect(types(w.do({ type: 'sync/replace', state: as(pc, 'pc', w.now + 2, { type: 'desk/select', entryId: alpha }), agent: 'Claude' }))).toEqual([])
    // Asked of an agent for this computer again, it is this one's desk that moves.
    const back = as(w.s, 'mac', w.now + 3, { type: 'desk/select', entryId: beta })
    expect(w.do({ type: 'sync/replace', state: back, agent: 'Claude' }).state.desk).toMatchObject({ status: 'running', heldAt: null, device: { id: 'mac' } })
  })
})

describe('the clerk arranging', () => {
  it('applies the commands it may, refuses the rest, and cannot reach a user event', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a ~30' })
    w.do({ type: 'entry/capture', text: 'dance: b ~30' })
    const [a, b] = [w.entry('a'), w.entry('b')]
    w.do({ type: 'calendar/event-add', title: 'Dentist', start: w.now + 60 * MIN, end: w.now + 120 * MIN })
    const dentist = w.s.calendar.events[0]
    const r = w.do({ type: 'schedule/apply', log: 'clerk: arranged per request', commands: [
      { op: 'estimate', entryId: a.id, minutes: 90 },
      { op: 'due', entryId: b.id, at: w.now + 5 * 60 * MIN },
      { op: 'rush', entryId: b.id, on: true },
      { op: 'order', entryId: b.id, place: 'first' },
      { op: 'place', entryId: a.id, start: w.now + 70 * MIN, minutes: 30 },
      { op: 'place', entryId: a.id, start: w.now + 3 * 60 * MIN, minutes: 30 },
      { op: 'block', title: 'Dance, by request', start: w.now + 4 * 60 * MIN, minutes: 60 },
      { op: 'estimate', entryId: 'nope', minutes: 30 },
      { op: 'notBefore', entryId: a.id, at: w.now - 10 * 60 * MIN },
    ] })
    expect(r.state.entries.find((e) => e.id === a.id)?.estimateMin).toBe(90)
    expect(w.entry('b').due).toBe(w.now + 5 * 60 * MIN)
    expect(w.entry('b').rush).toBe(true)
    expect(w.entry('b').order).toBe(0)
    const pins = w.s.calendar.events.filter((e) => e.origin === 'clerk')
    expect(pins.map((p) => [p.entryId, p.start])).toEqual([[a.id, w.now + 3 * 60 * MIN], [null, w.now + 4 * 60 * MIN]])
    expect(w.s.calendar.events.find((e) => e.id === dentist.id)).toEqual(dentist)
    expect(w.s.clerkLog[w.s.clerkLog.length - 1].text).toBe('clerk: arranged per request, 3 refused')
    w.do({ type: 'schedule/apply', log: 'clerk: let the planner place a', commands: [{ op: 'unplace', entryId: a.id }] })
    expect(w.s.calendar.events.filter((e) => e.origin === 'clerk' && e.entryId === a.id)).toEqual([])
    expect(w.s.calendar.events.find((e) => e.id === dentist.id)).toEqual(dentist)
  })
})

describe('a ledger that does not pay', () => {
  it('grows and counts tomatoes, mints no coin on ledger time or at the harvest, and still charges nothing', () => {
    const w = world()
    w.do({ type: 'ledger/create', name: 'Professional Work', code: 'PRO', criterion: 'Hours someone pays for.', glyph: 'book', pays: false, theme: 'slate' })
    const pro = w.ledger('PRO')
    expect(pro.pays).toBe(false)
    expect(pro.theme).toBe('slate')
    // Ledger time: a tomato ripens, the record carries no coin.
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: pro.id })
    w.wait(25 * MIN + 1000)
    expect(balance(w.s)).toBe(0)
    expect(w.s.tokens).toHaveLength(1)
    expect(w.s.tokens[0].amount).toBe(0)
    expect(dayStats(w.s, new Date(T0).setHours(0, 0, 0, 0), w.now).tomatoes).toBe(1)
    w.do({ type: 'desk/standDown' })
    // An entry there: the crop is counted, not paid.
    w.do({ type: 'entry/capture', text: 'pro: the Tuesday shift' })
    const shift = w.entry('the Tuesday shift')
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: shift.id })
    w.wait(25 * MIN + 1000)
    expect(w.entry('the Tuesday shift').tomatoes).toBe(1)
    const r = w.do({ type: 'entry/complete', id: shift.id })
    const harvest = r.events.find((e) => e.type === 'harvest')
    expect(harvest && harvest.type === 'harvest' ? harvest.tokens : -1).toBe(0)
    expect(balance(w.s)).toBe(0)
    expect(dayStats(w.s, new Date(T0).setHours(0, 0, 0, 0), w.now).tomatoes).toBe(2)
    // Turned back on, the same ledger pays again.
    w.do({ type: 'ledger/update', id: pro.id, patch: { pays: true, theme: 'teal' } })
    expect(w.ledger('PRO').pays).toBe(true)
    expect(w.ledger('PRO').theme).toBe('teal')
  })

  it('a harvest counts every tomato in the day, not one per entry', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(2 * 30 * MIN + 1000)
    w.do({ type: 'entry/complete', id: w.entry('a').id })
    const today = dayStats(w.s, new Date(T0).setHours(0, 0, 0, 0), w.now)
    expect(today.tomatoes).toBe(2)
    expect(today.tokens).toBe(2)
  })
})

describe('the quick drawer', () => {
  it('keeps notes and a checklist under an entry, and edits a rule under a leisure item', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    const a = w.entry('a')
    w.do({ type: 'entry/note', id: a.id, text: '  call before noon  ' })
    w.do({ type: 'entry/subtask-add', id: a.id, text: 'find the lease' })
    w.do({ type: 'entry/subtask-add', id: a.id, text: 'draft the letter' })
    const first = w.entry('a').subtasks![0]
    w.do({ type: 'entry/subtask-toggle', id: a.id, subId: first.id })
    w.do({ type: 'entry/subtask-edit', id: a.id, subId: first.id, text: 'find the lease (box 2)' })
    expect(w.entry('a').notes).toBe('call before noon')
    expect(w.entry('a').subtasks!.map((t) => [t.text, t.done])).toEqual([['find the lease (box 2)', true], ['draft the letter', false]])
    w.do({ type: 'entry/subtask-delete', id: a.id, subId: first.id })
    expect(w.entry('a').subtasks).toHaveLength(1)
    w.do({ type: 'entry/note', id: a.id, text: '   ' })
    expect(w.entry('a').notes).toBeUndefined()
    w.do({ type: 'leisure/add', title: 'twitch stream' })
    const it = w.s.leisure[0]
    w.do({ type: 'entry/cue-add', id: it.id, text: 'one game' })
    w.do({ type: 'entry/cue-edit', id: it.id, index: 0, text: 'one game, then the desk' })
    expect(w.s.leisure[0].cues).toEqual(['one game, then the desk'])
    expect(DEFAULT_HOTKEYS.drawer).toBe('Alt+Shift+R')
  })
})

describe('team settings', () => {
  it('keeps the sweatshop through an update and a load, and makes an unknown mode balanced', () => {
    const w = world()
    for (const auto of ['balanced', 'wolf', 'sweatshop', 'unknown', null, 1]) {
      const team = { ...w.s.settings.team, auto: auto as typeof w.s.settings.team.auto }
      const want = auto === 'wolf' || auto === 'sweatshop' ? auto : 'balanced'
      w.do({ type: 'settings/update', patch: { team } })
      expect.soft(w.s.settings.team.auto, `update ${auto}`).toBe(want)
      const saved = JSON.parse(JSON.stringify(w.s))
      saved.settings.team.auto = auto
      expect.soft(migrate(saved)!.settings.team.auto, `load ${auto}`).toBe(want)
    }
  })
})

describe('text size', () => {
  it('is per area, clamped, and stays with the machine', () => {
    const w = world()
    w.do({ type: 'settings/update', patch: { text: { pet: 1.3, deck: 9, plus: 0.1 } } })
    expect(w.s.settings.text).toEqual({ pet: 1.3, deck: 1.6, plus: 0.8 })
    expect(DEVICE_SETTINGS).toContain('text')
  })
})

describe('format', () => {
  it('formats clocks', () => {
    expect(clock(25 * MIN)).toBe('25:00')
    expect(clock(1)).toBe('00:01')
    expect(clock(62 * MIN)).toBe('1:02:00')
  })
})

describe('sync', () => {
  it('a synced state replaces entries and ledgers but keeps this machine\'s own settings', () => {
    const w = world()
    w.do({ type: 'settings/update', patch: { hotkeys: { ...w.s.settings.hotkeys, plus: 'Ctrl+Alt+T' }, hudScale: 1.3, focusMin: 30 } })
    const other = structuredClone(w.s)
    other.entries = [{ ...other.entries[0] ?? { id: 'x', title: 'from the other machine', ledgerId: null, estimateMin: null, createdAt: T0, doneAt: null, order: 0 }, title: 'from the other machine' } as never]
    other.settings = { ...other.settings, hotkeys: { ...other.settings.hotkeys, plus: 'Alt+T' }, hudScale: 0.8, focusMin: 50 }
    w.do({ type: 'sync/replace', state: other })
    expect(w.s.entries.map((e) => e.title)).toEqual(['from the other machine'])
    expect(w.s.settings.hotkeys.plus).toBe('Ctrl+Alt+T')
    expect(w.s.settings.hudScale).toBe(1.3)
    expect(w.s.settings.focusMin).toBe(50)
  })

  it.each(['sync/replace', 'sync/merge'] as const)('an order for this computer changes its own settings once, on %s', (type) => {
    const w = world()
    const take = (state: unknown) => w.do(type === 'sync/merge' ? { type, state, syncedAt: null } : { type, state })
    const ctx = (n: string) => ({ now: w.now, newId: () => n, random: () => 0.5, device: 'server' })
    const self = 'here'
    const order = (from: MayorlyState, n: string, device: string | null, patch: object) => reduce(from, { type: 'settings/order', device, patch }, ctx(n)).state
    let doc = order(structuredClone(w.s), 'o1', self, { sound: false, autoSwitch: { streamAd: false }, impact: { styles: { done: 'off' } }, focusMin: 90 })
    doc = order(doc, 'o2', 'another-computer', { gaming: true })
    expect(doc.settings.sound).toBe(true)
    take(doc)
    expect(w.s.settings.sound).toBe(false)
    expect(w.s.settings.autoSwitch).toMatchObject({ streamAd: false, streamDeath: true })
    expect(w.s.settings.impact.styles).toMatchObject({ done: 'off', switch: 'lightning' })
    // An order holds only a computer's own settings, and only for the computer it names.
    expect(w.s.settings.focusMin).toBe(25)
    expect(w.s.settings.gaming).toBe(false)
    // Turned back by hand, the same document arriving again leaves it alone; a new order is heard.
    w.do({ type: 'settings/update', patch: { sound: true } })
    take(doc)
    expect(w.s.settings.sound).toBe(true)
    take(order(doc, 'o3', null, { hudScale: 1.2 }))
    expect(w.s.settings).toMatchObject({ hudScale: 1.2, sound: true })
  })

  it('an eye break in use goes on going black over the update that can only tell; one that was off begins with that', () => {
    const { tell: _, ...old } = DEFAULT_SETTINGS.eyes
    const later = (eyes: object) => migrate({ ...JSON.parse(JSON.stringify(world().s)), settings: { eyes } })!.settings.eyes.tell
    expect([later({ ...old, on: true, force: true }), later(old), later({ ...old, on: true, tell: true }), DEFAULT_SETTINGS.eyes.tell]).toEqual([false, true, true, true])
  })

  it("a setting younger than another device's app stays where it was set, once that device updates too", () => {
    const w = world()
    const on = { ...w.s.settings.eyes, on: true }
    w.do({ type: 'settings/update', patch: { eyes: on } })
    expect(ownSettings(w.s, 'here')).toBe(w.s)
    // An app from before the eye break takes the document with a setting it does not know, and its update finds it.
    const updated = migrate(JSON.parse(JSON.stringify(w.s)))!
    const pc = ownSettings(updated, 'pc')
    expect([updated.settings.eyes.on, pc.settings.eyes]).toEqual([true, DEFAULT_SETTINGS.eyes])
    // Turned on there, by hand or by an order, it stays through a sync and the next launch.
    const ctx = (device: string) => ({ now: w.now, newId: () => 'o', random: () => 0.5, device })
    const byHand = reduce(pc, { type: 'settings/update', patch: { eyes: on } }, ctx('pc')).state
    const ordered = reduce(pc, { type: 'sync/replace', state: reduce(w.s, { type: 'settings/order', device: 'pc', patch: { eyes: { on: true } } }, ctx('server')).state }, ctx('pc')).state
    for (const s of [byHand, ordered]) {
      const synced = reduce(s, { type: 'sync/replace', state: { ...w.s, settings: { ...w.s.settings, eyes: DEFAULT_SETTINGS.eyes } } }, ctx('pc')).state
      expect(ownSettings(migrate(JSON.parse(JSON.stringify(synced)))!, 'pc').settings.eyes.on).toBe(true)
    }
    for (const k of YOUNG_SETTINGS) expect(DEVICE_SETTINGS).toContain(k)
  })

  it('a desk running on the other machine arrives paused', () => {
    const w = world()
    const other = structuredClone(w.s)
    const r = reduce(other, { type: 'desk/deploy', mode: 'pomodoro', ledgerId: other.ledgers[0].id }, { now: T0, newId: () => 'o1', random: () => 0.5, device: 'here' })
    expect(r.state.desk.status).toBe('running')
    w.do({ type: 'sync/replace', state: r.state })
    expect(w.s.desk.status).toBe('paused')
  })

  it('garbage from the server is ignored', () => {
    const w = world()
    const before = w.s
    w.do({ type: 'sync/replace', state: { nope: true } })
    expect(w.s).toBe(before)
  })
})

describe('the AI clerk', () => {
  it('a filing that names a real ledger is used as given', () => {
    const w = world()
    const dnc = w.ledger('DNC')
    w.do({ type: 'entry/capture', text: 'practice the footwork combo for 20', filing: { title: 'practice the footwork combo', ledgerId: dnc.id, estimateMin: 20, log: "filed 'practice the footwork combo' -> DNC (clerk, test)" } })
    const e = w.entry('practice the footwork combo')
    expect(e.ledgerId).toBe(dnc.id)
    expect(e.estimateMin).toBe(20)
    expect(w.s.clerkLog.at(-1)?.text).toContain('clerk, test')
  })

  it('a filing that names a ledger that does not exist falls back to the prefix clerk', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: reply to the landlord', filing: { title: 'reply to the landlord', ledgerId: 'nope', estimateMin: null, log: 'bad' } })
    expect(w.entry('reply to the landlord').ledgerId).toBe(w.ledger('LGL').id)
  })
})

describe('the clerk and the calendar', () => {
  const HOUR = 3_600_000
  it('a line at a set time goes on the calendar as an event of yours, never into a ledger', () => {
    const w = world()
    const entries = w.s.entries.length
    const start = T0 + 26 * HOUR
    w.do({ type: 'entry/capture', text: 'dentist tomorrow at 3', filing: { title: 'Dentist', ledgerId: null, estimateMin: null, log: "calendar 'Dentist' (clerk, test)", model: 'test', event: { start, end: start + HOUR } } })
    expect(w.s.entries.length).toBe(entries)
    expect(w.s.calendar.events).toEqual([expect.objectContaining({ title: 'Dentist', origin: 'user', entryId: null, start, end: start + HOUR })])
    expect(w.s.clerkLog.at(-1)?.text).toContain("calendar 'Dentist'")
  })

  it('an event with no sensible span is filed as the line, by its prefix', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: call the notary', filing: { title: 'call the notary', ledgerId: null, estimateMin: null, log: 'x', event: { start: T0 + HOUR, end: T0 } } })
    expect(w.s.calendar.events).toEqual([])
    expect(w.entry('call the notary').ledgerId).toBe(w.ledger('LGL').id)
  })

  it('a tray line read as an event becomes one, and waits in the trash as the task', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'haircut friday 10am' })
    const e = w.entry('haircut')
    const start = T0 + 72 * HOUR
    w.do({ type: 'entry/toEvent', id: e.id, start, end: start + HOUR / 2, log: "calendar 'haircut friday 10am' (clerk, test, from the tray)" })
    expect(w.s.entries.some((x) => x.id === e.id)).toBe(false)
    expect(w.s.trash.map((t) => t.id)).toEqual([e.id])
    expect(w.s.calendar.events).toEqual([expect.objectContaining({ title: 'haircut', origin: 'user', start, end: start + HOUR / 2 })])
    w.do({ type: 'entry/restore', id: e.id })
    expect(w.entry('haircut').ledgerId).toBeNull()
  })

  it('a line on the desk, worked on or cleared stays a task', () => {
    const w = world()
    const start = T0 + 72 * HOUR
    w.do({ type: 'entry/capture', text: 'call the bank at 4', start: true })
    const onDesk = w.entry('call the bank')
    w.do({ type: 'entry/toEvent', id: onDesk.id, start, end: start + HOUR })
    w.wait(60_000)
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'entry/toEvent', id: onDesk.id, start, end: start + HOUR })
    expect(w.s.entries.some((x) => x.id === onDesk.id)).toBe(true)
    w.do({ type: 'entry/capture', text: 'pick up the suit' })
    const done = w.entry('pick up the suit')
    w.do({ type: 'entry/complete', id: done.id })
    w.do({ type: 'entry/toEvent', id: done.id, start, end: start + HOUR })
    expect(w.s.entries.some((x) => x.id === done.id)).toBe(true)
    expect(w.s.calendar.events).toEqual([])
  })
})

describe('the tray sweep', () => {
  it('entry/file moves a tray entry into a ledger and logs it', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'apply for 10 jobs' })
    const e = w.entry('apply for 10 jobs')
    expect(e.ledgerId).toBeNull()
    w.do({ type: 'entry/file', id: e.id, ledgerId: w.ledger('CAR').id, estimateMin: 90, log: "filed 'apply for 10 jobs' -> CAR (clerk, test)" })
    expect(w.entry('apply for 10 jobs').ledgerId).toBe(w.ledger('CAR').id)
    expect(w.entry('apply for 10 jobs').estimateMin).toBe(90)
    expect(w.s.clerkLog.at(-1)?.text).toContain('-> CAR')
  })

  it('entry/file ignores unknown ledgers and cleared entries', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'book a haircut' })
    const e = w.entry('book a haircut')
    w.do({ type: 'entry/file', id: e.id, ledgerId: 'nope', estimateMin: null, log: 'x' })
    expect(w.entry('book a haircut').ledgerId).toBeNull()
  })
})

describe('house rules', () => {
  it('moving an entry the clerk filed teaches a rule naming both ledgers', () => {
    const w = world()
    const car = w.ledger('CAR'), dnc = w.ledger('DNC')
    w.do({ type: 'entry/capture', text: 'battle prep drills', filing: { title: 'battle prep drills', ledgerId: car.id, estimateMin: null, log: 'x', model: 'test' } })
    const e = w.entry('battle prep drills')
    expect(e.clerkFiled?.ledgerId).toBe(car.id)
    w.do({ type: 'entry/update', id: e.id, patch: { ledgerId: dnc.id } })
    expect(w.s.houseRules).toHaveLength(1)
    expect(w.s.houseRules[0].text).toBe('Entries like "battle prep drills" go to Dance, not Career.')
    expect(w.entry('battle prep drills').clerkFiled).toBeUndefined()
    // Moving it again some time later is the user's own business, not a correction of the clerk.
    w.wait(10 * 60_000)
    w.do({ type: 'entry/update', id: e.id, patch: { ledgerId: car.id } })
    expect(w.s.houseRules).toHaveLength(1)
  })

  it('an entry filed by prefix teaches nothing when moved', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'career: tailor resume' })
    w.do({ type: 'entry/update', id: w.entry('tailor resume').id, patch: { ledgerId: w.ledger('LGL').id } })
    expect(w.s.houseRules).toHaveLength(0)
  })

  it('rules can be written, edited and removed by hand', () => {
    const w = world()
    w.do({ type: 'rule/add', text: 'Anything about visas is Legal.' })
    const id = w.s.houseRules[0].id
    w.do({ type: 'rule/update', id, text: 'Anything about visas or forms is Legal.' })
    expect(w.s.houseRules[0].text).toContain('forms')
    w.do({ type: 'rule/delete', id })
    expect(w.s.houseRules).toHaveLength(0)
  })
})

describe('an unsure clerk', () => {
  it('keeps its guess and its doubt until the user moves or confirms the entry', () => {
    const w = world()
    const car = w.ledger('CAR')
    w.do({ type: 'entry/capture', text: 'oct 26 on page', filing: { title: 'oct 26 on page', ledgerId: car.id, estimateMin: null, log: 'x', model: 'test', confidence: 'unsure' } })
    const e = w.entry('oct 26 on page')
    expect(e.ledgerId).toBe(car.id)
    expect(e.clerkFiled?.confidence).toBe('unsure')
    w.do({ type: 'entry/confirm', id: e.id })
    expect(w.entry('oct 26 on page').clerkFiled?.confidence).toBe('sure')
    expect(w.s.houseRules).toHaveLength(0)
  })
})

describe('explaining to the clerk', () => {
  it('a move raises the question and the answer lands in the learned rule', () => {
    const w = world()
    const car = w.ledger('CAR'), dnc = w.ledger('DNC')
    w.do({ type: 'entry/capture', text: 'on page sprint review', filing: { title: 'on page sprint review', ledgerId: dnc.id, estimateMin: null, log: 'x', model: 'test' } })
    const e = w.entry('on page sprint review')
    const r = w.do({ type: 'entry/update', id: e.id, patch: { ledgerId: car.id } })
    const q = r.events.find((x) => x.type === 'clerk-wonders')
    expect(q && q.type === 'clerk-wonders' && q.reason).toBe('moved')
    w.do({ type: 'rule/explain', entryId: e.id, ruleId: q && q.type === 'clerk-wonders' ? q.ruleId : null, text: 'On Page is the company I work for.' })
    expect(w.s.houseRules[0].text).toBe('Entries like "on page sprint review" go to Career, not Dance. On Page is the company I work for.')
  })

  it('a confirmation with an answer writes a new rule', () => {
    const w = world()
    const lgl = w.ledger('LGL')
    w.do({ type: 'entry/capture', text: 'oct 26 on page', filing: { title: 'oct 26 on page', ledgerId: lgl.id, estimateMin: null, log: 'x', model: 'test', confidence: 'unsure' } })
    const e = w.entry('oct 26 on page')
    const r = w.do({ type: 'entry/confirm', id: e.id })
    expect(r.events.some((x) => x.type === 'clerk-wonders' && x.reason === 'confirmed')).toBe(true)
    w.do({ type: 'rule/explain', entryId: e.id, ruleId: null, text: 'the contract deadline' })
    expect(w.s.houseRules[0].text).toBe('"oct 26 on page" belongs in Legal: the contract deadline')
  })
})

describe('the couch', () => {
  function rich() {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(3 * 25 * MIN + 10 * MIN + 5000)
    w.do({ type: 'desk/standDown' })
    return w
  }

  it('a completed leisure block costs one token, rests are free, a block left early is free, nothing is earned', () => {
    const w = rich()
    const before = balance(w.s)
    expect(before).toBe(3)
    w.do({ type: 'leisure/add', title: 'civilization 6' })
    const civ = w.s.leisure[0]
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: civ.id })
    expect(w.s.desk.block?.kind).toBe('leisure')
    expect(w.s.desk.block?.durationMs).toBe(25 * MIN)
    // Nothing is taken until the block completes.
    expect(balance(w.s)).toBe(before)
    w.wait(25 * MIN + 1000)
    expect(w.s.desk.block?.kind).toBe('rest')
    expect(balance(w.s)).toBe(before - 1)
    // The HUD hears it, to show the coin going.
    expect(w.events.filter((e) => e.type === 'spend')).toEqual([expect.objectContaining({ type: 'spend', tokens: 1, leisureId: civ.id })])
    w.wait(5 * MIN + 1000)
    expect(w.s.desk.block?.kind).toBe('leisure')
    expect(balance(w.s)).toBe(before - 1)
    const tomatoes = w.s.tokens.filter((t) => t.reason === 'tomato').length
    w.do({ type: 'desk/standDown' })
    expect(w.s.tokens.filter((t) => t.reason === 'tomato').length).toBe(tomatoes)
    // A block left early costs nothing.
    expect(balance(w.s)).toBe(before - 1)
    expect(w.s.desk.status).toBe('idle')
  })

  it('the market sells an action at your price, at once, never on credit, and a purchase can be undone for a while', () => {
    const w = rich()
    const before = balance(w.s)
    expect(before).toBe(3)
    w.do({ type: 'market/add', title: '  Empower the next game  ', price: 2, note: 'after a LeetCode solved in time' })
    w.do({ type: 'market/add', title: 'A night off', price: 10 })
    w.do({ type: 'market/add', title: 'free lunch', price: 0 })
    w.do({ type: 'market/add', title: '   ', price: 4 })
    expect(marketList(w.s).map((m) => [m.title, m.price])).toEqual([['Empower the next game', 2], ['A night off', 10]])
    const game = marketList(w.s)[0]
    const night = marketList(w.s)[1]
    // Bought at once: the coins go, the HUD hears it.
    w.do({ type: 'market/buy', id: game.id })
    expect(balance(w.s)).toBe(before - 2)
    expect(w.events.filter((e) => e.type === 'spend').at(-1)).toMatchObject({ type: 'spend', tokens: 2, marketId: game.id })
    expect(marketBought(w.s, game.id)).toMatchObject({ count: 1 })
    // Never on credit.
    w.do({ type: 'market/buy', id: night.id })
    w.do({ type: 'market/buy', id: game.id })
    expect(balance(w.s)).toBe(before - 2)
    // Undone once, within the time; the coin log only grows.
    const tx = purchases(w.s)[0]
    w.do({ type: 'market/undo', txId: tx.id })
    w.do({ type: 'market/undo', txId: tx.id })
    expect(balance(w.s)).toBe(before)
    expect(w.events.filter((e) => e.type === 'refund')).toEqual([expect.objectContaining({ tokens: 2, marketId: game.id })])
    expect(purchases(w.s)[0]).toMatchObject({ title: 'Empower the next game', refunded: true })
    expect(marketBought(w.s, game.id).count).toBe(0)
    w.do({ type: 'market/buy', id: game.id })
    w.wait(MARKET_UNDO_MS + 1000)
    w.do({ type: 'market/undo', txId: purchases(w.s)[0].id })
    expect(balance(w.s)).toBe(before - 2)
    // A price is whole coins, 1 to 999; a removed item keeps its purchases' titles.
    w.do({ type: 'market/update', id: night.id, patch: { price: 4.4, note: '' } })
    expect(w.s.market.find((m) => m.id === night.id)).toMatchObject({ price: 4 })
    w.do({ type: 'market/update', id: night.id, patch: { price: 5000 } })
    expect(w.s.market.find((m) => m.id === night.id)?.price).toBe(999)
    // A purchase keeps the title it was bought under; a removed item keeps its purchases and comes back.
    w.do({ type: 'market/update', id: game.id, patch: { title: 'Empower the next ranked game' } })
    expect(purchases(w.s)[0].title).toBe('Empower the next game')
    w.do({ type: 'market/delete', id: game.id })
    expect(marketList(w.s).map((m) => m.title)).toEqual(['A night off'])
    expect(purchases(w.s)[0].title).toBe('Empower the next game')
    w.do({ type: 'market/restore', id: game.id })
    expect(marketList(w.s).map((m) => m.title)).toEqual(['Empower the next ranked game', 'A night off'])
  })

  it('undoes several purchases together: a refund each, one coin flight for the sum', () => {
    const w = rich()
    const b0 = balance(w.s)
    w.do({ type: 'market/add', title: 'Gum', price: 1 })
    const gum = marketList(w.s)[0]
    w.do({ type: 'market/buy', id: gum.id })
    w.do({ type: 'market/buy', id: gum.id })
    const two = purchases(w.s).filter((p) => !p.refunded).map((p) => p.id)
    expect(two).toHaveLength(2)
    w.do({ type: 'market/undo', txIds: two })
    expect(balance(w.s)).toBe(b0)
    expect(w.events.filter((e) => e.type === 'refund')).toEqual([expect.objectContaining({ tokens: 2 })])
    expect(purchases(w.s).every((p) => p.refunded)).toBe(true)
  })

  it('the market comes through an older save and a merge', () => {
    const w = rich()
    const old = structuredClone(w.s) as unknown as Record<string, unknown>
    delete old.market
    w.do({ type: 'sync/replace', state: old as never })
    expect(w.s.market).toEqual([])
    const here = structuredClone(w.s)
    w.do({ type: 'market/add', title: 'A night off', price: 10 })
    const mine = w.s
    expect(mergeStates(mine, here, here.tokens.at(-1)?.at ?? 0).market.map((m) => m.title)).toEqual(['A night off'])
  })

  it('the couch ends on its own when the tokens run out', () => {
    const w = rich()
    w.do({ type: 'leisure/add', title: 'young sheldon' })
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: w.s.leisure[0].id })
    w.wait(3 * 25 * MIN + 2 * 5 * MIN + 15 * MIN + 5000)
    expect(balance(w.s)).toBe(0)
    expect(w.s.desk.status).toBe('idle')
  })

  it('cannot be started with no tokens', () => {
    const w = world()
    w.do({ type: 'leisure/add', title: 'slay the spire 2' })
    const r = w.do({ type: 'desk/deploy', mode: 'couch', leisureId: w.s.leisure[0].id })
    expect(w.s.desk.status).toBe('idle')
    expect(r.events.some((e) => e.type === 'notice' && e.text.startsWith('No coins'))).toBe(true)
  })

  it('the clerk sends entertainment to the couch list, not the flow', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'play civilization 6', filing: { title: 'play civilization 6', ledgerId: null, estimateMin: null, log: 'x', model: 'test', leisure: true } })
    expect(w.s.entries.map((e) => e.title)).not.toContain('play civilization 6')
    expect(w.s.leisure.map((x) => x.title)).toContain('play civilization 6')
    w.do({ type: 'entry/capture', text: 'stream watch 2026' })
    const e = w.entry('stream watch 2026')
    w.do({ type: 'entry/toLeisure', id: e.id })
    expect(w.s.entries.some((x) => x.id === e.id)).toBe(false)
    expect(w.s.leisure.map((x) => x.title)).toContain('stream watch 2026')
  })
})

describe('the quick switch', () => {
  it('parks the task behind a rest, never the rest timer', () => {
    const w = world()
    for (const title of ['a', 'b']) w.do({ type: 'entry/capture', text: `legal: ${title}` })
    const a = w.entry('a').id, b = w.entry('b').id
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a })
    w.wait(26 * MIN)
    expect(w.s.desk.block?.kind).toBe('rest')
    w.do({ type: 'desk/select', entryId: b })
    expect(w.s.desk.holster?.block).toMatchObject({ kind: 'focus', entryId: a })
    expect(switchTarget(w.s)).toBe('a')
    w.wait(2 * MIN)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: a })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(25 * MIN)
    expect(w.entry('a').tomatoes).toBe(1)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.entryId).toBe(b)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(23 * MIN)
  })

  it('switches out of a rest to the previous real task in the same sitting', () => {
    const w = world()
    for (const title of ['a', 'b']) w.do({ type: 'entry/capture', text: `legal: ${title}` })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.do({ type: 'desk/swap', entryId: w.entry('b').id })
    w.wait(26 * MIN)
    expect(switchTarget(w.s)).toBe('a')
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: w.entry('a').id })
    expect(switchTarget(w.s)).toBe('b')
    expect(w.s.desk.status).toBe('running')
    expect(w.s.sittings).toHaveLength(1)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(25 * MIN)
  })

  it('returns to the last task from a rest when there is no other task', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(25 * MIN)
    expect(switchTarget(w.s)).toBe('a')
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: w.entry('a').id })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(25 * MIN)
  })

  it('remembers the last superset slot rather than the upcoming slot across a parked rest', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    w.wait(26 * MIN)
    w.do({ type: 'entry/capture', text: 'career: detour', start: true })
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.plan?.mode).toBe('superset')
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', ledgerId: w.ledger('LGL').id, slotIndex: 0 })
    expect(w.s.desk.plan?.step).toBe(0)
    expect(w.s.desk.plan?.focusCount).toBe(1)
    w.do({ type: 'desk/skip' })
    w.do({ type: 'desk/skip' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', ledgerId: w.ledger('DNC').id })
  })

  it('skips a couch rest without charging for it or replaying the completed leisure block', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(55 * MIN)
    w.do({ type: 'desk/standDown' })
    expect(balance(w.s)).toBe(2)
    w.do({ type: 'leisure/add', title: 'Stream watch' })
    const leisureId = w.s.leisure[0].id
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId })
    w.wait(26 * MIN)
    expect(balance(w.s)).toBe(1)
    w.do({ type: 'entry/capture', text: 'legal: a', start: true })
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'leisure', leisureId, round: 2 })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(25 * MIN)
    expect(balance(w.s)).toBe(1)
    w.wait(25 * MIN)
    expect(balance(w.s)).toBe(0)
    expect(new Set(w.s.tokens.filter(t => t.reason === 'leisure').map(t => t.id)).size).toBe(2)
  })

  it('clears a couch item: off the list, and back to the task it was swapped in from on the same clock', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(55 * MIN)
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'leisure/add', title: 'Arcane' })
    const leisureId = w.s.leisure[0].id
    w.do({ type: 'entry/capture', text: 'legal: a', start: true })
    w.wait(5 * MIN)
    w.do({ type: 'desk/select', leisureId })
    expect(w.s.desk.block).toMatchObject({ kind: 'leisure', leisureId })
    w.wait(5 * MIN)
    const r = w.do({ type: 'leisure/clear', id: leisureId })
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'cleared', entryId: null, leisureId, title: 'Arcane' }))
    expect(w.s.leisure[0].archivedAt).toBe(w.now)
    expect(w.s.desk.status).toBe('running')
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: w.entry('a').id })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(15 * MIN)
    // Nothing to swap back to: the item is gone.
    expect(w.s.desk.previous).toBeNull()
  })

  it('clears a couch item sat down on directly by standing up', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(55 * MIN)
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'leisure/add', title: 'Arcane' })
    const leisureId = w.s.leisure[0].id
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId })
    w.wait(5 * MIN)
    const r = w.do({ type: 'leisure/clear', id: leisureId })
    expect(r.events.map((e) => e.type)).toEqual(expect.arrayContaining(['cleared', 'sitting-end']))
    expect(w.s.desk.status).toBe('idle')
    expect(w.s.leisure[0].archivedAt).toBe(w.now)
  })

  it('clears a couch item that is not on the desk without touching the desk', () => {
    const w = world()
    w.do({ type: 'leisure/add', title: 'Arcane' })
    w.do({ type: 'entry/capture', text: 'legal: a', start: true })
    const before = structuredClone(w.s.desk)
    w.do({ type: 'leisure/clear', id: w.s.leisure[0].id })
    expect(w.s.desk).toEqual(before)
    expect(w.s.leisure[0].archivedAt).toBe(w.now)
    // A second clear does nothing.
    expect(w.do({ type: 'leisure/clear', id: w.s.leisure[0].id }).events).toEqual([])
    // Put back, it is as it was before.
    const { archivedAt, doneAt, ...rest } = w.s.leisure[0]
    expect([archivedAt, doneAt]).toEqual([w.now, w.now])
    w.do({ type: 'leisure/restore', id: rest.id })
    expect(w.s.leisure).toEqual([{ ...rest, archivedAt: null }])
    expect(w.s.desk).toEqual(before)
  })

  it('resolves a rest parked by an older build from its recorded task', () => {
    const w = world()
    for (const title of ['a', 'b']) w.do({ type: 'entry/capture', text: `legal: ${title}` })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(26 * MIN)
    const d = w.s.desk
    const oldHeld = { sittingId: d.sittingId!, plan: structuredClone(d.plan!), block: structuredClone(d.block!), bankMs: MIN }
    w.do({ type: 'desk/select', entryId: w.entry('b').id })
    w.s.desk.holster = oldHeld
    // JSON round-trip models a save loaded from before restTask existed.
    w.do({ type: 'sync/replace', state: JSON.parse(JSON.stringify(w.s)) })
    expect(switchTarget(w.s)).toBe('a')
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: w.entry('a').id })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(25 * MIN)
    expect(w.entry('a').tomatoes).toBe(1)
  })

  it('does not resurrect a cleared task behind a rest', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(25 * MIN)
    w.do({ type: 'entry/complete', id: w.entry('a').id })
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: null, ledgerId: w.ledger('LGL').id })
    expect(balance(w.s)).toBe(1)
  })

  it('does not start another leisure block from rest when the last coin was spent', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(25 * MIN)
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'leisure/add', title: 'Stream watch' })
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: w.s.leisure[0].id })
    w.wait(25 * MIN)
    expect(balance(w.s)).toBe(0)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.kind).toBe('rest')
    w.do({ type: 'entry/capture', text: 'legal: a', start: true })
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.entryId).toBe(w.entry('a').id)
    expect(balance(w.s)).toBe(0)
  })

  it('resumes the same task from its rest without parking a second copy', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    const id = w.entry('a').id
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: id })
    w.wait(25 * MIN)
    w.do({ type: 'desk/select', entryId: id })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: id })
    expect(w.s.sittings).toHaveLength(1)
    expect(w.s.desk.holster).toBeNull()
  })

  it('commits a final menu choice as one swap and resumes only that task', () => {
    const w = world()
    for (const title of ['a', 'b', 'c']) w.do({ type: 'entry/capture', text: `legal: ${title}` })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(2 * MIN)
    w.do({ type: 'desk/pause' })
    // b was only a menu preview. The engine receives c when the menu closes.
    w.do({ type: 'desk/select', entryId: w.entry('c').id })
    expect(w.s.desk.status).toBe('running')
    expect(w.s.desk.block?.entryId).toBe(w.entry('c').id)
    expect(switchTarget(w.s)).toBe('a')
    expect(blockView(w.s, w.now)?.remainingMs).toBe(23 * MIN)
    expect(w.s.segments.some(x => x.entryId === w.entry('b').id)).toBe(false)
  })

  it('starts a final menu choice from idle and refuses a choice cleared while browsing', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    const id = w.entry('a').id
    w.do({ type: 'desk/select', entryId: id })
    expect(w.s.desk.block?.entryId).toBe(id)
    expect(w.s.desk.status).toBe('running')
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'entry/complete', id })
    w.do({ type: 'desk/select', entryId: id })
    expect(w.s.desk.status).toBe('idle')
  })

  it('selecting the current leisure item keeps its timer and the previous task', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(25 * MIN)
    w.do({ type: 'desk/skip' })
    const workId = w.s.desk.sittingId
    w.do({ type: 'leisure/add', title: 'Stream watch' })
    const leisureId = w.s.leisure[0].id
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId })
    w.wait(3 * MIN)
    const sittingId = w.s.desk.sittingId
    w.do({ type: 'desk/pause' })
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId })
    expect(w.s.desk.sittingId).toBe(sittingId)
    expect(w.s.desk.status).toBe('running')
    expect(blockView(w.s, w.now)?.remainingMs).toBe(22 * MIN)
    expect(w.s.desk.holster?.sittingId).toBe(workId)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.kind).toBe('focus')
    expect(w.s.desk.sittingId).toBe(workId)
    expect(w.s.sittings.find(x => x.id === workId)?.endedAt).toBeNull()
  })

  it('selecting a parked task resumes its existing timer instead of starting another sitting', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'dance: b' })
    const a = w.entry('a').id, b = w.entry('b').id
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a })
    w.wait(4 * MIN)
    const sittingId = w.s.desk.sittingId
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: b })
    w.wait(2 * MIN)
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a })
    expect(w.s.desk.sittingId).toBe(sittingId)
    expect(w.s.sittings).toHaveLength(2)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(21 * MIN)
    expect(switchTarget(w.s)).toBe('b')
    expect(w.s.sittings.every(x => x.endedAt === null)).toBe(true)
  })

  it('selecting the current focus task preserves its timer and swap-back entry', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'dance: b' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(2 * MIN)
    w.do({ type: 'desk/swap', entryId: w.entry('b').id })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('b').id })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(23 * MIN)
    expect(switchTarget(w.s)).toBe('a')
    expect(w.s.sittings).toHaveLength(1)
  })

  it('does not switch to an older saved copy of the current task', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(2 * MIN)
    // Old builds could leave the same entry parked with a different clock.
    w.edit(({ desk: d }) => { d.holster = { sittingId: 'old-copy', plan: structuredClone(d.plan!), block: structuredClone(d.block!), bankMs: 10 * MIN } })
    expect(switchTarget(w.s)).toBeNull()
    const r = w.do({ type: 'desk/switch' })
    expect(r.events.some(e => e.type === 'switch')).toBe(false)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(23 * MIN)
  })

  it('parks the running session with its clock where it is and brings the other back where it was', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(3 * 25 * MIN + 2 * 5 * MIN + 15 * MIN + 5000)
    w.do({ type: 'desk/standDown' })
    expect(balance(w.s)).toBe(3)
    w.do({ type: 'entry/capture', text: 'career: read the book ~60' })
    const book = w.entry('read the book')
    w.do({ type: 'leisure/add', title: 'twitch stream' })
    const stream = w.s.leisure[0]
    // Reading first: 7 minutes in.
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: book.id })
    w.wait(7 * MIN)
    // On the couch: the reading session is parked at 7 minutes.
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: stream.id })
    expect(w.s.desk.block?.kind).toBe('leisure')
    expect(w.s.desk.holster?.block.entryId).toBe(book.id)
    expect(w.s.desk.holster?.bankMs).toBe(7 * MIN)
    expect(balance(w.s)).toBe(3)
    w.wait(3 * MIN)
    // Rookie dies: back to the book at 18 minutes left, the stream parked at 3 minutes in.
    const r = w.do({ type: 'desk/switch' })
    expect(r.events.some((e) => e.type === 'switch')).toBe(true)
    expect(w.s.desk.block?.entryId).toBe(book.id)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(18 * MIN)
    expect(w.s.desk.holster?.block.kind).toBe('leisure')
    expect(w.s.desk.holster?.bankMs).toBe(3 * MIN)
    w.wait(2 * MIN)
    // And back: the stream resumes at 22 minutes left, no second token taken.
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.kind).toBe('leisure')
    expect(blockView(w.s, w.now)?.remainingMs).toBe(22 * MIN)
    expect(balance(w.s)).toBe(3)
    expect(w.s.desk.holster?.bankMs).toBe(9 * MIN)
    // Getting up returns the parked book, paused where it was.
    w.do({ type: 'desk/standDown' })
    expect(w.s.desk.status).toBe('paused')
    expect(w.s.desk.block?.entryId).toBe(book.id)
    expect(w.s.desk.bankMs).toBe(9 * MIN)
    expect(w.s.desk.holster).toBeNull()
  })

  it('with nothing parked the switch only says so', () => {
    const w = world()
    const r = w.do({ type: 'desk/switch' })
    expect(r.events.some((e) => e.type === 'notice')).toBe(true)
  })

  it('with nothing parked, goes back to the entry before the last swap, and only the last two count', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'dance: b' })
    w.do({ type: 'entry/capture', text: 'career: c' })
    const [a, b, c] = [w.entry('a'), w.entry('b'), w.entry('c')]
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a.id })
    w.wait(2 * MIN)
    w.do({ type: 'desk/swap', entryId: b.id })
    w.wait(MIN)
    w.do({ type: 'desk/swap', entryId: c.id })
    expect(switchTarget(w.s)).toBe('b')
    // a dropped out: the switch goes to b, then back to c, never to a, all in one sitting.
    const r = w.do({ type: 'desk/switch' })
    expect(r.events.some((e) => e.type === 'switch')).toBe(true)
    expect(w.s.desk.block?.entryId).toBe(b.id)
    expect(switchTarget(w.s)).toBe('c')
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.entryId).toBe(c.id)
    expect(w.s.sittings).toHaveLength(1)
    expect(w.s.desk.holster).toBeNull()
    expect(blockView(w.s, w.now)?.remainingMs).toBe(22 * MIN)
  })

  it('a swap after a redeploy beats the parked session: only the last two places count', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'dance: b' })
    const [a, b] = [w.entry('a'), w.entry('b')]
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('CAR').id })
    w.wait(4 * MIN)
    // Deploying on a parks the Career session: the switch would bring it back.
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a.id })
    expect(switchTarget(w.s)).toBe('Career')
    // A swap to b makes a the other half; Career is still parked but out of the switch.
    w.do({ type: 'desk/swap', entryId: b.id })
    expect(switchTarget(w.s)).toBe('a')
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.entryId).toBe(a.id)
    expect(w.s.desk.holster?.block.label).toBe('Career')
    // Standing down still returns the parked session, paused.
    w.do({ type: 'desk/standDown' })
    expect(w.s.desk.status).toBe('paused')
    expect(w.s.desk.block?.label).toBe('Career')
    expect(w.s.desk.bankMs).toBe(4 * MIN)
  })

  it('a cleared entry on the other side of the switch gives way to its ledger', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'dance: b' })
    const [a, b] = [w.entry('a'), w.entry('b')]
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a.id })
    w.do({ type: 'desk/swap', entryId: b.id })
    w.do({ type: 'entry/complete', id: a.id })
    expect(switchTarget(w.s)).toBe('Legal')
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block?.ledgerId).toBe(w.ledger('LGL').id)
    expect(w.s.desk.block?.entryId).toBe(null)
  })

  it('counts the tomatoes grown on an entry, the one ripening as a fraction', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    const a = w.entry('a')
    expect(entryTomatoes(w.s, a.id, w.now)).toBe(0)
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: a.id })
    w.wait(5 * MIN)
    expect(entryTomatoes(w.s, a.id, w.now)).toBeCloseTo(0.2, 5)
    w.wait(20 * MIN)
    expect(Math.floor(entryTomatoes(w.s, a.id, w.now))).toBe(1)
    expect(w.entry('a').tomatoes).toBe(1)
  })

  it('cues are plain words on a leisure item', () => {
    const w = world()
    w.do({ type: 'leisure/add', title: 'twitch stream' })
    const id = w.s.leisure[0].id
    w.do({ type: 'entry/cue-add', id, text: 'rookie dies in game' })
    w.do({ type: 'entry/cue-add', id, text: 'ad break' })
    expect(w.s.leisure[0].cues).toEqual(['rookie dies in game', 'ad break'])
    w.do({ type: 'entry/cue-delete', id, index: 0 })
    expect(w.s.leisure[0].cues).toEqual(['ad break'])
    w.do({ type: 'entry/cue-delete', id, index: 0 })
    expect(w.s.leisure[0].cues).toEqual([])
  })

  it('cues are plain words on a task too, and go with it to the couch list', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'leetcode 2026' })
    const id = w.entry('leetcode 2026').id
    expect(w.entry('leetcode 2026').cues).toBeUndefined()
    w.do({ type: 'entry/cue-add', id, text: '  stuck 20 minutes: read the hint  ' })
    w.do({ type: 'entry/cue-add', id, text: '   ' })
    w.do({ type: 'entry/cue-add', id, text: 'two problems solved' })
    expect(w.entry('leetcode 2026').cues).toEqual(['stuck 20 minutes: read the hint', 'two problems solved'])
    w.do({ type: 'entry/cue-edit', id, index: 1, text: 'three problems solved' })
    w.do({ type: 'entry/cue-edit', id, index: 5, text: 'nothing there' })
    expect(w.entry('leetcode 2026').cues).toEqual(['stuck 20 minutes: read the hint', 'three problems solved'])
    w.do({ type: 'entry/cue-delete', id, index: 0 })
    expect(w.entry('leetcode 2026').cues).toEqual(['three problems solved'])
    w.do({ type: 'entry/toLeisure', id })
    expect(w.s.leisure.find((x) => x.title === 'leetcode 2026')?.cues).toEqual(['three problems solved'])
    w.do({ type: 'entry/capture', text: 'second' })
    const b = w.entry('second').id
    w.do({ type: 'entry/cue-add', id: b, text: 'one' })
    w.do({ type: 'entry/cue-delete', id: b, index: 0 })
    expect('cues' in w.entry('second')).toBe(false)
  })

  it('the switch hotkey exists on an older save', () => {
    const w = world()
    const old = structuredClone(w.s) as unknown as { settings: { hotkeys: Record<string, string> }; leisure: unknown[] }
    delete old.settings.hotkeys.switch
    old.leisure = [{ id: 'l1', title: 'old item', createdAt: T0, archivedAt: null }]
    w.do({ type: 'sync/replace', state: old })
    expect(w.s.settings.hotkeys.switch).toBe('Alt+Q')
    expect(w.s.leisure[0].cues).toEqual([])
  })
})

describe('the harvest', () => {
  it('tomatoes grow on the entry and pay out when it is cleared', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'career: write the report' })
    const e = w.entry('write the report')
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })
    const r = (() => { w.wait(25 * MIN); return w.events.filter((x) => x.type === 'tomato') })()
    expect(r.at(-1)).toMatchObject({ tokens: 0, entryId: e.id })
    expect(balance(w.s)).toBe(0)
    expect(w.entry('write the report').tomatoes).toBe(1)
    w.wait(5 * MIN + 25 * MIN)
    expect(w.entry('write the report').tomatoes).toBe(2)
    const res = w.do({ type: 'entry/complete', id: e.id })
    expect(res.events.find((x) => x.type === 'harvest')).toMatchObject({ tomatoes: 2, tokens: 2 })
    expect(balance(w.s)).toBe(2)
    expect(w.entry('write the report').tomatoes).toBe(0)
    expect(w.s.tokens.at(-1)?.reason).toBe('harvest')
  })

  it('ledger time with no entry pays as it goes', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: w.ledger('DNC').id })
    w.wait(25 * MIN)
    expect(balance(w.s)).toBe(1)
  })

  it('a deleted entry forfeits its tomatoes', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: abandoned form' })
    const e = w.entry('abandoned form')
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })
    w.wait(25 * MIN)
    w.do({ type: 'entry/delete', id: e.id })
    expect(balance(w.s)).toBe(0)
  })

  it('an older save gets a tomato count on every entry', () => {
    const w = world()
    const old = structuredClone(w.s) as unknown as { entries: Record<string, unknown>[] }
    old.entries = [{ id: 'e1', title: 'old entry', ledgerId: null, estimateMin: null, order: 1, createdAt: T0, doneAt: null }]
    w.do({ type: 'sync/replace', state: old })
    expect(w.s.entries[0].tomatoes).toBe(0)
  })
})

describe('hotkeys', () => {
  it('defaults are distinct combos, so no key does two things', () => {
    const combos = Object.values(DEFAULT_HOTKEYS).filter(Boolean)
    expect(new Set(combos).size).toBe(combos.length)
    expect(DEFAULT_HOTKEYS.move).toBe('Alt+G')
  })

  it('every auto switch rule has a hotkey of its own; the AI prompt rule comes with Alt+Shift+Q, the rest wait for one', () => {
    expect(Object.keys(RULE_HOTKEY).sort()).toEqual(Object.keys(firstRunState(0, () => 'x').settings.autoSwitch).sort())
    expect(DEFAULT_HOTKEYS.ruleAiPrompt).toBe('Alt+Shift+Q')
    expect(Object.values(RULE_HOTKEY).filter((a) => DEFAULT_HOTKEYS[a])).toEqual(['ruleAiPrompt'])
  })

  it('an update gives a new hotkey its default only when the save does not already use that combo', () => {
    const save = (hotkeys: Record<string, string>) => {
      const old = JSON.parse(JSON.stringify(firstRunState(0, () => 'x')))
      old.settings.hotkeys = hotkeys
      return migrate(old)!.settings.hotkeys
    }
    // A save from before the rule keys: Alt+Shift+Q comes with the update.
    expect(save({ switch: 'Alt+Q', schedule: 'Alt+\\' })).toMatchObject({ ruleAiPrompt: 'Alt+Shift+Q', ruleStreamAd: '', schedule: 'Alt+\\', plus: 'Alt+T' })
    // A save that put something else on Alt+Shift+Q keeps it, and the rule waits for a key.
    expect(save({ capture: 'alt+shift+q' })).toMatchObject({ capture: 'alt+shift+q', ruleAiPrompt: '' })
    // A key you cleared stays cleared, and one you set stays set.
    expect(save({ ruleAiPrompt: '' }).ruleAiPrompt).toBe('')
    expect(save({ ruleStreamAd: 'Ctrl+Alt+A' }).ruleStreamAd).toBe('Ctrl+Alt+A')
  })
})

describe('keymap', () => {
  it('keys the user changed live in settings.keymap and travel with the account', () => {
    const w = world()
    w.do({ type: 'settings/update', patch: { keymap: { 'list.down': ['n', 'ArrowDown'] } } })
    expect(w.s.settings.keymap['list.down']).toEqual(['n', 'ArrowDown'])
    expect(w.s.settings.keymap['list.up']).toBeUndefined()
  })
})

describe('first run', () => {
  it('starts with an empty shelf and nothing in the flow', () => {
    const s = firstRunState(T0, () => 'x')
    expect(s.ledgers).toEqual([])
    expect(s.entries).toEqual([])
    expect(s.supersets).toEqual([])
  })
})

describe('the trash', () => {
  const DAY = 86_400_000
  it('a deleted entry waits in the trash with its time, and a restore brings it back with its tomatoes', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: draft the lease ~60' })
    const e = w.entry('draft the lease')
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })
    w.wait(26 * MIN)
    w.do({ type: 'desk/standDown' })
    expect(entryTomatoes(w.s, e.id, w.now)).toBeGreaterThanOrEqual(1)
    w.do({ type: 'entry/delete', id: e.id })
    expect(w.s.entries.some((x) => x.id === e.id)).toBe(false)
    expect(w.s.trash.map((t) => t.id)).toEqual([e.id])
    expect(w.s.trash[0].deletedAt).toBe(w.now)
    expect(w.s.calendar.blocks.some((b) => b.entryId === e.id)).toBe(false)
    w.do({ type: 'entry/restore', id: e.id })
    expect(w.s.trash).toEqual([])
    const back = w.entry('draft the lease')
    expect(back.ledgerId).toBe(e.ledgerId)
    // Later than the deletion whatever the clock says, since a merge goes by the later of the two.
    expect(back.restoredAt).toBe(w.now + 1)
    expect(entryTomatoes(w.s, back.id, w.now)).toBeGreaterThanOrEqual(1)
  })

  it('a restore lands in the tray when the ledger is gone, the trash drops and empties, and old items are purged', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'legal: b' })
    w.do({ type: 'entry/capture', text: 'legal: c' })
    const [a, b, c] = ['a', 'b', 'c'].map((t) => w.entry(t))
    w.do({ type: 'entry/delete', id: a.id })
    w.do({ type: 'entry/delete', id: b.id })
    w.do({ type: 'ledger/delete', id: a.ledgerId! })
    w.do({ type: 'entry/restore', id: a.id })
    expect(w.entry('a').ledgerId).toBeNull()
    w.do({ type: 'trash/drop', id: b.id })
    expect(w.s.trash).toEqual([])
    w.do({ type: 'entry/delete', id: c.id })
    const later = reduce(w.s, { type: 'entry/delete', id: w.entry('a').id }, { now: w.now + 31 * DAY, newId: () => 'x', random: () => 0.5, device: 'here' }).state
    expect(later.trash.map((t) => t.title)).toEqual(['a'])
    w.do({ type: 'trash/empty' })
    expect(w.s.trash).toEqual([])
  })

  it('a deletion elsewhere moves the entry to the trash here, and a restore after the last sync beats an older deletion', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: shared' })
    const e = w.entry('shared')
    const synced = w.now
    const here = w.s
    const there = reduce(here, { type: 'entry/delete', id: e.id }, { now: synced + 1000, newId: () => 'x', random: () => 0.5, device: 'here' }).state
    const merged = mergeStates(here, there, synced)
    expect(merged.entries.some((x) => x.id === e.id)).toBe(false)
    expect(merged.trash.map((t) => t.id)).toEqual([e.id])
    // Restored here after the deletion there: the restore is newer, so it is kept and the trash lets go.
    const restored = reduce(merged, { type: 'entry/restore', id: e.id }, { now: synced + 5000, newId: () => 'y', random: () => 0.5, device: 'here' }).state
    const again = mergeStates(restored, there, synced + 2000)
    expect(again.entries.some((x) => x.id === e.id)).toBe(true)
    expect(again.trash).toEqual([])
    // Deleted there after the restore here: the deletion is newer and wins.
    const deletedAgain = reduce(restored, { type: 'entry/delete', id: e.id }, { now: synced + 9000, newId: () => 'z', random: () => 0.5, device: 'here' }).state
    const third = mergeStates(restored, deletedAgain, synced + 2000)
    expect(third.entries.some((x) => x.id === e.id)).toBe(false)
    expect(third.trash.map((t) => t.id)).toEqual([e.id])
  })
})

describe('the active device', () => {
  // Two computers on one account. A person's action claims the desk first, as engine.act does.
  const two = () => {
    const mac = world(undefined, 'mac')
    const win = world(undefined, 'win')
    const act = (w: typeof mac, name: string, a: Action) => { w.do({ type: 'desk/claim', name }); w.do(a) }
    const wire = (w: typeof mac) => JSON.parse(JSON.stringify(w.s)) as unknown
    const focusMs = (w: typeof mac) => w.s.segments.filter((x) => x.kind === 'focus').reduce((n, x) => n + (x.end ?? w.now) - x.start, 0)
    act(mac, 'Mac', { type: 'settings/update', patch: { focusMin: 30 } })
    act(mac, 'Mac', { type: 'desk/deploy', mode: 'pomodoro', ledgerId: mac.s.ledgers[0].id })
    mac.wait(12 * MIN)
    win.wait(12 * MIN)
    // The other computer hears of it, holds it, and its copy goes back to the server.
    win.do({ type: 'sync/replace', state: wire(mac) })
    return { mac, win, act, wire, focusMs }
  }

  it('holds the desk on the other computer, and the active one ignores that copy', () => {
    const { mac, win, wire } = two()
    expect(win.s.desk).toMatchObject({ status: 'paused', device: { name: 'Mac' } })
    expect(blockView(win.s, win.now)?.remainingMs).toBe(18 * MIN)
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const r = reduce(mac.s, type === 'sync/merge' ? { type, state: wire(win), syncedAt: T0 } : { type, state: wire(win) }, { now: mac.now, newId: () => 'x', random: () => 0.5, device: 'mac' }).state
      expect(r.desk.status).toBe('running')
      expect(blockView(r, mac.now)?.remainingMs).toBe(18 * MIN)
      expect(r.segments.filter((x) => x.end === null)).toHaveLength(1)
    }
  })

  it('the active computer never takes an older copy of its own desk from the server', () => {
    // 2026-11-08: a rest ran out on the Mac, the desk moved to a focus block waiting to start,
    // and the next sync brought back the Mac's own push from mid-rest. Same claim on both, since
    // the clock advancing claims nothing; the tie went to the copy that was running.
    const mac = world(undefined, 'mac')
    const wire = () => JSON.parse(JSON.stringify(mac.s)) as unknown
    mac.do({ type: 'desk/claim', name: 'Mac' })
    mac.do({ type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartFocus: false, autoStartRest: true } })
    mac.do({ type: 'desk/claim', name: 'Mac' })
    mac.do({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: mac.s.ledgers[0].id })
    mac.wait(25 * MIN + 1000)
    expect(mac.s.desk.block?.kind).toBe('rest')
    mac.wait(2 * MIN)
    const midRest = wire()
    mac.wait(3 * MIN + 1000)
    expect(mac.s.desk).toMatchObject({ status: 'ready', block: { kind: 'focus' } })
    const before = mac.s.desk
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const r = reduce(mac.s, type === 'sync/merge' ? { type, state: midRest, syncedAt: T0 } : { type, state: midRest }, { now: mac.now, newId: () => 'x', random: () => 0.5, device: 'mac' }).state
      expect(r.desk).toEqual(before)
      expect(r.segments.filter((x) => x.kind === 'rest' && x.end === null)).toHaveLength(0)
    }
    // A copy of the same desk on another computer still takes the newer state from the server.
    const winCtx = { now: mac.now, newId: () => 'y', random: () => 0.5, device: 'win' }
    const held = reduce(world(undefined, 'win').s, { type: 'sync/replace', state: midRest }, winCtx).state
    expect(held.desk).toMatchObject({ status: 'paused', block: { kind: 'rest' } })
    const other = reduce(held, { type: 'sync/replace', state: wire() }, winCtx).state
    expect(other.desk).toMatchObject({ status: 'ready', block: { kind: 'focus' } })
  })

  it('anything a person does on the other computer takes it over, the clock carried on', () => {
    const { mac, win, act, wire, focusMs } = two()
    mac.wait(5 * MIN)
    win.wait(5 * MIN)
    act(win, 'PC', { type: 'entry/capture', text: 'a note, nothing to do with the desk' })
    expect(win.s.desk).toMatchObject({ status: 'running', device: { name: 'PC' }, heldAt: null })
    expect(blockView(win.s, win.now)?.remainingMs).toBe(13 * MIN)
    // The Mac, which kept running until it heard, ends its run at the takeover and holds.
    mac.wait(MIN)
    win.wait(MIN)
    mac.do({ type: 'sync/merge', state: wire(win), syncedAt: T0 })
    expect(mac.s.desk).toMatchObject({ status: 'paused', device: { name: 'PC' } })
    expect(focusMs(mac)).toBe(18 * MIN)
    // The PC hears back from the Mac and loses nothing either: one 18 minute run, on two computers.
    win.do({ type: 'sync/merge', state: wire(mac), syncedAt: T0 })
    expect(win.s.desk.status).toBe('running')
    expect(blockView(win.s, win.now)?.remainingMs).toBe(12 * MIN)
    expect(focusMs(win)).toBe(18 * MIN)
  })
})

describe('sync merge', () => {
  const ctx = { now: T0 + 60 * MIN, newId: () => `m${Math.random()}`, random: () => 0.5, device: 'here' }
  it('keeps work this machine did since its last sync and takes the server\'s version of what both have', () => {
    const a = world()
    a.do({ type: 'entry/capture', text: 'legal: shared one' })
    const synced = structuredClone(a.s)
    const syncedAt = a.now
    // This machine, after the sync: a new entry.
    a.wait(1000)
    a.do({ type: 'entry/capture', text: 'legal: only here, new' })
    const shared = a.entry('shared one')
    // The server, meanwhile: the shared one renamed by another machine, and one more entry.
    const server = structuredClone(synced)
    server.entries[0].title = 'shared one, renamed'
    server.entries.push({ ...server.entries[0], id: 'srv', title: 'from the other machine', createdAt: syncedAt + 1 })
    const r = reduce(a.s, { type: 'sync/merge', state: server, syncedAt }, ctx)
    const titles = r.state.entries.map((e) => e.title)
    expect(titles).toContain('shared one, renamed')
    expect(titles).toContain('from the other machine')
    expect(titles).toContain('only here, new')
    expect(r.state.entries.find((e) => e.id === shared.id)?.title).toBe('shared one, renamed')
  })
  it('drops an entry only this machine has when it is older than the last sync: it was deleted elsewhere', () => {
    const a = world()
    a.do({ type: 'entry/capture', text: 'legal: deleted on the other machine' })
    const server = structuredClone(a.s)
    server.entries = []
    const r = reduce(a.s, { type: 'sync/merge', state: server, syncedAt: a.now + 1 }, ctx)
    expect(r.state.entries).toEqual([])
  })
  it('unions sittings and coins, so no machine\'s desk time is lost', () => {
    const a = world()
    a.do({ type: 'desk/deploy', mode: 'pomodoro' })
    a.wait(25 * MIN + 1000)
    a.do({ type: 'desk/standDown' })
    const b = world(undefined, 'b')
    b.do({ type: 'desk/deploy', mode: 'pomodoro' })
    b.wait(50 * MIN + 1000)
    b.do({ type: 'desk/standDown' })
    const r = reduce(a.s, { type: 'sync/merge', state: b.s, syncedAt: null }, { ...ctx, now: b.now })
    expect(r.state.sittings.length).toBe(2)
    expect(balance(r.state)).toBe(balance(a.s) + balance(b.s))
  })
  it('leaves the desk alone on the machine that is running it', () => {
    const a = world()
    a.do({ type: 'desk/deploy', mode: 'pomodoro' })
    a.wait(5 * MIN)
    const server = structuredClone(a.s)
    server.desk = { ...server.desk, status: 'paused' }
    const r = reduce(a.s, { type: 'sync/merge', state: server, syncedAt: a.now - 10 * MIN }, { ...ctx, now: a.now })
    expect(r.state.desk.status).toBe('running')
    expect(r.state.desk.sittingId).toBe(a.s.desk.sittingId)
  })
  it('refuses a document it cannot read and leaves the state untouched', () => {
    const a = world()
    const before = a.s
    const r = reduce(a.s, { type: 'sync/merge', state: { schema: 99 }, syncedAt: null }, ctx)
    expect(r.state).toBe(before)
  })
})

describe('skip rest shortcut', () => {
  it('returns to the current task, keeps swap history, and does not mint for the rest', () => {
    const w = world()
    for (const title of ['a', 'b']) w.do({ type: 'entry/capture', text: `legal: ${title}` })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.do({ type: 'desk/swap', entryId: w.entry('b').id })
    w.wait(26 * MIN)
    const sittingId = w.s.desk.sittingId
    const crop = w.entry('b').tomatoes
    const coins = balance(w.s)
    const previous = structuredClone(w.s.desk.previous)
    const r = w.do({ type: 'desk/skipRest' })
    expect(w.s.desk).toMatchObject({ status: 'running', sittingId, bankMs: 0, previous, block: { kind: 'focus', entryId: w.entry('b').id } })
    expect(w.s.desk.plan?.focusCount).toBe(1)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(25 * MIN)
    expect(w.entry('b').tomatoes).toBe(crop)
    expect(balance(w.s)).toBe(coins)
    expect(w.s.segments.filter(s => s.end === null)).toHaveLength(1)
    expect(w.s.segments.at(-2)).toMatchObject({ kind: 'rest', end: w.now })
    expect(r.events).toEqual([expect.objectContaining({ type: 'block', started: true })])
    w.wait(MIN)
    const before = w.s
    expect(w.do({ type: 'desk/skipRest' })).toEqual({ state: before, events: [] })
    expect(w.s).toBe(before)
    expect(blockView(w.s, w.now)?.remainingMs).toBe(24 * MIN)
  })

  it.each(['paused', 'ready'] as const)('immediately starts work from a %s rest even with automatic focus off', (status) => {
    const w = world(s => { s.settings.autoStartRest = status !== 'ready'; s.settings.autoStartFocus = false })
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(25 * MIN)
    if (status === 'paused') w.do({ type: 'desk/pause' })
    expect(w.s.desk.status).toBe(status)
    w.do({ type: 'desk/skipRest' })
    expect(w.s.desk).toMatchObject({ status: 'running', runStartedAt: w.now, block: { kind: 'focus', entryId: w.entry('a').id } })
  })

  it('returns to the same superset task rather than advancing to the next slot', () => {
    const w = world()
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    w.wait(26 * MIN)
    w.do({ type: 'desk/skipRest' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', ledgerId: w.ledger('LGL').id, slotIndex: 0 })
    expect(w.s.desk.plan).toMatchObject({ mode: 'superset', step: 0, focusCount: 1 })
  })

  it('is put back as it was left, chore and cadence and all, by an undo', () => {
    const w = world((s) => { s.settings.autoStartRest = s.settings.autoStartFocus = true })
    w.do({ type: 'chore/add', title: 'Take out the trash' })
    for (const title of ['a', 'b']) w.do({ type: 'entry/capture', text: `legal: ${title}` })
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.entry('a').id })
    w.wait(27 * MIN)
    const rest = structuredClone(w.s.desk.block!)
    expect(rest).toMatchObject({ kind: 'rest', chore: { id: w.s.chores[0].id } })
    const back = () => w.do({ type: 'desk/rest', block: rest, spentMs: 2 * MIN })
    w.do({ type: 'desk/skipRest' })
    w.wait(0)
    back()
    expect(w.s.desk).toMatchObject({ status: 'running', block: rest, restTask: { block: { entryId: w.entry('a').id } }, plan: { focusCount: 1 } })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(3 * MIN)
    expect(w.s.segments.filter((x) => x.end === null)).toMatchObject([{ kind: 'rest' }])
    // Left for another task meanwhile: once that is switched back, the same.
    w.do({ type: 'desk/select', entryId: w.entry('b').id })
    w.wait(MIN)
    w.do({ type: 'desk/switch' })
    back()
    w.wait(3 * MIN)
    expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'focus', entryId: w.entry('a').id, round: 2 }, plan: { focusCount: 1 } })
    // Nothing to rest from, or already in one.
    const still = () => {
      const before = w.s.desk
      back()
      expect(w.s.desk).toEqual(before)
    }
    w.do({ type: 'desk/skip' })
    still()
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'desk/standDown' })
    still()
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    still()
  })

  it('that is taken back leaves the block it cut short as it was, and the long rest where it was due', () => {
    const w = world((s) => { s.settings.autoStartRest = s.settings.autoStartFocus = true })
    w.do({ type: 'entry/capture', text: 'legal: a' })
    for (const deploy of [{ mode: 'pomodoro', entryId: w.entry('a').id }, { mode: 'superset', supersetId: w.s.supersets[0].id }] as const) {
      w.do({ type: 'desk/deploy', ...deploy })
      w.wait(10 * MIN)
      const { block, plan } = structuredClone(w.s.desk)
      const left = blockView(w.s, w.now)!.remainingMs!
      w.do({ type: 'desk/skip' })
      w.wait(MIN)
      expect(w.s.desk).toMatchObject({ block: { kind: 'rest' }, plan: { focusCount: 1 } })
      w.do({ type: 'desk/skipRest', cut: { durationMs: block!.durationMs, spentMs: 10 * MIN } })
      expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'focus', entryId: block!.entryId, round: block!.round }, plan: { focusCount: plan!.focusCount } })
      expect(blockView(w.s, w.now)?.remainingMs).toBe(left)
      w.wait(left)
      expect(w.s.desk).toMatchObject({ block: { kind: 'rest' }, plan: { focusCount: 1 } })
      w.do({ type: 'desk/standDown' })
      w.do({ type: 'desk/standDown' })
    }
  })

  it('does nothing when idle or during held work', () => {
    const w = world()
    const idle = w.s
    expect(w.do({ type: 'desk/skipRest' }).state).toBe(idle)
    w.do({ type: 'desk/deploy', mode: 'pomodoro' })
    w.wait(MIN)
    w.do({ type: 'desk/pause' })
    const paused = w.s
    expect(w.do({ type: 'desk/skipRest' }).state).toBe(paused)
  })

  it('adds the shortcut to older saves and keeps a custom binding', () => {
    const old = world().s
    delete (old.settings.hotkeys as Partial<typeof old.settings.hotkeys>).skipRest
    const loaded = migrate(old)!
    expect(loaded.settings.hotkeys.skipRest).toBe('Alt+R')
    loaded.settings.hotkeys.skipRest = 'Alt+F8'
    expect(migrate(loaded)?.settings.hotkeys.skipRest).toBe('Alt+F8')
  })
})

describe('the couch works like the flow', () => {
  const rich = () => world((s) => { s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never) })

  it('takes couch: and leisure: as a prefix and #couch as a tag', () => {
    const { ledgers } = world().s
    for (const line of ['couch: play civ', 'Leisure: play civ', 'play civ #couch']) {
      expect(prefixClerk.file(line, ledgers)).toMatchObject({ title: 'play civ', ledgerId: null, leisure: true })
    }
  })

  it('leaves the words to a ledger that really has that name', () => {
    const couch = { ...world().s.ledgers[0], name: 'Couch', code: 'CCH' }
    expect(prefixClerk.file('couch: sofa repairs', [couch])).toMatchObject({ ledgerId: couch.id })
    expect(prefixClerk.file('couch: sofa repairs', [couch]).leisure).toBeUndefined()
  })

  it('files to the couch list, and Enter sits down with it for a coin', () => {
    const w = rich()
    w.do({ type: 'entry/capture', text: 'couch: young sheldon' })
    expect(w.s.leisure.filter((x) => x.title === 'young sheldon')).toHaveLength(1)
    expect(w.s.entries.map((e) => e.title)).not.toContain('young sheldon')
    expect(w.s.desk.status).toBe('idle')
    w.do({ type: 'entry/capture', text: 'couch: young sheldon', start: true })
    expect(w.s.leisure.filter((x) => x.title === 'young sheldon')).toHaveLength(1)
    expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'leisure', label: 'young sheldon' } })
  })

  it('keeps the item when there is no coin to start it', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'couch: young sheldon', start: true })
    expect(w.s.leisure.map((x) => x.title)).toContain('young sheldon')
    expect(w.s.desk.status).toBe('idle')
    expect(w.events.some((e) => e.type === 'notice' && e.text.startsWith('No coins'))).toBe(true)
  })

  it('moves a task just started to the couch when the clerk reads it as entertainment', () => {
    const w = rich()
    w.do({ type: 'entry/capture', text: 'play civ', start: true })
    const e = w.entry('play civ')
    expect(w.s.desk.block?.entryId).toBe(e.id)
    w.do({ type: 'entry/toLeisure', id: e.id, start: true })
    expect(w.s.entries.some((x) => x.id === e.id)).toBe(false)
    expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'leisure', label: 'play civ' } })
  })

  it('starts a new task on the couch block where it stands, keeping its clock', () => {
    const w = rich()
    w.do({ type: 'leisure/add', title: 'civ' })
    const civ = w.s.leisure.find((x) => x.title === 'civ')!
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: civ.id })
    w.wait(3 * MIN)
    w.do({ type: 'entry/capture', text: 'legal: file the form', start: true })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: w.entry('file the form').id })
    expect(blockView(w.s, w.now)?.elapsedMs).toBe(3 * MIN)
  })

  it('moves a task just started to the couch on the same clock, and Alt+Q still goes back to the real task', () => {
    const w = rich()
    w.do({ type: 'entry/capture', text: 'legal: real work' })
    const real = w.entry('real work')
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: real.id })
    w.wait(2 * MIN)
    w.do({ type: 'entry/capture', text: 'play civ', start: true })
    w.do({ type: 'entry/toLeisure', id: w.entry('play civ').id, start: true })
    expect(w.s.desk.block).toMatchObject({ kind: 'leisure', label: 'play civ' })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(w.s.settings.focusMin * MIN - 2 * MIN)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: real.id })
  })

  it('moves a worked task to the couch by hand: its time waits in the trash, and it leaves its supersets', () => {
    const w = rich()
    w.do({ type: 'entry/capture', text: 'legal: watch the hearing' })
    const e = w.entry('watch the hearing')
    w.do({ type: 'desk/deploy', mode: 'pomodoro', entryId: e.id })
    w.wait(10 * MIN)
    w.do({ type: 'entry/toLeisure', id: e.id, start: true })
    expect(w.s.desk.block).toMatchObject({ kind: 'leisure', label: 'watch the hearing' })
    expect(w.s.entries.some((x) => x.id === e.id)).toBe(false)
    expect(w.s.trash.map((x) => x.id)).toContain(e.id)
    w.do({ type: 'entry/capture', text: 'legal: never started' })
    const idle = w.entry('never started')
    w.do({ type: 'entry/toLeisure', id: idle.id })
    // One nobody worked on too: somebody may have started it on another computer, not having heard.
    expect(w.s.trash.some((x) => x.id === idle.id)).toBe(true)
  })

  it('takes notes and a checklist like an entry does', () => {
    const w = world()
    w.do({ type: 'leisure/add', title: 'civ' })
    const id = w.s.leisure.find((x) => x.title === 'civ')!.id
    w.do({ type: 'entry/note', id, text: 'one game' })
    w.do({ type: 'entry/subtask-add', id, text: 'win' })
    const subId = w.s.leisure.find((x) => x.id === id)!.subtasks![0].id
    w.do({ type: 'entry/subtask-toggle', id, subId })
    expect(w.s.leisure.find((x) => x.id === id)).toMatchObject({ notes: 'one game', subtasks: [{ text: 'win', done: true }] })
  })

  it('is found through punctuation, a filing prefix, the tray and one typo', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: send the follow-up letter' })
    w.do({ type: 'entry/capture', text: 'dance: footwork drills' })
    w.do({ type: 'entry/capture', text: 'buy a lamp' })
    const names = (q: string) => findTasks(w.s, q).map((x) => (x.kind === 'entry' ? x.entry.title : x.item.title))
    expect(names('followup')).toEqual(['send the follow-up letter'])
    expect(names('legal: letter')).toEqual(['send the follow-up letter'])
    expect(names('#legal')).toEqual(['send the follow-up letter'])
    expect(names('legal: footwork')).toEqual([])
    expect(names('tray')).toContain('buy a lamp')
    expect(names('fotwork')).toEqual(['footwork drills'])
    expect(names('folow up')).toEqual(['send the follow-up letter'])
    expect(names('buy a lamp ~20m')).toEqual(['buy a lamp'])
    expect(names('send the letter')).toEqual(['send the follow-up letter'])
    expect(names('send my letter')).toEqual(['send the follow-up letter'])
    expect(names('fóotwork')).toEqual(['footwork drills'])
    expect(names('lamp 15m')).toEqual(['buy a lamp'])
    expect(names('send letter tomorrow')).toEqual(['send the follow-up letter'])
    expect(names('lamp tomorrow')).toEqual([])
    expect(names('b')).toEqual(['buy a lamp'])
    expect(prefixClerk.file('1 h read', w.s.ledgers)).toMatchObject({ title: 'read', estimateMin: 60 })
    expect(prefixClerk.file('read 1h30m', w.s.ledgers)).toMatchObject({ title: 'read', estimateMin: 90 })
    expect(prefixClerk.file('1 hr 30 min read', w.s.ledgers)).toMatchObject({ title: 'read', estimateMin: 90 })
    expect(names('lamp 1h 30m')).toEqual(['buy a lamp'])
    expect(names('~30m')).toEqual([])
    expect(names('!!!')).toEqual([])
    expect(names('legal:')).toEqual(['send the follow-up letter'])
    expect(prefixClerk.file('30m', w.s.ledgers)).toMatchObject({ title: '', estimateMin: 30 })
    expect(prefixClerk.file('call mom 15m', w.s.ledgers)).toMatchObject({ title: 'call mom', estimateMin: 15 })
    expect(prefixClerk.file('read 1 h', w.s.ledgers)).toMatchObject({ title: 'read', estimateMin: 60 })
    expect(prefixClerk.file('run 5k', w.s.ledgers)).toMatchObject({ title: 'run 5k', estimateMin: null })
    expect(prefixClerk.file('tray: buy stamps', w.s.ledgers)).toMatchObject({ title: 'buy stamps', ledgerId: null })
    expect(prefixClerk.file('buy stamps #tray', w.s.ledgers)).toMatchObject({ title: 'buy stamps', ledgerId: null })
    expect(prefixClerk.file('#', w.s.ledgers).title).toBe('')
    expect(names('foot')[0]).toBe('footwork drills')
  })

  it('is found by search, by title or by the word couch', () => {
    const w = world()
    w.do({ type: 'leisure/add', title: 'civilization 6' })
    const names = (q: string) => findTasks(w.s, q).map((x) => (x.kind === 'entry' ? x.entry.title : x.item.title))
    expect(names('civ')).toContain('civilization 6')
    expect(names('couch')).toContain('civilization 6')
  })
})

describe('resizing the tomato', () => {
  it('keeps the scale inside the range, in steps of five percent', () => {
    expect(clampScale(1.23)).toBe(1.25)
    expect(clampScale(0.1)).toBe(0.7)
    expect(clampScale(9)).toBe(1.6)
  })

  it('grows when the handle is pulled out and up, on either side', () => {
    // The handle's own path: half a tomato sideways and a whole one up is one unit of scale.
    expect(dragScale(1, -12, -24, 'right')).toBe(1.5)
    expect(dragScale(1, 12, -24, 'left')).toBe(1.5)
    expect(dragScale(1, 12, 24, 'right')).toBe(0.7)
    expect(dragScale(1, 0, 0, 'right')).toBe(1)
  })

  it('takes no claim on the desk, since the size belongs to this computer', () => {
    const { s } = world()
    expect(isDeviceOnly({ type: 'settings/update', patch: { hudScale: 1.2 } }, s)).toBe(true)
    expect(isDeviceOnly({ type: 'settings/update', patch: { hudScale: 1.2, focusMin: 30 } }, s)).toBe(false)
    expect(isDeviceOnly({ type: 'desk/pause' }, s)).toBe(false)
  })
})

describe('auto switch rules', () => {
  it('are this computer\'s, on by default, and carry over what 0.1.66 to 0.1.68 kept', () => {
    const w = world()
    expect(w.s.settings.autoSwitch).toEqual({ aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    expect(isDeviceOnly({ type: 'settings/update', patch: { autoSwitch: { aiPrompt: false, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true } } }, w.s)).toBe(true)
    const save = (settings: Record<string, unknown>) => {
      const old = JSON.parse(JSON.stringify(w.s)) as { settings: Record<string, unknown> }
      delete old.settings.autoSwitch
      Object.assign(old.settings, settings)
      return migrate(old)!.settings.autoSwitch
    }
    expect(save({ claudeSwitch: false })).toEqual({ aiPrompt: false, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    expect(save({ autoSwitch: { claude: false } })).toEqual({ aiPrompt: false, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    expect(save({ autoSwitch: { claude: true } })).toEqual({ aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    expect(save({ autoSwitch: { aiBreak: false, aiReturn: true } })).toEqual({ aiPrompt: false, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    expect(save({ autoSwitch: { aiBreak: true, aiReturn: false } })).toEqual({ aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    // A leftover key never outvotes a choice made since, and goes.
    w.do({ type: 'settings/update', patch: { claudeSwitch: true, autoSwitch: { aiPrompt: false } } as never })
    expect(w.s.settings.autoSwitch).toEqual({ aiPrompt: false, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    // The stream rule is its own switch, off only when turned off.
    expect(save({ autoSwitch: { aiPrompt: true, streamDeath: false, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true } })).toEqual({ aiPrompt: true, streamDeath: false, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    expect(isDeviceOnly({ type: 'settings/update', patch: { autoSwitch: { aiPrompt: true, streamDeath: false, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true } } }, w.s)).toBe(true)
    w.do({ type: 'settings/update', patch: { autoSwitch: { aiPrompt: true, streamDeath: false, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true } } })
    expect(w.s.settings.autoSwitch).toEqual({ aiPrompt: true, streamDeath: false, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: true, bg3Loading: true })
    // The ad rule too: a save from before it has it on, and off stays off through a load and an update.
    expect(save({ autoSwitch: { aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true } })).toMatchObject({ streamAd: true })
    expect(save({ autoSwitch: { aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: false, leaguePlay: true, bg3Loading: true } })).toMatchObject({ streamAd: false })
    w.do({ type: 'settings/update', patch: { autoSwitch: { aiPrompt: true, streamDeath: false, streamMute: true, streamOpen: true, streamAd: false, leaguePlay: true, bg3Loading: true } } })
    expect(w.s.settings.autoSwitch.streamAd).toBe(false)
    // The League rule as well: on for a save from before it, and off kept off through a load and an update.
    expect(save({ autoSwitch: { aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true } })).toMatchObject({ leaguePlay: true, bg3Loading: true })
    expect(save({ autoSwitch: { aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: false, bg3Loading: true } })).toMatchObject({ leaguePlay: false, bg3Loading: true })
    w.do({ type: 'settings/update', patch: { autoSwitch: { aiPrompt: true, streamDeath: true, streamMute: true, streamOpen: true, streamAd: true, leaguePlay: false, bg3Loading: true } } })
    expect(w.s.settings.autoSwitch.leaguePlay).toBe(false)
    expect('claudeSwitch' in w.s.settings).toBe(false)
  })
})

describe('gaming mode', () => {
  it('belongs to this computer alone, is off by default, and has its own key', () => {
    const w = world()
    expect(w.s.settings.gaming).toBe(false)
    expect(DEFAULT_HOTKEYS.gaming).toBe('Alt+Shift+G')
    expect(isDeviceOnly({ type: 'settings/update', patch: { gaming: true } }, w.s)).toBe(true)
    w.do({ type: 'settings/update', patch: { gaming: 'yes' as never } })
    expect(w.s.settings.gaming).toBe(false)
    w.do({ type: 'settings/update', patch: { gaming: true } })
    // Another computer's copy never turns it off here.
    const theirs = structuredClone(w.s)
    theirs.settings.gaming = false
    w.do({ type: 'sync/merge', state: theirs, syncedAt: null })
    expect(w.s.settings.gaming).toBe(true)
  })
})

describe('recent tasks', () => {
  const titles = (w: ReturnType<typeof world>) => recentTasks(w.s).map((x) => (x.kind === 'entry' ? x.entry.title : x.item.title))
  const three = () => {
    const w = world((s) => { s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never) })
    for (const t of ['a', 'b', 'c']) w.do({ type: 'entry/capture', text: `legal: ${t}` })
    const go = (t: string) => { w.do({ type: 'desk/select', entryId: w.entry(t).id, ledgerId: w.entry(t).ledgerId }); w.wait(MIN) }
    return { w, go }
  }

  it('lists what ran, newest first, each once', () => {
    const { w, go } = three()
    go('a'); go('b'); go('c'); go('a')
    expect(titles(w).slice(0, 3)).toEqual(['a', 'c', 'b'])
    expect(onDeskId(w.s)).toBe(w.entry('a').id)
  })

  it('leaves out a task once it is finished, and stops at the limit', () => {
    const { w, go } = three()
    go('a'); go('b'); go('c')
    w.do({ type: 'entry/complete', id: w.entry('b').id })
    expect(titles(w)).not.toContain('b')
    expect(recentTasks(w.s, 1)).toHaveLength(1)
  })

  it('includes the couch', () => {
    const { w, go } = three()
    go('a')
    w.do({ type: 'entry/capture', text: 'couch: civ', start: true })
    w.wait(MIN)
    expect(titles(w)[0]).toBe('civ')
  })

  it('puts them first in an empty search, and ahead of equal matches', () => {
    const { w, go } = three()
    go('c')
    const names = (q: string) => findTasks(w.s, q).map((x) => (x.kind === 'entry' ? x.entry.title : x.item.title))
    expect(names('')[0]).toBe('c')
    expect(names('legal')[0]).toBe('c')
  })

  // Letting go of the switcher: what it highlights is what you get, like Alt+Tab.
  const tap = (w: ReturnType<typeof world>) => {
    const rows = recentTasks(w.s, 10)
    const id = (r: (typeof rows)[number]) => (r.kind === 'entry' ? r.entry.id : r.item.id)
    const start = rows[0] && id(rows[0]) === onDeskId(w.s) ? 1 : 0
    return { rows, start, action: switcherAction(w.s, rows, start, start) }
  }
  const deskTitle = (w: ReturnType<typeof world>) => w.s.entries.find((e) => e.id === onDeskId(w.s))?.title

  it('a tap goes to the task worked on last, through the quick switch so its clock comes back', () => {
    const { w, go } = three()
    go('a'); go('b'); go('c')
    const { action } = tap(w)
    expect(action).toEqual({ type: 'desk/switch' })
    w.do(action!)
    expect(deskTitle(w)).toBe('b')
  })

  it('a tap after a clear goes to the task the list shows, not to whatever the cleared one\'s ledger holds', () => {
    const { w, go } = three()
    w.do({ type: 'entry/capture', text: 'dance: drills' })
    go('drills'); go('a')
    // Clearing a moves the desk on by itself, to the next entry in the ledger; the swap-back then
    // points at a, gone, and used to fall back to the ledger instead of the drills shown on top.
    w.do({ type: 'entry/complete', id: w.entry('a').id })
    w.wait(MIN)
    const { rows, start, action } = tap(w)
    const shown = rows[start]
    expect(shown.kind === 'entry' && shown.entry.title).toBe('drills')
    w.do(action!)
    expect(deskTitle(w)).toBe('drills')
  })

  it('the pointer row is what a release takes, wherever it is in the list', () => {
    const { w, go } = three()
    go('a'); go('b'); go('c')
    const { rows } = tap(w)
    const a = rows.findIndex((r) => r.kind === 'entry' && r.entry.title === 'a')
    const action = switcherAction(w.s, rows, 1, a)
    expect(action).toMatchObject({ type: 'desk/select', entryId: w.entry('a').id })
  })

  it('goes back through the quick switch, so the clock returns, and picks anything older', () => {
    const { w, go } = three()
    go('a'); go('b'); go('c')
    const find = (t: string) => recentTasks(w.s).find((x) => x.kind === 'entry' && x.entry.title === t)!
    expect(switchToAction(w.s, find('c'))).toBeNull()
    expect(switchToAction(w.s, find('b'))).toEqual({ type: 'desk/switch' })
    expect(switchToAction(w.s, find('a'))).toMatchObject({ type: 'desk/select', entryId: w.entry('a').id })
  })
})

describe('the next couch block after a rest', () => {
  const couch = (autoStartFocus: boolean) => {
    const w = world((s) => {
      s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never)
      s.settings.autoStartFocus = autoStartFocus
      s.settings.autoStartRest = true
    })
    w.do({ type: 'leisure/add', title: 'civ' })
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: w.s.leisure.find((x) => x.title === 'civ')!.id })
    w.wait((w.s.settings.focusMin + w.s.settings.shortRestMin) * MIN + 2_000)
    return w
  }

  it('waits for you when the setting is off', () => {
    const w = couch(false)
    expect(w.s.desk).toMatchObject({ status: 'ready', block: { kind: 'leisure', label: 'civ' }, runStartedAt: null })
    expect(w.s.segments.filter((x) => x.kind === 'leisure' && x.end === null)).toHaveLength(0)
    w.do({ type: 'desk/resume' })
    expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'leisure' } })
  })

  it('carries on by itself when the setting is on', () => {
    expect(couch(true).s.desk).toMatchObject({ status: 'running', block: { kind: 'leisure' } })
  })

  it('still starts at once when you ask for it', () => {
    const w = world((s) => {
      s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never)
      s.settings.autoStartFocus = false
    })
    w.do({ type: 'entry/capture', text: 'couch: civ', start: true })
    expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'leisure', label: 'civ' } })
  })
})

describe('the tomatoes beside the clock', () => {
  const label = (w: ReturnType<typeof world>) => {
    const n = taskTomatoes(w.s, w.now)
    return n === null ? null : tomatoLabel(n)
  }

  it('counts the tomatoes on the task to the tenth, across sittings, and goes with the task when you swap', () => {
    const w = world((s) => { s.settings.focusMin = 25 })
    for (const t of ['a', 'b']) w.do({ type: 'entry/capture', text: `legal: ${t}` })
    expect(label(w)).toBeNull()
    w.do({ type: 'desk/select', entryId: w.entry('a').id, ledgerId: w.entry('a').ledgerId })
    expect(label(w)).toBe('0')
    w.wait(3 * MIN)
    expect(label(w)).toBe('0.1')
    w.wait(21 * MIN)
    expect(label(w)).toBe('0.9')
    w.wait(2 * MIN)
    expect(label(w)).toBe('1')
    w.do({ type: 'desk/select', entryId: w.entry('b').id, ledgerId: w.entry('b').ledgerId })
    expect(label(w)).toBe('0')
    w.do({ type: 'desk/select', entryId: w.entry('a').id, ledgerId: w.entry('a').ledgerId })
    expect(label(w)).toBe('1')
  })

  it('counts a couch item in blocks', () => {
    const w = world((s) => { s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never) })
    w.do({ type: 'entry/capture', text: 'couch: civ', start: true })
    expect(label(w)).toBe('0')
    w.wait(w.s.settings.focusMin * MIN + 1_000)
    expect(label(w)).toBe('1')
  })

  it('never rounds up', () => {
    expect([0, 0.09, 0.1, 0.99, 2, 2.75].map(tomatoLabel)).toEqual(['0', '0', '0.1', '0.9', '2', '2.7'])
  })
})

describe('tasks and the couch share one clock', () => {
  const setup = (coins = 5) => {
    const w = world((s) => {
      if (coins) s.tokens.push({ id: 'seed', at: T0, amount: coins, reason: 'tomato', sittingId: null } as never)
      s.settings.focusMin = 30
    })
    w.do({ type: 'entry/capture', text: 'legal: brief' })
    w.do({ type: 'leisure/add', title: 'civ' })
    const brief = w.entry('brief')
    const civ = w.s.leisure.find((x) => x.title === 'civ')!
    w.do({ type: 'desk/select', entryId: brief.id, ledgerId: brief.ledgerId })
    w.wait(13 * MIN)
    return { w, brief, civ, left: () => blockView(w.s, w.now)?.remainingMs }
  }
  const coins = (w: ReturnType<typeof world>) => balance(w.s)

  it('switching to the couch keeps the time, the sitting and the parked session as they were', () => {
    const { w, civ, left } = setup()
    const sitting = w.s.desk.sittingId
    expect(left()).toBe(17 * MIN)
    w.do({ type: 'desk/select', leisureId: civ.id })
    expect(w.s.desk).toMatchObject({ status: 'running', block: { kind: 'leisure', label: 'civ' }, sittingId: sitting, holster: null })
    expect(left()).toBe(17 * MIN)
    w.wait(2 * MIN)
    expect(left()).toBe(15 * MIN)
    expect(w.s.segments.filter((x) => x.sittingId === sitting).map((x) => [x.kind, x.end === null])).toEqual([['focus', false], ['leisure', true]])
  })

  it('Alt+Q goes back to the task on the same clock, and back again', () => {
    const { w, brief, civ, left } = setup()
    w.do({ type: 'desk/select', leisureId: civ.id })
    w.wait(MIN)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: brief.id })
    expect(left()).toBe(16 * MIN)
    w.do({ type: 'desk/switch' })
    expect(w.s.desk.block).toMatchObject({ kind: 'leisure', leisureId: civ.id })
    expect(left()).toBe(16 * MIN)
  })

  it('the couch costs its own time, not the block: the task keeps the tomato time it earned', () => {
    const { w, brief, civ } = setup()
    const before = coins(w)
    w.do({ type: 'desk/select', leisureId: civ.id })
    w.wait(18 * MIN)
    // 18 minutes of a 30-minute tomato: the block is over, the couch's first coin is not due yet.
    expect(w.s.desk.block?.kind).toBe('rest')
    expect(coins(w)).toBe(before)
    expect(entryTomatoes(w.s, brief.id, w.now)).toBeCloseTo(13 / 30, 5)
    // The next block is the couch again; 12 more minutes make its first whole tomato.
    w.wait(w.s.settings.shortRestMin * MIN + 12 * MIN + 1_000)
    expect(coins(w)).toBe(before - 1)
  })

  it('a block left before the end costs nothing, and the next block after a rest is the same kind', () => {
    const { w, brief, civ } = setup()
    const before = coins(w)
    w.do({ type: 'desk/select', leisureId: civ.id })
    w.wait(5 * MIN)
    w.do({ type: 'desk/select', entryId: brief.id, ledgerId: brief.ledgerId })
    w.wait(13 * MIN)
    expect(coins(w)).toBe(before)
    w.wait((w.s.settings.shortRestMin + 1) * MIN)
    expect(w.s.desk.block).toMatchObject({ kind: 'focus', entryId: brief.id })
  })

  it('in a superset the slot turns into the couch on the same clock, and the round goes on', () => {
    const w = world((s) => { s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never) })
    w.do({ type: 'leisure/add', title: 'civ' })
    const civ = w.s.leisure.find((x) => x.title === 'civ')!
    const ss = parseSuperset(`${w.s.ledgers[0].code} 20, ${w.s.ledgers[1].code} 20`, w.s.ledgers, () => 'ss1')
    if (!ss.ok) throw new Error(ss.error)
    w.do({ type: 'superset/save', superset: ss.superset })
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: 'ss1' })
    w.wait(5 * MIN)
    w.do({ type: 'desk/select', leisureId: civ.id })
    expect(w.s.desk).toMatchObject({ plan: { mode: 'superset' }, block: { kind: 'leisure', label: 'civ' } })
    expect(blockView(w.s, w.now)?.remainingMs).toBe(15 * MIN)
    const before = balance(w.s)
    w.wait(15 * MIN + 1_000)
    // A quarter-hour of the couch is not a whole tomato of it yet.
    expect(balance(w.s)).toBe(before)
    expect(w.s.desk.plan?.mode).toBe('superset')
  })

  it('needs a coin to sit down, and says so', () => {
    const { w, civ } = setup(0)
    const r = w.do({ type: 'desk/select', leisureId: civ.id })
    expect(w.s.desk.block?.kind).toBe('focus')
    expect(r.events.some((e) => e.type === 'notice' && e.text.startsWith('No coins'))).toBe(true)
  })
})

describe('the couch costs what its time shows', () => {
  const MS30 = 30 * MIN
  const rich = (coins = 40) => {
    const w = world((s) => {
      s.tokens.push({ id: 'seed', at: T0, amount: coins, reason: 'tomato', sittingId: null } as never)
      s.settings.focusMin = 30
    })
    w.do({ type: 'entry/capture', text: 'legal: brief' })
    w.do({ type: 'leisure/add', title: 'Baldurs Gate 3' })
    return { w, game: w.s.leisure.find((x) => x.title === 'Baldurs Gate 3')!, brief: w.entry('brief') }
  }
  const couchCoins = (w: ReturnType<typeof world>) => w.s.tokens.filter((t) => t.reason === 'leisure').reduce((n, t) => n - t.amount, 0)

  it('nine hours in 20-minute sittings cost eighteen coins, the count beside the timer', () => {
    const { w, game, brief } = rich()
    for (let i = 0; i < 27; i++) {
      w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
      w.wait(20 * MIN)
      w.do({ type: 'desk/select', entryId: brief.id, ledgerId: brief.ledgerId })
      w.wait(3 * MIN)
    }
    expect(couchTomatoes(w.s, game.id, w.now)).toBeCloseTo(18, 5)
    expect(couchCoins(w)).toBe(18)
  })

  it('however the couch and a task trade one clock, the coins paid are its whole tomatoes', () => {
    const { w, game, brief } = rich()
    w.do({ type: 'desk/select', entryId: brief.id, ledgerId: brief.ledgerId })
    for (let i = 0; i < 40; i++) {
      w.do({ type: 'desk/select', leisureId: game.id })
      w.wait((7 + (i % 5) * 4) * MIN)
      w.do({ type: 'desk/select', entryId: brief.id, ledgerId: brief.ledgerId })
      w.wait((2 + (i % 3)) * MIN)
    }
    const tomatoes = couchTomatoes(w.s, game.id, w.now)
    expect(tomatoes).toBeGreaterThan(5)
    expect(couchCoins(w)).toBe(Math.floor(tomatoes + 1e-9))
    expect(taskTomatoes({ ...w.s, desk: { ...w.s.desk, block: { ...w.s.desk.block!, kind: 'leisure', leisureId: game.id } } } as MayorlyState, w.now)).toBeCloseTo(tomatoes, 9)
  })

  it('takes each coin the moment its tomato completes, mid-block, and the HUD hears it', () => {
    const { w, game } = rich()
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    const before = balance(w.s)
    const t0 = w.now
    w.wait(29 * MIN)
    expect(balance(w.s)).toBe(before)
    w.wait(MIN + 1_000)
    expect(balance(w.s)).toBe(before - 1)
    const coin = w.s.tokens.find((t) => t.reason === 'leisure')!
    expect(coin).toMatchObject({ id: `couch:${game.id}:1`, at: t0 + MS30, leisureId: game.id })
    expect(w.events.filter((e) => e.type === 'spend')).toEqual([expect.objectContaining({ tokens: 1, leisureId: game.id })])
  })

  it('a stand down mid-tomato carries the part over to the next sitting', () => {
    const { w, game } = rich()
    const before = balance(w.s)
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    w.wait(20 * MIN)
    w.do({ type: 'desk/standDown' })
    expect(balance(w.s)).toBe(before)
    w.wait(60 * MIN)
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    w.wait(10 * MIN + 1_000)
    expect(balance(w.s)).toBe(before - 1)
  })

  it('with the last coin spent the couch ends where that tomato does, mid-block', () => {
    const { w, game } = rich(1)
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    w.wait(15 * MIN)
    w.do({ type: 'desk/standDown' })
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    w.wait(15 * MIN + 2_000)
    expect(balance(w.s)).toBe(0)
    expect(w.s.desk.status).toBe('idle')
    expect(w.events.some((e) => e.type === 'notice' && e.text === 'Out of coins: back to the desk')).toBe(true)
    expect(couchTomatoes(w.s, game.id, w.now)).toBeLessThan(1.01)
  })

  it('a coin spent at the market while on the couch sends it back to the desk on the next beat', () => {
    const { w, game } = rich(3)
    w.do({ type: 'market/add', title: 'A night off', price: 3 })
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    w.wait(5 * MIN)
    w.do({ type: 'market/buy', id: marketList(w.s)[0].id })
    w.wait(2_000)
    expect(w.s.desk.status).toBe('idle')
    expect(balance(w.s)).toBe(0)
  })

  it('an older save is settled once on load: per-block coins count, the rest is charged, dated when each tomato completed', () => {
    const { w, game } = rich()
    const s = structuredClone(w.s)
    const H = 3600_000
    // Three hours on the game in one segment, one coin taken by the old per-block rule.
    s.sittings.push({ id: 'old', startedAt: T0 - 10 * H, endedAt: T0 - 7 * H, tomatoMs: MS30, focusMs: 0, tomatoes: 0, ledgerTomatoes: {}, tokens: 0 })
    s.segments.push({ id: 'seg-old', sittingId: 'old', kind: 'leisure', ledgerId: null, entryId: null, leisureId: game.id, start: T0 - 10 * H, end: T0 - 7 * H })
    s.tokens.push({ id: 'old:leisure:1', at: T0 - 9.5 * H, amount: -1, reason: 'leisure', sittingId: 'old', leisureId: game.id })
    const a = migrate(JSON.parse(JSON.stringify(s)))!
    const charged = a.tokens.filter((t) => t.reason === 'leisure')
    expect(charged.length).toBe(6)
    expect(charged.map((t) => t.id).slice(1)).toEqual([2, 3, 4, 5, 6].map((k) => `couch:${game.id}:${k}`))
    expect(charged[1].at).toBe(T0 - 10 * H + 2 * MS30)
    expect(charged.at(-1)!.at).toBe(T0 - 7 * H)
    // Again changes nothing.
    expect(migrate(JSON.parse(JSON.stringify(a)))!.tokens.length).toBe(a.tokens.length)
  })

  it('two computers settling the same couch time make the same coins, so a merge keeps one of each', () => {
    const { w, game } = rich()
    w.do({ type: 'desk/deploy', mode: 'couch', leisureId: game.id })
    w.wait(65 * MIN)
    w.do({ type: 'desk/standDown' })
    const here = w.s
    const ids = (x: MayorlyState) => x.tokens.filter((t) => t.reason === 'leisure').map((t) => t.id).sort()
    const there = migrate(JSON.parse(JSON.stringify({ ...here, tokens: here.tokens.filter((t) => t.reason !== 'leisure') })))!
    expect(ids(there)).toEqual(ids(here))
    expect(ids(here)).toHaveLength(2)
    expect(ids(mergeStates(here, there, T0))).toHaveLength(2)
  })
})

describe('the desk has one clock: its intervals never overlap', () => {
  const MS = (m: number) => m * MIN
  const open = (x: MayorlyState) => x.segments.filter((g) => g.end === null)
  const overlap = (x: MayorlyState, now: number) => {
    const g = [...x.segments].sort((a, b) => a.start - b.start)
    let ms = 0
    for (let i = 1; i < g.length; i++) ms += Math.max(0, Math.min(g[i - 1].end ?? now, g[i].end ?? now) - g[i].start)
    return ms
  }
  const setup = () => {
    const w = world((s) => {
      s.tokens.push({ id: 'seed', at: T0, amount: 20, reason: 'tomato', sittingId: null } as never)
      s.settings.focusMin = 30
    })
    w.do({ type: 'entry/capture', text: 'legal: a' })
    w.do({ type: 'entry/capture', text: 'legal: b' })
    w.do({ type: 'leisure/add', title: 'game' })
    return { w, a: w.entry('a'), b: w.entry('b'), game: w.s.leisure.find((x) => x.title === 'game')! }
  }

  it('a stray open interval (two rests from two copies of one block end) is closed by the next switch, not carried through it', () => {
    const { w, a, b } = setup()
    w.do({ type: 'desk/select', entryId: a.id, ledgerId: a.ledgerId })
    w.wait(MS(10))
    // What a merge of two copies left: a second interval open beside the desk's run.
    w.edit((s) => { s.segments.unshift({ ...open(s)[0], id: 'stray' }) })
    w.do({ type: 'desk/select', entryId: b.id, ledgerId: b.ledgerId })
    expect(open(w.s)).toHaveLength(1)
    w.wait(MS(10))
    w.do({ type: 'desk/select', entryId: a.id, ledgerId: a.ledgerId })
    w.wait(MS(5))
    expect(open(w.s)).toHaveLength(1)
    expect(entryTomatoes(w.s, b.id, w.now)).toBeCloseTo(10 / 30, 9)
  })

  it('a save with the stray kept open through many switches is untangled on load: each interval ends where the next began', () => {
    const { w, a, b, game } = setup()
    const s = structuredClone(w.s)
    const sit = 'sit'
    s.sittings.push({ id: sit, startedAt: T0, endedAt: null, tomatoMs: MS(30), focusMs: 0, tomatoes: 0, ledgerTomatoes: {}, tokens: 0 })
    // Switches every 10 minutes, a, game, b, a, game, b, with the old close-the-first-open: each interval
    // closed two switches late, so three were open at once.
    const order = [a.id, game.id, b.id, a.id, game.id, b.id]
    s.segments.push(...order.map((id, i) => ({
      id: `g${i}`, sittingId: sit, kind: (id === game.id ? 'leisure' : 'focus') as 'leisure' | 'focus', ledgerId: id === game.id ? null : a.ledgerId,
      entryId: id === game.id ? null : id, ...(id === game.id ? { leisureId: id } : {}),
      start: T0 + MS(10 * i), end: i + 2 < order.length ? T0 + MS(10 * (i + 2)) : null,
    })))
    const now = T0 + MS(60)
    expect(overlap(s, now)).toBeGreaterThan(MS(30))
    const t = migrate(JSON.parse(JSON.stringify(s)))!
    expect(overlap(t, now)).toBe(0)
    expect(open(t)).toHaveLength(1)
    expect(entryTomatoes(t, a.id, now)).toBeCloseTo(20 / 30, 9)
    expect(couchTomatoes(t, game.id, now)).toBeCloseTo(20 / 30, 9)
  })

  it('a copy that still has the long ends cannot bring them back through a merge', () => {
    const { w, a, b } = setup()
    w.do({ type: 'desk/select', entryId: a.id, ledgerId: a.ledgerId })
    w.wait(MS(10))
    w.do({ type: 'desk/select', entryId: b.id, ledgerId: b.ledgerId })
    w.wait(MS(10))
    const fixed = w.s
    const first = fixed.segments.find((g) => g.entryId === a.id)!
    const stale = structuredClone(fixed)
    stale.segments.find((g) => g.id === first.id)!.end = w.now
    const merged = mergeStates(fixed, stale, T0)
    expect(merged.segments.find((g) => g.id === first.id)!.end).toBe(first.end)
    expect(overlap(merged, w.now)).toBe(0)
  })
})

describe('market ideas put away', () => {
  it('are kept by title in the settings, which sync, and cleaned of anything that is not one', () => {
    const w = world()
    w.do({ type: 'settings/update', patch: { marketHidden: ['A movie night', 'A movie night', 7 as never, 'Takeout dinner'] } })
    expect(w.s.settings.marketHidden).toEqual(['A movie night', 'Takeout dinner'])
    w.do({ type: 'settings/update', patch: { marketHidden: [] } })
    expect(w.s.settings.marketHidden).toEqual([])
    const old = structuredClone(w.s) as unknown as { settings: Record<string, unknown> }
    delete old.settings.marketHidden
    expect(migrate(JSON.parse(JSON.stringify(old)))!.settings.marketHidden).toEqual([])
  })
})

describe('what a rest leads to', () => {
  /** Runs the desk to its next rest, reads the preview, then lets the rest end: the two must agree. */
  const check = (w: ReturnType<typeof world>) => {
    while (w.s.desk.block!.kind !== 'rest') w.wait(MIN)
    const said = afterRest(w.s)!
    const number = taskTomatoes(w.s, w.now)
    while (w.s.desk.block!.kind === 'rest') w.wait(MIN)
    const b = w.s.desk.block!
    expect({ entryId: said.block.entryId, leisureId: said.block.leisureId ?? null, ledgerId: said.block.ledgerId }).toEqual({ entryId: b.entryId, leisureId: b.leisureId ?? null, ledgerId: b.ledgerId })
    if (number !== null) expect(taskTomatoes(w.s, w.now)! - number).toBeLessThan(0.1)
    return { title: said.title, number: number === null ? null : tomatoLabel(number) }
  }

  it('names the task you switched to last, with its own number and none for the rest', () => {
    const w = world((s) => { s.settings.focusMin = 25 })
    for (const t of ['iem', 'chore']) w.do({ type: 'entry/capture', text: `legal: ${t}` })
    const pick = (t: string) => w.do({ type: 'desk/select', entryId: w.entry(t).id, ledgerId: w.entry(t).ledgerId })
    pick('iem')
    expect(afterRest(w.s)).toBeNull()
    w.wait(20 * MIN)
    pick('chore')
    expect(check(w)).toEqual({ title: 'chore', number: '0.2' })
    expect(afterRest(w.s)).toBeNull()
    while (w.s.desk.block!.kind !== 'rest') w.wait(MIN)
    const before = taskTomatoes(w.s, w.now)
    w.wait(2 * MIN)
    expect(taskTomatoes(w.s, w.now)).toBe(before)
  })

  it('names the next slot of a superset, not the one before the rest', () => {
    const w = world()
    w.do({ type: 'entry/capture', text: 'legal: brief' })
    w.do({ type: 'entry/capture', text: 'dance: drill' })
    w.do({ type: 'desk/deploy', mode: 'superset', supersetId: w.s.supersets[0].id })
    const first = check(w)
    expect(first.title).toBe(w.s.entries.find((e) => e.id === w.s.desk.block!.entryId)?.title ?? w.s.desk.block!.label)
    expect(w.s.desk.block!.label).toBe('Dance')
    check(w)
    expect(w.s.desk.block!.label).toBe('Career')
  })

  it('names the couch item, and nothing once the coins are out', () => {
    const w = world((s) => { s.tokens.push({ id: 'seed', at: T0, amount: 5, reason: 'tomato', sittingId: null } as never) })
    w.do({ type: 'entry/capture', text: 'couch: civ', start: true })
    expect(check(w).title).toBe('civ')
    while (w.s.desk.block!.kind !== 'rest') w.wait(MIN)
    const broke = { ...w.s, tokens: [] } as MayorlyState
    expect(afterRest(broke)).toBeNull()
  })
})


describe('an eye break temporarily off during an update', () => {
  it('keeps force mode and goes black when switched on again', () => {
    const { tell: _, ...eyes } = DEFAULT_SETTINGS.eyes
    const s = migrate({ ...JSON.parse(JSON.stringify(world().s)), settings: { eyes: { ...eyes, on: false, force: true } } })!
    const next = reduce(s, { type: 'settings/update', patch: { eyes: { ...s.settings.eyes, on: true } } }, { now: T0, newId: () => 'eye', random: () => 0.5, device: 'here' }).state
    let c = eyeClock(T0)
    const seen = new Set<string>()
    for (let t = 1; t <= 1500; t++) {
      const look: EyeLook = { now: T0 + t * 1000, on: true, counts: true, rests: false, hold: null, soon: false, idleMs: 0, force: next.settings.eyes.force, tell: next.settings.eyes.tell }
      c = eyeStep(c, look)[0]
      seen.add(c.phase)
    }
    expect(seen).toContain('black')
    expect(migrate(JSON.parse(JSON.stringify(next)))!.settings.eyes.tell).toBe(false)
  })
})
