import { describe, expect, it } from 'vitest'
import './frozen.setup'
import { migrate, reduce, sampleState, syncContent, type Action, type MayorlyState } from './index'

// Which computers of an account listen for commands, as each says of itself (ears.ts).

const T0 = Date.parse('2026-12-23T15:00:00Z')
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, a: Action, device: string, now: number) => reduce(s, a, { now, newId: () => `e${++n}`, random: () => 0.5, device }).state
const ear = (s: MayorlyState, device: string, now: number, on: boolean, as?: 'stranger' | 'learning' | 'talking') => run(s, { type: 'voice/ear', on, as }, device, now)
const start = () => sampleState(T0 - 60 * MIN, () => `s${++n}`)

describe('what each computer says of its voice', () => {
  it('is its own word, news each time, also from a clock that was put back; the desk and its words stay as they were', () => {
    const s = run(start(), { type: 'desk/claim', name: 'PC' }, 'pc', T0)
    const on = ear(s, 'mac', T0 + MIN, true)
    expect(on.ears).toEqual({ mac: { at: T0 + MIN, on: true } })
    expect([on.desk, on.words]).toEqual([s.desk, s.words])
    const heard = ear(on, 'mac', T0, true, 'stranger')
    expect(heard.ears!.mac).toEqual({ at: T0 + MIN + 1, on: true, as: 'stranger' })
    expect(ear(heard, 'mac', T0 + 2 * MIN, false).ears!.mac).toEqual({ at: T0 + 2 * MIN, on: false })
    // A push goes by it: the other computer waits to hear.
    expect(syncContent(on, 'mac')).not.toBe(syncContent(s, 'mac'))
  })

  it('goes to the others by a sync of either kind, the later word of each winning', () => {
    const s = start()
    const mac = ear(s, 'mac', T0 + 3 * MIN, true)
    const pc = ear(ear(s, 'mac', T0, false), 'pc', T0 + MIN, true)
    for (const [here, there] of [[mac, pc], [pc, mac]]) for (const a of [{ type: 'sync/replace', state: there }, { type: 'sync/merge', state: there, syncedAt: T0 - MIN }] as Action[]) {
      expect(run(here, a, 'mac', T0 + 4 * MIN).ears).toEqual({ mac: { at: T0 + 3 * MIN, on: true }, pc: { at: T0 + MIN, on: true } })
    }
    // From an account no computer has listened in, nothing is taken away, and nothing is made up.
    expect(run(mac, { type: 'sync/replace', state: s }, 'mac', T0 + 4 * MIN).ears).toEqual(mac.ears)
    expect(run(s, { type: 'sync/replace', state: s }, 'mac', T0).ears).toBeUndefined()
  })

  it('is kept for the few heard of last, and what is no such word is dropped as a save is read', () => {
    let s = start()
    for (let i = 0; i < 12; i++) s = ear(s, `computer-${i}`, T0 + i * MIN, true)
    expect(Object.keys(s.ears!).sort()).toEqual(['computer-10', 'computer-11', 'computer-4', 'computer-5', 'computer-6', 'computer-7', 'computer-8', 'computer-9'])
    const raw = { ...JSON.parse(JSON.stringify(start())), ears: { a: { at: T0, on: true }, b: { at: 'now', on: true }, c: null, d: { at: T0 } } }
    expect(migrate(raw)!.ears).toEqual({ a: { at: T0, on: true } })
    expect(migrate({ ...raw, ears: 'all' })!.ears).toBeUndefined()
  })
})
