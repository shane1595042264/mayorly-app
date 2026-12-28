import { describe, expect, it } from 'vitest'
import { firstRunState, reduce, type Action } from '@core/index'
import { aimedOf, hoursTyped, recordOf, stretchOf } from './record'

const MIN = 60_000

describe('the hours a week a ledger is meant to have', () => {
  it('stand beside its time in a week, last and with none where it had none yet, and in no other stretch', () => {
    const now = new Date(2026, 11, 16, 9).getTime()
    let n = 0
    const ctx = { now, newId: () => `id-${++n}`, random: () => 0.5, device: 'phone' }
    let s = firstRunState(now, ctx.newId)
    const run = (a: Action, t = now) => (s = reduce(s, a, { ...ctx, now: t }).state)
    run({ type: 'ledger/create', id: 'home', name: 'Home', criterion: '', glyph: 'house' })
    run({ type: 'ledger/create', id: 'study', name: 'Study', criterion: '', glyph: 'book' })
    run({ type: 'ledger/create', id: 'garden', name: 'Garden', criterion: '', glyph: 'plant' })
    run({ type: 'ledger/update', id: 'home', patch: { aimMin: 120 } })
    run({ type: 'ledger/update', id: 'garden', patch: { aimMin: 60 } })
    run({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: 'study' })
    run({ type: 'desk/standDown' }, now + 20 * MIN)
    run({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: 'home' }, now + 20 * MIN)
    run({ type: 'desk/standDown' }, now + 30 * MIN)
    const at = now + 60 * MIN
    const rows = (span: 'day' | 'week' | 'month') => aimedOf(s, span, recordOf(s, stretchOf(span, at), at)).map((b) => [b.ledgerId, b.focusMs / MIN, b.aimMs / MIN])
    expect(rows('week')).toEqual([['study', 20, 0], ['home', 10, 120], ['garden', 0, 60]])
    expect(rows('day')).toEqual([['study', 20, 0], ['home', 10, 0]])
    expect(rows('month')).toEqual([['study', 20, 0], ['home', 10, 0]])
  })

  it('are read as they are typed', () => {
    expect(['', ' ', '5', '2.5', '2,5', '.5', '0', '100', '1.67'].map(hoursTyped)).toEqual([null, null, 300, 150, 150, 30, null, 6000, 100])
    for (const no of ['five', '-3', '101', '1:30', '.', '1e3', ',']) expect(hoursTyped(no)).toBe(undefined)
  })
})
