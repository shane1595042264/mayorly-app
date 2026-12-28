import { describe, expect, it } from 'vitest'
import { againId, baseOf, cleanPlace, emptyState, mergeStates, migrate, placeNamed, placeSaid, placesKnown, reduce, stepOfPlace, typedPlace, type Action, type MayorlyState, type TaskPlace } from './index'

const NOW = Date.UTC(2026, 11, 28, 14, 47)
let n = 0
const run = (s: MayorlyState, a: Action, now = NOW) => reduce(s, a, { now, newId: () => `i${++n}`, random: () => 0.5, device: 'mac' }).state
/** Made-up points in the sea. */
const shop: TaskPlace = { name: 'Garden centre', lat: 10.5, lng: -40.25, radius: 300, on: 'arrive' }
const home: TaskPlace = { name: 'Home', lat: 11, lng: -41, radius: 100, on: 'leave' }
const two = () => {
  let s = run(emptyState(), { type: 'entry/capture', text: 'Buy soil for the ferns' })
  s = run(s, { type: 'entry/update', id: s.entries[0].id, patch: { place: shop } })
  s = run(s, { type: 'entry/capture', text: 'Take the bottles along' }, NOW + 1000)
  return run(s, { type: 'entry/update', id: s.entries[1].id, patch: { place: home } })
}

describe('a place a task rings at', () => {
  it('is a name, a point and a circle, or nothing', () => {
    expect(cleanPlace({ name: '  Garden \n centre ', lat: 10.123456789, lng: -40, radius: 5, on: 'x' })).toEqual({ name: 'Garden centre', lat: 10.12346, lng: -40, radius: 100, on: 'arrive' })
    expect(cleanPlace({ ...shop, radius: 90_000 })?.radius).toBe(1000)
    expect(cleanPlace({ name: 'x', lat: 1, lng: 1 })?.radius).toBe(300)
    for (const bad of [null, undefined, 'Home', {}, { ...shop, name: ' ' }, { ...shop, lat: 91 }, { ...shop, lng: Number.NaN }, { ...shop, lat: '10' }]) expect(cleanPlace(bad)).toBeNull()
    expect([stepOfPlace(100).id, stepOfPlace(240).id, stepOfPlace(700).id]).toEqual(['here', 'around', 'hood'])
  })

  it('stands on a task, comes off it, and is put right in a save', () => {
    let s = two()
    expect(s.entries.map((e) => placeSaid(e.place!))).toEqual(['arriving at Garden centre', 'leaving Home'])
    s = run(s, { type: 'entry/update', id: s.entries[0].id, patch: { place: { ...shop, lat: 400 } } })
    expect(s.entries[0]).not.toHaveProperty('place')
    expect(run(s, { type: 'entry/update', id: s.entries[1].id, patch: { place: null } }).entries[1]).not.toHaveProperty('place')
    const saved = JSON.parse(JSON.stringify(two())) as MayorlyState
    ;(saved.entries[0].place as { radius: number }).radius = 7
    ;(saved.entries[1] as { place: unknown }).place = 'Home'
    expect(migrate(saved)!.entries.map((e) => e.place)).toEqual([{ ...shop, radius: 100 }, null])
  })

  it('is known again by its name once a task has had it, the newest first', () => {
    let s = two()
    expect(placesKnown(s).map((p) => p.name)).toEqual(['Home', 'Garden centre'])
    // One in the trash is remembered for as long as it lies there.
    s = run(s, { type: 'entry/delete', id: s.entries[0].id })
    expect(placeNamed(s, 'garden  CENTRE')).toEqual(shop)
    expect([placeNamed(s, 'garden'), placeNamed(s, '')]).toEqual([null, null])
    expect(typedPlace(s, 'leaving garden centre')).toEqual({ ...shop, on: 'leave' })
    expect(typedPlace(s, 'when I get to the garden centre')).toBeUndefined()
    expect(typedPlace(s, 'when I get home')).toEqual({ ...home, on: 'arrive' })
    expect(typedPlace(s, 'arriving at Home')).toEqual({ ...home, on: 'arrive' })
    expect(typedPlace(s, 'Home')).toEqual(home)
    expect([typedPlace(s, ''), typedPlace(s, 'none'), typedPlace(s, 'the moon')]).toEqual([null, null, undefined])
  })

  it('goes with a copy and with the next one of a task that comes back', () => {
    let s = two()
    const { id } = s.entries[0]
    expect(run(s, { type: 'entry/duplicate', id }).entries.at(-1)!.place).toEqual(shop)
    s = run(s, { type: 'entry/update', id, patch: { repeat: { every: 'day', n: 1 }, due: NOW } })
    s = run(s, { type: 'entry/complete', id })
    expect(s.entries.find((e) => e.id.startsWith(againId(id, '')))!.place).toEqual(shop)
  })

  it('goes through a merge whole: never the name of one with the point of another', () => {
    const was = two()
    const { id } = was.entries[0]
    const set = (place: TaskPlace) => run(was, { type: 'entry/update', id, patch: { place } })
    const both = mergeStates(set({ ...shop, name: 'Market', lat: 12 }), set({ ...shop, radius: 1000 }), NOW, 'mac', baseOf(was)).entries[0].place
    expect(both).toEqual({ ...shop, radius: 1000 })
    expect(mergeStates(set(home), was, NOW, 'mac', baseOf(was)).entries[0].place).toEqual(home)
  })

  it('is never read out of a line: "at Home" is part of what somebody wrote', () => {
    const s = run(two(), { type: 'entry/capture', text: 'water the ferns at Home' })
    expect(s.entries.at(-1)).toMatchObject({ title: 'water the ferns at Home' })
    expect(s.entries.at(-1)).not.toHaveProperty('place')
  })
})
