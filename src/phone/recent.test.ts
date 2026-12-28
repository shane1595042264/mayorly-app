import { describe, expect, it } from 'vitest'
import { reduce, sampleState } from '@core/index'
import { agoLabel, recentlyAdded, recentOf } from './recent'

const NOW = Date.UTC(2026, 11, 21, 15, 0)
const MIN = 60_000

describe('recently added', () => {
  const state = () => {
    let n = 0
    const s = sampleState(NOW - 30 * 86_400_000, () => `id${++n}`)
    for (const e of s.entries) e.createdAt = NOW - 30 * 86_400_000
    s.leisure = []
    s.calendar.events = []
    return s
  }

  it('lists the newest first, wherever each thing is now', () => {
    const s = state()
    const base = { order: 0, estimateMin: null, notes: undefined } as unknown as (typeof s.entries)[number]
    const lgl = s.ledgers[0]
    s.entries.push({ ...base, id: 'sorted', title: 'renew the lease', ledgerId: lgl.id, createdAt: NOW - 3 * MIN, doneAt: null, clerkFiled: { ledgerId: lgl.id, model: 'm', confidence: 'unsure' } })
    s.entries.push({ ...base, id: 'tray', title: 'buy stamps', ledgerId: null, createdAt: NOW - 2 * MIN, doneAt: null, clerkFiled: undefined })
    s.leisure.push({ id: 'game', title: 'Hades', createdAt: NOW - 10 * MIN, archivedAt: null, cues: [] })
    s.calendar.events.push({ id: 'ev', title: 'Dentist', origin: 'user', entryId: null, start: NOW + 26 * 60 * MIN, end: NOW + 27 * 60 * MIN, createdAt: NOW - MIN, seq: 0 })
    s.calendar.events.push({ id: 'pin', title: 'a pin', origin: 'user', entryId: 'sorted', start: NOW, end: NOW + 30 * MIN, createdAt: NOW, seq: 0 })
    expect(recentlyAdded(s, NOW).map((r) => [r.kind, r.id])).toEqual([['event', 'ev'], ['entry', 'tray'], ['entry', 'sorted'], ['couch', 'game']])
    // A chore is among them, with how often.
    const with_ = reduce(s, { type: 'chore/add', title: 'Water the ferns', repeat: { every: 'week', n: 1, days: [1] } }, { now: NOW, newId: () => 'c', random: () => 0.5, device: 'here' }).state
    expect(recentlyAdded(with_, NOW)[0]).toMatchObject({ kind: 'chore', title: 'Water the ferns', often: 'every Monday' })
    expect(recentlyAdded(s, NOW).find((r) => r.id === 'sorted')).toMatchObject({ ledgerId: lgl.id, guess: true })
    // Moved by hand since: no longer the clerk's guess.
    const moved = structuredClone(s)
    moved.entries.find((e) => e.id === 'sorted')!.ledgerId = s.ledgers[1].id
    expect(recentlyAdded(moved, NOW).find((r) => r.id === 'sorted')).toMatchObject({ guess: false })
  })

  it('knows how much a task matters and what it stands under', () => {
    const ctx = { now: NOW, newId: () => 'fern', random: () => 0.5, device: 'here' }
    const s = state()
    const under = reduce(s, { type: 'section/add', ledgerId: s.ledgers[0].id, name: 'Garden' }, ctx).state
    const sectionId = under.ledgers[0].sections![0].id
    const now = reduce(under, { type: 'entry/add', title: 'water the ferns', ledgerId: s.ledgers[0].id, estimateMin: null, level: 2, sectionId }, ctx).state
    expect(recentlyAdded(now, NOW)[0]).toMatchObject({ title: 'water the ferns', level: 2, sectionId })
  })

  it('looks back a week, at most as many as asked', () => {
    const s = state()
    expect(recentlyAdded(s, NOW)).toEqual([])
    for (let i = 0; i < 8; i++) s.entries.push({ ...({} as (typeof s.entries)[number]), id: `e${i}`, title: `line ${i}`, ledgerId: null, doneAt: null, createdAt: NOW - i * MIN })
    expect(recentlyAdded(s, NOW).map((r) => r.id)).toEqual(['e0', 'e1', 'e2', 'e3', 'e4'])
    expect(recentlyAdded(s, NOW + 8 * 86_400_000)).toEqual([])
  })

  it('tells of a few by their ids alone, and nothing of one that is gone', () => {
    const s = state()
    for (let i = 0; i < 3; i++) s.entries.push({ ...({} as (typeof s.entries)[number]), id: `e${i}`, title: `line ${i}`, ledgerId: null, doneAt: null, createdAt: NOW - i * MIN })
    expect(recentOf(s, ['e2', 'e0', 'gone']).map((r) => r.title)).toEqual(['line 0', 'line 2'])
  })

  it('says how long ago in plain words', () => {
    expect([0, 30_000, 5 * MIN, 59 * MIN, 2 * 60 * MIN, 25 * 60 * MIN, 3 * 24 * 60 * MIN].map((d) => agoLabel(NOW - d, NOW))).toEqual(['just now', 'just now', '5 min ago', '59 min ago', '2 h ago', 'yesterday', '3 days ago'])
  })
})
