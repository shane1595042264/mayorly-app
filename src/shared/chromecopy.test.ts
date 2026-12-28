import { describe, expect, it } from 'vitest'
import { STORE_ID, STORE_URL, chromeStatus, copiesOf, copyName, extensionIdOf, heardFrom, pairing, pairQuestion, refusedOf, type ChromeCopy } from './chromecopy'

const HAND = 'abcdefghijklmnopabcdefghijklmnop'
const T0 = 1_797_900_000_000
const HOUR = 3_600_000

describe('which copy of the extension spoke', () => {
  it('reads the id off the Origin Chrome puts on its posts, and off nothing else', () => {
    expect(extensionIdOf(`chrome-extension://${STORE_ID}`)).toBe(STORE_ID)
    for (const no of [undefined, null, '', 'https://claude.ai', 'chrome-extension://', `chrome-extension://${STORE_ID}x`, `https://${STORE_ID}`, 'chrome-extension://ABCDEFGHIJKLMNOPABCDEFGHIJKLMNOP', ['chrome-extension://']]) expect(extensionIdOf(no)).toBeNull()
  })

  it("has the store's page for the store's id", () => {
    expect(STORE_ID).toMatch(/^[a-p]{32}$/)
    expect(STORE_URL).toBe(`https://chromewebstore.google.com/detail/mayorly/${STORE_ID}`)
  })

  it('keeps each copy by its id, the last heard first, with when it was first heard', () => {
    let c = heardFrom([], STORE_ID, '1.13.0', T0)
    c = heardFrom(c, HAND, '1.12.0', T0 + 1000)
    c = heardFrom(c, STORE_ID, null, T0 + 2000)
    expect(c).toEqual([
      { id: STORE_ID, version: '1.13.0', since: T0, at: T0 + 2000 },
      { id: HAND, version: '1.12.0', since: T0 + 1000, at: T0 + 1000 },
    ])
    // A new version of the same copy.
    expect(heardFrom(c, STORE_ID, '1.14.0', T0 + 3000)[0]).toEqual({ id: STORE_ID, version: '1.14.0', since: T0, at: T0 + 3000 })
  })

  it('holds a few copies at most', () => {
    let c: ChromeCopy[] = []
    for (let i = 0; i < 12; i++) c = heardFrom(c, `${'abcdefghijkl'[i]}`.repeat(32), '1.0.0', T0 + i)
    expect(c).toHaveLength(6)
    expect(c[0].id).toBe('l'.repeat(32))
  })

  it('reads what an older Mayorly saved, and gives it up to the first copy that names itself', () => {
    const old = copiesOf({ version: '1.13.0', at: T0 })
    expect(old).toEqual([{ id: null, version: '1.13.0', since: T0, at: T0 }])
    expect(chromeStatus(old, T0 + HOUR)).toEqual({ version: '1.13.0', at: T0, from: null, both: false })
    const now = heardFrom(old, STORE_ID, null, T0 + HOUR)
    expect(now).toEqual([{ id: STORE_ID, version: '1.13.0', since: T0, at: T0 + HOUR }])
  })

  it('reads its own file back, and nothing out of a broken one', () => {
    const c = heardFrom(heardFrom([], HAND, '1.12.0', T0), STORE_ID, '1.13.0', T0 + 5)
    expect(copiesOf(JSON.parse(JSON.stringify({ copies: c })))).toEqual(c)
    for (const bad of [null, undefined, 7, 'x', {}, { copies: 'x' }, { copies: [null, 3, { version: 1, at: 2 }, { version: '1' }] }, { version: '1.0.0' }]) expect(copiesOf(bad)).toEqual([])
    expect(copiesOf({ copies: [{ id: 'not an id', version: '1.0.0', at: 5 }] })).toEqual([{ id: null, version: '1.0.0', since: 5, at: 5 }])
  })
})

describe('who gets the key', () => {
  it("is the store's copy and one that had it before, and any other is asked about once", () => {
    const known = heardFrom([], HAND, '1.16.0', T0)
    const OTHER = 'b'.repeat(32)
    expect([pairing(STORE_ID, [], {}, T0), pairing(HAND, known, {}, T0), pairing(OTHER, known, {}, T0)]).toEqual(['yes', 'yes', 'ask'])
    const kept = refusedOf(JSON.parse(JSON.stringify({ copies: known, refused: { [OTHER]: T0, 'no id': 1, [HAND]: 'x' } })))
    expect(kept).toEqual({ [OTHER]: T0 })
    expect([pairing(OTHER, known, kept, T0 + HOUR), pairing(OTHER, known, kept, T0 + 31 * 24 * HOUR)]).toEqual(['no', 'ask'])
    for (const bad of [null, 7, {}, { refused: 'x' }, { refused: [1] }]) expect(refusedOf(bad)).toEqual({})
    expect(pairQuestion(OTHER).detail).toContain(OTHER)
  })
})

describe('what Settings says of it', () => {
  it('is nothing when none was ever heard', () => {
    expect(chromeStatus([], T0)).toBeNull()
  })

  it("names the store's copy and one loaded by hand", () => {
    expect(chromeStatus(heardFrom([], STORE_ID, '1.13.0', T0), T0)).toEqual({ version: '1.13.0', at: T0, from: 'store', both: false })
    expect(chromeStatus(heardFrom([], HAND, '1.12.0', T0), T0)).toEqual({ version: '1.12.0', at: T0, from: 'folder', both: false })
  })

  it("shows the store's when both run, and says the other can go", () => {
    let c = heardFrom([], HAND, '1.12.0', T0)
    c = heardFrom(c, STORE_ID, '1.13.0', T0 + HOUR)
    c = heardFrom(c, HAND, '1.12.0', T0 + 2 * HOUR)
    expect(chromeStatus(c, T0 + 2 * HOUR)).toEqual({ version: '1.13.0', at: T0 + HOUR, from: 'store', both: true })
  })

  it('says nothing of a copy taken off as the store one arrived, or long silent', () => {
    // The last words of the copy loaded by hand, a minute after the store's first.
    let c = heardFrom(heardFrom([], HAND, '1.12.0', T0), STORE_ID, '1.13.0', T0 + HOUR)
    c = heardFrom(c, HAND, '1.12.0', T0 + HOUR + 60_000)
    c = heardFrom(c, STORE_ID, '1.13.0', T0 + 3 * HOUR)
    expect(chromeStatus(c, T0 + 3 * HOUR)).toMatchObject({ from: 'store', both: false })
    // Both ran, and one has been silent for two days.
    let d = heardFrom(heardFrom([], STORE_ID, '1.13.0', T0), HAND, '1.12.0', T0 + HOUR)
    d = heardFrom(d, STORE_ID, '1.13.0', T0 + 50 * HOUR)
    expect(chromeStatus(d, T0 + 50 * HOUR)).toMatchObject({ from: 'store', both: false })
    // The store's was removed and the folder's goes on: that is the one shown.
    let e = heardFrom(heardFrom([], STORE_ID, '1.13.0', T0), HAND, '1.12.0', T0 + 50 * HOUR)
    e = heardFrom(e, HAND, '1.12.0', T0 + 51 * HOUR)
    expect(chromeStatus(e, T0 + 51 * HOUR)).toMatchObject({ version: '1.12.0', from: 'folder', both: false })
  })

  it('says which in the log without the whole id of a copy on this computer', () => {
    expect(copyName(STORE_ID)).toBe('from the Chrome Web Store')
    expect(copyName(HAND)).toBe('loaded by hand (abcdefgh)')
    expect(copyName(null)).toContain('does not name')
  })
})
