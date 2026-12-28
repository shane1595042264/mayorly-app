import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'
import { deskMoment, deskWords, stepIn } from './a11y'

const T0 = Date.UTC(2026, 0, 5, 15)
const MIN = 60_000
const play = (s: MayorlyState, at: number, ...actions: Action[]) => {
  let n = 0
  return actions.reduce((x, a) => reduce(x, a, { now: at, newId: () => `${at}-${n++}`, random: () => 0.5, device: 'mac' }).state, s)
}

describe('the desk in words', () => {
  const start = () => {
    let s = play(emptyState(), T0, { type: 'ledger/create', name: 'Home', criterion: 'the house' } as Action)
    s = play(s, T0, { type: 'entry/capture', text: 'Water the ferns' } as Action, { type: 'entry/capture', text: 'Book the dentist' } as Action)
    return s
  }
  it('says the task and whole minutes, the hold, the rest with what follows it, and an idle desk', () => {
    let s = start()
    expect(deskWords(s, T0)).toBe('The desk is idle')
    const ferns = s.entries.find((e) => e.title === 'Water the ferns')!
    s = play(s, T0, { type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, autoStartRest: true } } as Action, { type: 'desk/deploy', mode: 'pomodoro', entryId: ferns.id } as Action)
    expect(deskWords(s, T0)).toBe('Focus: Water the ferns, 25 minutes left')
    expect(deskWords(s, T0 + 24.2 * MIN)).toBe('Focus: Water the ferns, 1 minute left')
    expect(deskWords(s, T0 + 24.8 * MIN)).toBe('Focus: Water the ferns, under a minute left')
    const held = play(s, T0 + MIN, { type: 'desk/pause' })
    expect(deskWords(held, T0 + MIN)).toBe('On hold: Water the ferns')
    const rest = play(s, T0 + 25 * MIN, { type: 'desk/tick' })
    expect(rest.desk.block?.kind).toBe('rest')
    if (rest.desk.status === 'running') expect(deskWords(rest, T0 + 25 * MIN)).toBe('Rest, 5 minutes left, then Water the ferns')
    else expect(deskWords(rest, T0 + 25 * MIN)).toBe('Next: Rest. It waits for you to start it')
  })
  it('is news when the task, the block or the hold changes, and never as the clock runs', () => {
    let s = start()
    const [a, b] = s.entries
    const idle = deskMoment(s)
    s = play(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: a.id } as Action)
    const on = deskMoment(s)
    expect(on).not.toBe(idle)
    expect(deskMoment(play(s, T0 + 3 * MIN, { type: 'desk/tick' }))).toBe(on)
    expect(deskMoment(play(s, T0 + MIN, { type: 'entry/update', id: a.id, patch: { title: 'Water all the ferns' } }))).toBe(on)
    expect(deskMoment(play(s, T0 + MIN, { type: 'desk/pause' }))).not.toBe(on)
    expect(deskMoment(play(s, T0 + MIN, { type: 'desk/select', entryId: b.id } as Action))).not.toBe(on)
  })
})

describe('a row of tabs or a list that is one stop', () => {
  it('goes round at both ends, home and to the end, and leaves every other key', () => {
    expect(['ArrowRight', 'ArrowLeft', 'Home', 'End', 'ArrowDown', 'a'].map((k) => stepIn(k, 6, 7))).toEqual([0, 5, 0, 6, null, null])
    expect(stepIn('ArrowLeft', 0, 7)).toBe(6)
    expect(['ArrowUp', 'ArrowDown', 'ArrowRight'].map((k) => stepIn(k, 0, 3, 'column'))).toEqual([2, 1, null])
    expect(stepIn('Home', 0, 0)).toBeNull()
  })
})
