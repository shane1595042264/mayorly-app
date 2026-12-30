import { expect, it, vi } from 'vitest'
import { HOW, STORED } from '../shared/words'

const here = vi.hoisted(() => ({ web: false, android: false }))
vi.mock('./platform', () => here)
const load = async (is: Partial<typeof here>) => {
  Object.assign(here, { web: false, android: false }, is)
  vi.resetModules()
  return import('./helphere')
}

it('has words of its own only for what there is, as plain as the others', async () => {
  const { androidHow, webHow, webKept } = await load({})
  for (const id of [...Object.keys(androidHow), ...Object.keys(webHow)]) expect(HOW.map((h) => h.id), id).toContain(id)
  for (const what of Object.keys(webKept)) expect(STORED.map((x) => x.what)).toContain(what)
  for (const t of [...Object.values(androidHow), ...Object.values(webHow), ...Object.values(webKept)]) {
    expect(t).not.toMatch(/[\u2013\u2014{!]/)
    expect(t).toMatch(/\.$/)
  }
})

it('says nothing of an iPhone in a browser or on Android, but that one rings at a place', async () => {
  for (const is of [{ web: true }, { android: true }]) {
    const { howHere, keptHere } = await load(is)
    expect(howHere).toHaveLength(HOW.length)
    for (const h of howHere) if (h.id !== 'place') expect(h.phone, h.id).not.toMatch(is.web ? /iPhone|Siri|iCloud|thumb|Tap the white/ : /iPhone|Siri|iCloud/)
    for (const x of keptHere) expect(x.phone, x.what).not.toMatch(/iPhone/)
  }
  const { howHere, keptHere } = await load({})
  expect(howHere).toEqual(HOW)
  expect(keptHere).toEqual(STORED)
})
