import { describe, expect, it } from 'vitest'
import { brief, cut } from './format'

const TOMATO = '\u{1f345}'
const wellFormed = (text: string) => { try { encodeURIComponent(text); return true } catch { return false } }

describe('text cut to a length', () => {
  it('is never cut through the middle of an emoji', () => {
    const title = `Sauce${TOMATO}${TOMATO}`
    for (let max = 0; max <= title.length; max++) {
      expect(cut(title, max).length).toBeLessThanOrEqual(max)
      expect(wellFormed(cut(title, max)), `${max}`).toBe(true)
    }
    expect(cut(title, 7)).toBe(`Sauce${TOMATO}`)
    expect(cut(title, 6)).toBe('Sauce')
    expect(cut(undefined, 5)).toBeUndefined()
  })

  it('and a title in a log line says that it goes on', () => {
    expect(brief('Buy milk')).toBe('Buy milk')
    expect(brief('Call the bank about the car loan', 14)).toBe('Call the bank…')
    expect(brief('Call the bank', 13)).toBe('Call the bank')
    expect(wellFormed(brief(`${'x'.repeat(38)}${TOMATO}${TOMATO}`))).toBe(true)
  })
})
