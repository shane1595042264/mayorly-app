import { describe, expect, it } from 'vitest'
import { emptyState, reduce, sampleState, type Action, type MayorlyState } from '../core/index'
import { besideOf, countOf, lookAt, MOST, sameLists, sizeWord, whyOf } from './copies'

const NOW = Date.UTC(2026, 11, 22, 15)
let n = 0
const some = (): MayorlyState => sampleState(NOW, () => `id-${n++}`)

describe('what a copy is', () => {
  it('is known by its name', () => {
    expect(['mayorly-day-2026-12-26.json', 'mayorly-before-sync-2026-12-26T09-00-00-000Z.json', 'mayorly-before-restore-x.json', 'mayorly-before-lunch-x.json', 'notes.json'].map(whyOf)).toEqual(['day', 'before-sync', 'before-restore', null, null])
  })

  it('is counted as it lies there, an older app\'s too, and what is none is not', () => {
    expect(countOf({ entries: [{ doneAt: null }, { doneAt: 4 }, {}] })).toEqual({ tasks: 3, open: 2 })
    expect([countOf(null), countOf({}), countOf({ entries: 'x' })]).toEqual([null, null, null])
    expect([sizeWord(12), sizeWord(184_400), sizeWord(2_345_678)]).toEqual(['1 kB', '184 kB', '2.3 MB'])
  })
})

describe('what is in one beside what is here', () => {
  it('is nothing where the two are the same', () => {
    const s = some()
    expect(sameLists(lookAt(s, s))).toBe(true)
  })

  it('is told by title, of everything one writes down, with where it was', () => {
    const plain = some()
    const ferns: Action = { type: 'entry/add', title: 'water the ferns', ledgerId: plain.ledgers[0].id, estimateMin: 10 }
    const s = { ...reduce(plain, ferns, { now: NOW, newId: () => `id-${n++}`, random: () => 0.5, device: 'mac' }).state, chores: [{ id: 'chore:dishes', title: 'Dishes', createdAt: NOW, seq: 1, askedAt: null, doneAt: null, removedAt: null }] }
    const bare = { ...emptyState(), settings: s.settings }
    const look = lookAt(s, bare)
    expect([...new Set(look.back.map((x) => x.what))]).toEqual(expect.arrayContaining(['task', 'ledger', 'chore']))
    const task = look.back.find((x) => x.what === 'task' && s.entries.some((e) => e.id === x.id && e.ledgerId))!
    expect(besideOf(task)).toContain(s.ledgers.find((l) => l.id === s.entries.find((e) => e.id === task.id)!.ledgerId)!.name)
    expect(look.gone).toEqual([])
    expect(lookAt(bare, s).gone).toHaveLength(Math.min(MOST, look.of.back))
  })

  it('shows two hundred of each and says how many there are', () => {
    const s = some()
    const many = { ...s, entries: Array.from({ length: 260 }, (_, i) => ({ ...s.entries[0], id: `m${i}`, title: `dishes ${i}` })) }
    const look = lookAt(many, { ...s, entries: [] })
    expect([look.back.length, look.of.back]).toEqual([MOST, 260])
  })
})
