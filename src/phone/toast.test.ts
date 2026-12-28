import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sheetClosed, sheetOpened } from './sheets'
import { dismissToast, fitName, linesOf, releaseToast, showToast } from './toast'

// A toast cuts the name in its words, never the change: measured here in letters, one unit each.
const measure = (s: string) => s.length
const fitsIn = (width: number) => (t: string) => linesOf(t, measure, width) <= 2

describe('the toast fits its change', () => {
  it('wraps words where they must and keeps a time whole', () => {
    expect(linesOf('aaa bbb ccc', measure, 7)).toBe(2)
    expect(linesOf('aaa bbb ccc', measure, 11)).toBe(1)
    // A no-break space holds a time and its AM together, as the calendar writes them.
    expect(linesOf('at 10:00\u00a0AM', measure, 8)).toBe(2)
    expect(linesOf('', measure, 8)).toBe(1)
  })

  it('cuts only the name, as little as it takes', () => {
    const name = 'Tailor resume for the next posting'
    const text = `Pinned ${name}, 10:00\u00a0AM to 10:30\u00a0AM`
    const out = fitName(text, name, fitsIn(28))
    // Two lines of 28: "Pinned Tailor resume for the" and "next…, 10:00 AM to 10:30 AM"; one
    // more letter (next p…,) would push the end time onto a third.
    expect(out).toBe('Pinned Tailor resume for the next…, 10:00\u00a0AM to 10:30\u00a0AM')
    expect(fitsIn(28)(out)).toBe(true)
    expect(fitsIn(28)(text.replace(name, 'Tailor resume for the next p…'))).toBe(false)
  })

  it('leaves alone what fits, a short name, and words with no name', () => {
    expect(fitName('Saved Tea, Sun, Dec 20, 3:00 PM', 'Tea', fitsIn(10))).toBe('Saved Tea, Sun, Dec 20, 3:00 PM')
    expect(fitName('Added Stretch, Sun, Dec 20', 'Stretch', fitsIn(40))).toBe('Added Stretch, Sun, Dec 20')
    expect(fitName('No work on Mon, Dec 21', undefined, fitsIn(5))).toBe('No work on Mon, Dec 21')
  })

  it('keeps a few letters of the name however narrow, and never splits a character', () => {
    const name = '🎂🎂🎂 birthday party planning for the office'
    const out = fitName(`Deleted ${name}`, name, fitsIn(6))
    expect(out).toBe(`Deleted ${Array.from(name).slice(0, 6).join('').trimEnd()}…`)
    expect(out).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/)
  })
})

describe('a toast said while a sheet is up', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => { dismissToast(); vi.useRealTimers() })
  it('waits for the sheet to go, and has its whole time then', () => {
    const still = vi.fn(() => true)
    const sheet = sheetOpened()
    showToast('Deleted a step', { undo: () => {}, still })
    vi.advanceTimersByTime(60_000)
    // Asked as it comes back: it is there still, though its time would have been over long ago.
    sheetClosed(sheet)
    expect(still).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(3900)
    releaseToast()
    expect(vi.getTimerCount()).toBe(1)
    vi.advanceTimersByTime(200)
    expect(vi.getTimerCount()).toBe(0)
  })
})
