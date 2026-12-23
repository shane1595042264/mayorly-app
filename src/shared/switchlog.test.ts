import { describe, expect, it } from 'vitest'
import { parseSuperset, reduce, sampleState, type Action, type HudEvent, type MayorlyState } from '../core/index'
import { deskEnd, endLabel, switchRecord, switchRecordOf, type SwitchRecord, type SwitchWhy } from './switchlog'

const now = Date.parse('2026-11-22T18:00:00Z')

function desk() {
  let n = 0
  let t = now
  const ctx = () => ({ now: t, newId: () => `id${++n}`, random: () => 0.5, device: 'here' })
  let s: MayorlyState = sampleState(now, () => `id${++n}`)
  s = { ...s, tokens: [...s.tokens, { id: 'seed', at: now, amount: 40, reason: 'tomato', sittingId: null } as never] }
  const log: SwitchRecord[] = []
  /** One step as the engine runs it, the record kept when the task on the desk changed. */
  const act = (a: Action, why?: SwitchWhy) => {
    const before = s
    const r = reduce(s, a, ctx())
    s = r.state
    const rec = switchRecord(before, s, a, r.events as HudEvent[], why, t, `r${log.length}`)
    if (rec) log.push(rec)
    return rec
  }
  const wait = (ms: number) => {
    t += ms
    return act({ type: 'desk/tick' })
  }
  /** Time nothing here sees. */
  const sleep = (ms: number) => void (t += ms)
  act({ type: 'entry/capture', text: 'legal: alpha', start: true })
  act({ type: 'leisure/add', title: 'Stream watch' })
  const stream = s.leisure.find((l) => l.title === 'Stream watch')!.id
  return { get s() { return s }, act, wait, sleep, log, stream }
}

describe('the switch log', () => {
  it('names the task on the desk, its ledger first, the one behind a rest included', () => {
    const d = desk()
    expect(endLabel(deskEnd(d.s))).toBe(`${d.s.ledgers.find((l) => l.id === d.s.entries.find((e) => e.title === 'alpha')!.ledgerId)!.code} alpha`)
    d.act({ type: 'desk/skip' })
    expect(d.s.desk.block?.kind).toBe('rest')
    expect(deskEnd(d.s)?.title).toBe('alpha')
  })

  it('keeps a switch with what moved it: you by default, the call site when it says', () => {
    const d = desk()
    const r = d.act({ type: 'desk/select', leisureId: d.stream })
    expect(r).toMatchObject({ cause: 'you', via: 'Picked', from: { title: 'alpha', kind: 'entry' }, to: { title: 'Stream watch', kind: 'couch' }, status: 'running' })
    const death = d.act({ type: 'desk/switch' }, { cause: 'stream', via: 'Streamer died on twitch (rule: Kai\'sa dies)', detail: 'world 12/39 bar 18/60' })
    expect(death).toMatchObject({ cause: 'stream', from: { title: 'Stream watch' }, to: { title: 'alpha' }, detail: 'world 12/39 bar 18/60' })
    const prompt = d.act({ type: 'desk/switch' }, { cause: 'ai', via: 'Claude prompt' })
    expect(prompt).toMatchObject({ cause: 'ai', via: 'Claude prompt', to: { title: 'Stream watch' } })
  })

  it('keeps nothing when the task stays: a rest, a pause, a note, a ledger renamed', () => {
    const d = desk()
    expect(d.act({ type: 'desk/pause' })).toBeNull()
    expect(d.act({ type: 'desk/resume' })).toBeNull()
    expect(d.act({ type: 'desk/skip' })).toBeNull()
    const ledgerId = d.s.ledgers[0].id
    expect(d.act({ type: 'ledger/update', id: ledgerId, patch: { name: 'Renamed' } } as Action)).toBeNull()
  })

  it('says the timer moved it, with the superset slot it went to', () => {
    const d = desk()
    const ss = parseSuperset(`${d.s.ledgers[0].code} 20, ${d.s.ledgers[1].code} 20`, d.s.ledgers, () => 'ss1')
    if (!ss.ok) throw new Error(ss.error)
    d.act({ type: 'superset/save', superset: ss.superset })
    d.act({ type: 'desk/deploy', mode: 'superset', supersetId: 'ss1' })
    const before = d.log.length
    // Twenty minutes of the first slot and its rest: the desk moves on to the second slot by itself.
    for (let i = 0; i < 40 && d.log.length === before; i++) d.wait(60_000)
    const r = d.log[d.log.length - 1]
    expect(d.log.length).toBeGreaterThan(before)
    expect(r).toMatchObject({ cause: 'timer', via: 'Superset: the next slot' })
    expect(r.detail).toMatch(/^slot 2 of 2, round 1$/)
  })

  it('says so of a sleep it catches up with, as of when it happened', () => {
    const d = desk()
    const ss = parseSuperset(`${d.s.ledgers[0].code} 20, ${d.s.ledgers[1].code} 20`, d.s.ledgers, () => 'ss1')
    if (!ss.ok) throw new Error(ss.error)
    d.act({ type: 'superset/save', superset: ss.superset })
    d.act({ type: 'desk/deploy', mode: 'superset', supersetId: 'ss1' })
    d.act({ type: 'desk/leave', at: now, on: true })
    const { log } = d
    log.length = 0
    d.sleep(2 * 3_600_000)
    d.act({ type: 'desk/back' })
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ cause: 'timer', via: 'Superset: the next slot' })
    // The rest after the first slot is five minutes; opened two hours later, it is not said to have happened now.
    expect(log[0].at).toBe(now + 25 * 60_000)
  })

  it('reads a record back from the file, and refuses what is not one', () => {
    const d = desk()
    const r = d.act({ type: 'desk/select', leisureId: d.stream })!
    expect(switchRecordOf(JSON.parse(JSON.stringify(r)))).toEqual(r)
    expect(switchRecordOf({ id: 'x' })).toBeNull()
    expect(switchRecordOf('nonsense')).toBeNull()
  })
})

describe('a sync that moved the desk', () => {
  const at = (s: MayorlyState, a: Action, t: number, device: string) => reduce(s, a, { now: t, newId: () => `n${t}${Math.random()}`, random: () => 0.5, device })
  /** The Mac's desk on alpha, and the document with it switched to beta by `device`, claimed a second later; `asked`: by an agent, for it. */
  function moved(device: string, name: string, asked?: true) {
    let s = sampleState(now, (() => { let n = 0; return () => `id${++n}` })())
    for (const a of [{ type: 'desk/claim', name: 'MacBook' }, { type: 'entry/capture', text: 'legal: beta' }, { type: 'entry/capture', text: 'legal: alpha', start: true }] as Action[]) s = at(s, a, now, 'mac').state
    const beta = s.entries.find((e) => e.title === 'beta')!.id
    let doc = at(s, { type: 'desk/claim', name, asked }, now + 1000, device).state
    doc = at(doc, { type: 'desk/select', entryId: beta }, now + 1000, device).state
    return { s, doc }
  }
  it('is the agent you asked when it acted as this computer', () => {
    const { s, doc } = moved('mac', 'MacBook', true)
    const a: Action = { type: 'sync/replace', state: doc, agent: 'Claude' }
    const r = at(s, a, now + 1200, 'mac')
    expect(switchRecord(s, r.state, a, r.events, undefined, now, 'r')).toMatchObject({ cause: 'ai', via: 'Asked Claude', asked: 'Claude', from: { title: 'alpha' }, to: { title: 'beta' } })
  })
  it('is the agent, with nothing for the pet to say, when this computer slept through it or it was for another', () => {
    for (const [device, name, late] of [['mac', 'MacBook', 30 * 60_000], ['pc', 'Desktop', 200]] as const) {
      const { s, doc } = moved(device, name, true)
      const a: Action = { type: 'sync/replace', state: doc, agent: 'Claude' }
      const r = at(s, a, now + 1000 + late, 'mac')
      const rec = switchRecord(s, r.state, a, r.events, undefined, now, 'r')
      expect(rec).toMatchObject({ cause: 'ai', via: 'Asked Claude', detail: `on ${name}, through the Mayorly connector` })
      expect(rec?.asked).toBeUndefined()
      if (device === 'mac') continue
      // The clock over there going on from it is no second ask.
      const next = at(doc, { type: 'desk/select', entryId: doc.entries.find((e) => e.title === 'alpha')!.id }, now + 60_000, device).state
      const b: Action = { type: 'sync/replace', state: next }
      const r2 = at(r.state, b, now + 1000 + late + 60_000, 'mac')
      expect(switchRecord(r.state, r2.state, b, r2.events, undefined, now, 'r')).toMatchObject({ cause: 'sync', via: `From ${name}` })
    }
  })
  it('is no switch when a ledger merged elsewhere renames the time on the desk', () => {
    let s = sampleState(now, (() => { let n = 0; return () => `id${++n}` })())
    s = at(s, { type: 'ledger/create', name: 'Plants', code: 'PLT', criterion: 'plants', glyph: 'plant', byClerk: true }, now, 'mac').state
    const [a, b] = [s.ledgers.find((l) => l.name === 'Plants')!.id, s.ledgers[0].id]
    for (const x of [{ type: 'desk/claim', name: 'MacBook' }, { type: 'desk/select', ledgerId: a }] as Action[]) s = at(s, x, now, 'mac').state
    // Ledger time, with nothing open in it.
    expect(deskEnd(s)?.key).toBe(`l:${a}`)
    let doc = at(s, { type: 'desk/claim', name: 'MacBook', asked: true }, now + 1000, 'mac').state
    doc = at(doc, { type: 'ledger/merge', from: a, into: b }, now + 1000, 'mac').state
    expect(deskEnd(doc)?.key).toBe(`l:${b}`)
    const act: Action = { type: 'sync/replace', state: doc, agent: 'Claude' }
    const r = at(s, act, now + 1200, 'mac')
    expect(r.events).toEqual([])
    expect(switchRecord(s, r.state, act, r.events, undefined, now, 'r')).toBeNull()
    // Nor is the tray a ledger that went: time on nothing in particular, and then in one, is a switch.
    const free = at(at(s, { type: 'desk/standDown' }, now, 'mac').state, { type: 'desk/deploy', mode: 'pomodoro', ledgerId: null, entryId: null }, now, 'mac').state
    expect(deskEnd(free)?.key).toBe('l:tray')
    const there = at(at(free, { type: 'desk/claim', name: 'Desktop' }, now + 1000, 'pc').state, { type: 'desk/select', ledgerId: b, entryId: null }, now + 1000, 'pc').state
    const on = at(free, { type: 'sync/replace', state: there }, now + 1200, 'mac')
    expect(switchRecord(free, on.state, { type: 'sync/replace', state: there }, on.events, undefined, now, 'r')).toMatchObject({ from: { key: 'l:tray' }, to: { key: `l:${b}` } })
  })
  it('is the other computer when somebody used that one, even with an agent writing after it', () => {
    const { s, doc } = moved('pc', 'Desktop')
    const a: Action = { type: 'sync/replace', state: doc, agent: 'Claude' }
    const r = at(s, a, now + 1200, 'mac')
    const rec = switchRecord(s, r.state, a, r.events, undefined, now, 'r')
    expect(rec).toMatchObject({ cause: 'sync', via: 'From Desktop' })
    expect(rec?.asked).toBeUndefined()
  })
})
