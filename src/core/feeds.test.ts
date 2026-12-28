import { describe, expect, it } from 'vitest'
import { cleanReaders, emptyState, FEEDS_CAP, mergeStates, quietReaders, READER_KEEP_MS, readersOf, reduce, withReaders, type Action, type MayorlyState } from './index'

const NOW = Date.UTC(2026, 11, 28, 15)
const HOUR = 3_600_000
let made = 0
const act = (s: MayorlyState, a: Action, device = 'mac', now = NOW) => reduce(s, a, { now, newId: () => `n${++made}`, random: () => 0.5, device }).state
const reads = (at: number, ...cals: string[]) => ({ at, from: "Dana's Mac", cals })
const home = (s = emptyState()) => act(s, { type: 'calendar/feed-add', id: 'h', label: 'Home', titles: true, by: { mac: reads(NOW, 'k1') }, color: '#1badf8' })
const read = (s: MayorlyState, id = 'h') => act(s, { type: 'calendar/external', feedId: id, events: [{ id: `${id}:a:1`, feedId: id, title: 'Dentist', start: NOW + HOUR, end: NOW + 2 * HOUR, allDay: false, free: false }], fetchedAt: NOW, error: null })

describe('a calendar that devices read themselves', () => {
  it('says who reads it, and only a colour that is one', () => {
    expect(home().calendar.feeds).toEqual([{ id: 'h', label: 'Home', titles: true, createdAt: NOW, lastFetchedAt: null, error: null, by: { mac: reads(NOW, 'k1') }, own: true, color: '#1badf8' }])
    const odd = act(emptyState(), { type: 'calendar/feed-add', id: 'h', label: 'Home', titles: true, color: 'red; x' })
    expect(odd.calendar.feeds).toEqual([{ id: 'h', label: 'Home', titles: true, createdAt: NOW, lastFetchedAt: null, error: null }])
    // Read by nobody, it is none.
    expect(act(emptyState(), { type: 'calendar/feed-add', id: 'h', label: 'Home', titles: true, by: { mac: reads(NOW) } }).calendar.feeds).toEqual([])
  })

  it('goes with the last device that reads it, and its events with it', () => {
    let s = read(home())
    s = act(s, { type: 'calendar/feed-update', id: 'h', patch: { by: { 'phone-1': reads(NOW, 'k2') } } })
    s = act(s, { type: 'calendar/feed-update', id: 'h', patch: { by: { mac: reads(NOW + 1) } } })
    expect([readersOf(s.calendar.feeds[0]).map(([id]) => id), s.calendar.external.length]).toEqual([['phone-1'], 1])
    s = act(s, { type: 'calendar/feed-update', id: 'h', patch: { by: { 'phone-1': reads(NOW + 1) } } })
    expect([s.calendar.feeds, s.calendar.external]).toEqual([[], []])
  })

  it('one with an address or a sign-in stays when a device stops reading it', () => {
    let s = act(emptyState(), { type: 'calendar/feed-add', id: 'g', label: 'Google', titles: true })
    s = act(s, { type: 'calendar/feed-update', id: 'g', patch: { by: { mac: reads(NOW, 'k1') } } })
    s = act(s, { type: 'calendar/feed-update', id: 'g', patch: { by: { mac: reads(NOW + 1) } } })
    expect(s.calendar.feeds).toHaveLength(1)
    // The sign-in goes and a phone still reads it: from then on it is the phone's.
    s = act(s, { type: 'calendar/feed-update', id: 'g', patch: { own: true, by: { 'phone-1': reads(NOW, 'k2') } } })
    expect(s.calendar.feeds[0].own).toBe(true)
  })

  it(`holds ${FEEDS_CAP} calendars at most`, () => {
    let s = emptyState()
    for (let i = 0; i <= FEEDS_CAP; i++) s = act(s, { type: 'calendar/feed-add', id: `f${i}`, label: `Cal ${i}`, titles: true })
    expect(s.calendar.feeds).toHaveLength(FEEDS_CAP)
  })

  it('takes of each device its later word, and nothing that is none', () => {
    expect(withReaders({ a: reads(5, 'x'), b: reads(5, 'y') }, { a: reads(4), c: reads(1, 'z') })).toEqual({ a: reads(5, 'x'), b: reads(5, 'y'), c: reads(1, 'z') })
    expect(withReaders(undefined, undefined)).toBeUndefined()
    expect(cleanReaders({ a: { at: 1, from: '  A  Mac ', cals: ['b', 'a', 'a', 3, ''] }, b: { cals: [] }, c: null, d: { at: 'x' } })).toEqual({ a: { at: 1, from: 'A Mac', cals: ['a', 'b'] } })
    expect(cleanReaders('no')).toEqual({})
  })

  it('knows who was not heard of for too long', () => {
    const by = { mac: reads(NOW, 'k1'), old: reads(NOW - READER_KEEP_MS - 1, 'k2'), left: reads(0) }
    expect(quietReaders({ by }, 'mac', NOW)).toEqual({ old: { ...reads(NOW - READER_KEEP_MS), cals: [] } })
    expect(quietReaders({ by }, 'old', NOW)).toBeNull()
  })
})

describe('two copies of who reads what', () => {
  it('both devices stay on it, and one that stopped is not brought back', () => {
    const base = act(home(), { type: 'calendar/feed-update', id: 'h', patch: { by: { 'phone-1': reads(NOW, 'k2') } } })
    const mac = act(base, { type: 'calendar/feed-update', id: 'h', patch: { by: { mac: reads(NOW + 1) } } })
    const phone = act(base, { type: 'calendar/feed-update', id: 'h', patch: { by: { 'phone-1': reads(NOW + 2, 'k2', 'k3') } } }, 'phone-1')
    for (const b of [base, null]) expect(readersOf(mergeStates(mac, phone, b && NOW, 'mac', b).calendar.feeds[0]).map(([id, r]) => [id, r.cals])).toEqual([['phone-1', ['k2', 'k3']]])
  })

  it('stopped on both at once, it is gone', () => {
    const base = read(act(home(), { type: 'calendar/feed-update', id: 'h', patch: { by: { 'phone-1': reads(NOW, 'k2') } } }))
    const stop = (id: string) => act(base, { type: 'calendar/feed-update', id: 'h', patch: { by: { [id]: reads(NOW + 1) } } })
    const { feeds, external } = mergeStates(stop('mac'), stop('phone-1'), NOW, 'mac', base).calendar
    expect([feeds, external]).toEqual([[], []])
  })

  it('taken off on another computer it stays off, though the Mac went on reading it; a device that begins to read it keeps it', () => {
    const base = read(home())
    const off = act(base, { type: 'calendar/feed-remove', id: 'h' }, 'pc')
    const again = act(base, { type: 'calendar/feed-update', id: 'h', patch: { by: { mac: reads(NOW + 9, 'k1') } } })
    expect(mergeStates(again, off, NOW, 'mac', base).calendar.feeds).toEqual([])
    const begins = act(base, { type: 'calendar/feed-update', id: 'h', patch: { by: { 'phone-1': reads(NOW + 9, 'k2') } } }, 'phone-1')
    expect(mergeStates(begins, off, NOW, 'phone-1', base).calendar.feeds).toHaveLength(1)
  })
})

describe('a task that came out of Reminders', () => {
  it('rings when it did there, unless that is over, and where it did', () => {
    const item = { title: 'Water the ferns', ledgerId: null, notes: '', due: NOW + 5 * HOUR, notBefore: null, checklist: [], estimateMin: null, rush: false }
    const place = { name: 'Home', lat: 41.9, lng: -87.6, radius: 100, on: 'arrive' as const }
    const s = act(emptyState(), { type: 'entry/import', items: [{ ...item, id: 'a', remindAt: NOW + HOUR, place }, { ...item, id: 'b', title: 'Dishes', remindAt: NOW - HOUR }, { ...item, id: 'c', title: 'Done', doneAt: NOW - HOUR, remindAt: NOW + HOUR, place }] })
    expect(s.entries.map((e) => [e.title, e.remindAt ?? null, e.place?.name ?? null])).toEqual([['Water the ferns', NOW + HOUR, 'Home'], ['Dishes', null, null], ['Done', null, null]])
  })
})
