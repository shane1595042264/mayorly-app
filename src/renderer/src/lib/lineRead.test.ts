import { describe, expect, it } from 'vitest'
import { partsOf, sampleState, zonedEpoch, type LinePart } from '@core/index'
import { justRead, stillKept } from './lineRead'

const TZ = 'America/Chicago'
const NOW = zonedEpoch(TZ, 2027, 2, 9, 10 * 60)
let n = 0
const { ledgers } = sampleState(NOW, () => `id${++n}`)
const read = (text: string, asIs: string[] = []): LinePart[] => partsOf(text, ledgers, NOW, TZ, 540, asIs)
/** Typed a letter at a time: what Backspace would take back after the last one, by its label. */
const after = (text: string) => justRead(read(text.slice(0, -1)), read(text), text)?.label ?? null

describe('a word just read', () => {
  it('is what Backspace takes back, right behind it and only then', () => {
    expect(after('call the vet fri')).toBe('Fri')
    expect(after('call the vet frid')).toBeNull()
    expect(after('call the vet friday')).toBe('Fri')
    expect(after('call the vet friday ')).toBeNull()
    expect(after('water the ferns every friday')).toBe('every Friday')
    expect(after('read the chapter 20 min')).toBe('20 min')
    // The day was read a word ago.
    expect(after('call the vet friday a')).toBeNull()
    // In the middle of a line: the word ends at the cursor, whatever stands behind it.
    const [was, now] = ['call fr the vet', 'call fri the vet'].map((x) => read(x))
    expect(justRead(was, now, 'call fri')?.label).toBe(now.length ? 'Fri' : undefined)
  })
  it('is never a letter of what is written to be read', () => {
    expect(read('pay the rent ~30').map((p) => p.label)).toEqual(['30 min'])
    expect(after('pay the rent ~30')).toBeNull()
    expect(after('pay the rent #bills')).toBeNull()
  })
})

describe('words that are meant as written', () => {
  it('are, for as long as they stand there', () => {
    const kept = [['friday'], ['20 min']]
    expect(stillKept('finish the friday report 20 min', kept)).toEqual(kept)
    expect(stillKept('finish the frida report 20 min', kept)).toEqual([['20 min']])
    expect(read('finish the report friday', ['friday'])).toEqual([])
    expect(stillKept('', kept)).toEqual([])
  })
})
