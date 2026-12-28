import { describe, expect, it } from 'vitest'
import { firstRunState, onDeskId, reduce, type Action, type MayorlyState } from '../core/index'
import { makeTell } from './tell'

const T = 1_800_000_000_000
function world() {
  let n = 0
  let now = T
  const ctx = () => ({ now, newId: () => `i${++n}`, random: () => 0.5, device: 'mac' })
  let s: MayorlyState = firstRunState(T, () => `f${++n}`)
  const act = (a: Action) => { s = reduce(s, a, ctx()).state }
  for (const title of ['Water the ferns', 'Water the tomatoes', 'Book the dentist']) act({ type: 'entry/capture', text: title })
  let asked = 0
  const tell = makeTell({
    state: () => s, now: () => now, act: (as) => as.forEach(act), pickTask: async () => null, tellMakers: async () => null, newId: () => `t${++n}`,
    capture: async (line, landed) => {
      const had = new Set(s.entries.map((e) => e.id))
      act({ type: 'entry/capture', text: line })
      landed(s.entries.filter((e) => !had.has(e.id)).map((e) => ({ type: 'entry/delete', id: e.id })))
    },
    understand: async () => (asked++, []),
  })
  return { tell, state: () => s, later: (ms: number) => { now += ms }, asked: () => asked }
}
const titles = (s: MayorlyState) => s.entries.filter((e) => !e.doneAt).map((e) => e.title)

describe('asked for in words, typed', () => {
  it('does what a command says and answers in words, with a way back', async () => {
    const w = world()
    const r = await w.tell('switch to book the dentist')
    expect(w.state().entries.find((e) => e.id === onDeskId(w.state()))?.title).toBe('Book the dentist')
    expect(r.says).toMatch(/Book the dentist/)
    expect(w.asked()).toBe(0)
    const added = await w.tell('add buy bread')
    expect(added).toMatchObject({ undoes: true })
    expect(titles(w.state())).toContain('buy bread')
    await w.tell('undo')
    expect(titles(w.state())).not.toContain('buy bread')
  })
  it('asks which one, and takes the one picked', async () => {
    const w = world()
    const r = await w.tell('switch to water the')
    expect(r.options?.map((o) => o.title).sort()).toEqual(['Water the ferns', 'Water the tomatoes'])
    const fern = r.options!.find((o) => o.title === 'Water the ferns')!
    await w.tell(fern.title, fern.id)
    expect(onDeskId(w.state())).toBe(fern.id)
  })
  it('forgets what "undo" meant after a while', async () => {
    const w = world()
    await w.tell('add buy bread')
    w.later(11 * 60_000)
    await w.tell('undo')
    expect(titles(w.state())).toContain('buy bread')
  })
})
