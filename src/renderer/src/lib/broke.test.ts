import { describe, expect, it } from 'vitest'
import { onceMore, pageHere, systemHere } from './broke'

const T = 1_000_000

describe('a page that broke', () => {
  it('draws itself once more, and asks when that did not help', () => {
    expect(onceMore('', [], T)).toBe(1000)
    expect(onceMore('', [T - 2000], T)).toBeNull()
    // Hours later it is another matter.
    expect(onceMore('', [T - 60_000], T)).toBe(1000)
  })

  it('goes on trying, slower, where nobody could press a thing', () => {
    expect(onceMore('caption', [T - 1000], T)).toBe(10_000)
    expect(onceMore('effects', [T - 12_000, T - 11_000], T)).toBe(60_000)
    expect(onceMore('effects', [T - 60_000], T)).toBe(1000)
  })

  it('knows which one it is', () => {
    expect(['', '?demo', '?drawer=1', '?chore', '?fresh&answer'].map(pageHere)).toEqual(['', '', 'drawer', 'chore', 'answer'])
    expect([systemHere(true, 'Macintosh'), systemHere(false, 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'), systemHere(false, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)')]).toEqual(['web', 'mac', 'windows'])
  })
})
