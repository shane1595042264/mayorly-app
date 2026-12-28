import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type Filing, type MayorlyState } from './index'

// A line that brings its notes along: a page or some words from another app, with the address they are from.

const NOW = Date.UTC(2026, 11, 28, 15, 0)
let n = 0
const ctx = () => ({ now: NOW, newId: () => `n${++n}`, random: () => 0.5, device: 'mac-1' })
const run = (s: MayorlyState, ...actions: Action[]) => actions.reduce((x, a) => reduce(x, a, ctx()).state, s)
const base = run(emptyState(), { type: 'ledger/create', id: 'home', name: 'Home', code: 'HOM', criterion: 'Around the house', glyph: 'house' })
const FROM = 'From Repotting ferns\nhttps://example.com/ferns'
const read = (over: Partial<Filing>): Filing => ({ ledgerId: null, estimateMin: null, title: 'Repot the fern', log: 'filed', ...over })

describe('a captured line with notes', () => {
  it('has them as the notes of the task, wherever it went, and none where none came', () => {
    const e = run(base, { type: 'entry/capture', text: 'home: repot the fern ~20', notes: ` ${FROM}\n` }).entries[0]
    expect([e.title, e.ledgerId, e.estimateMin, e.notes]).toEqual(['repot the fern', 'home', 20, FROM])
    expect(run(base, { type: 'entry/capture', text: 'repot the fern', notes: FROM, filing: read({ ledgerId: 'home' }) }).entries[0].notes).toBe(FROM)
    expect(run(base, { type: 'entry/capture', text: 'repot the fern' }).entries[0].notes).toBeUndefined()
  })
  it('keeps them on the couch, after what is written there already, and once', () => {
    const line: Action = { type: 'entry/capture', text: 'couch: Chess', notes: FROM }
    const s = run(base, line)
    expect(s.leisure[0].notes).toBe(FROM)
    const again = run(s, { type: 'entry/note', id: s.leisure[0].id, text: 'Two games' }, line, line)
    expect(again.leisure.map((x) => x.notes)).toEqual([`Two games\n${FROM}`])
  })
  it('is a task where the clerk would make a chore of it, which has no notes; said by hand it is a chore', () => {
    const s = run(base, { type: 'entry/capture', text: 'repot the fern', notes: FROM, filing: read({ chore: {} }) })
    expect([s.entries[0]?.notes, (s.chores ?? []).length]).toEqual([FROM, 0])
    expect((run(base, { type: 'entry/capture', text: 'chore: repot the fern', notes: FROM }).chores ?? []).map((c) => c.title)).toEqual(['repot the fern'])
  })
  it('never keeps more of them than notes hold', () => {
    expect(run(base, { type: 'entry/capture', text: 'fern', notes: 'a'.repeat(5000) }).entries[0].notes).toHaveLength(2000)
  })
})
