import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyState, type MayorlyState } from '@core/index'
import { drawnFor, EntryHistory } from './EntryHistory'

vi.mock('../lib/art', async (real) => ({ ...(await real<typeof import('../lib/art')>()), art: () => undefined }))
// The page's own way to the shell, which a test has none of.
vi.mock('../store', () => ({ current: () => null, dispatch: () => {}, useNow: () => Date.now() }))

const NOW = new Date('2026-10-09T09:00:00').getTime()
const HOUR = 3_600_000

/** So many cleared, each an hour after the one before, with one interval of 25 minutes on it. */
function cleared(n: number): MayorlyState {
  const s = emptyState()
  s.sittings = [{ id: 's', startedAt: 0, endedAt: NOW, tomatoMs: 25 * 60_000, focusMs: 0, tomatoes: 0, tokens: 0, ledgerTomatoes: {} }]
  for (let i = 0; i < n; i++) {
    const at = NOW - (n - i) * HOUR
    s.entries.push({ id: `e${i}`, title: `Water fern ${i}`, ledgerId: null, estimateMin: null, order: i, createdAt: at, doneAt: at + HOUR / 2, tomatoes: 0 })
    s.segments.push({ id: `g${i}`, sittingId: 's', kind: 'focus', ledgerId: null, entryId: `e${i}`, start: at, end: at + 25 * 60_000 })
  }
  return s
}
const html = (s: MayorlyState, initialOpen?: string) => renderToStaticMarkup(createElement(EntryHistory, { s, initialOpen, back: () => {} }))
const rows = (page: string) => [...page.matchAll(/data-row="(\w+)"/g)].map((m) => m[1])

afterEach(() => { vi.restoreAllMocks() })

describe('the history', () => {
  it('draws a hundred rows of years of them, the last cleared first, and says how many more there are', () => {
    const page = html(cleared(2500))
    expect(rows(page)).toHaveLength(100)
    expect(rows(page).slice(0, 2)).toEqual(['e2499', 'e2498'])
    expect(page).toContain(`${(2400).toLocaleString()} more`)
    expect(page).toContain('25m')
  })

  it('draws all of a short one and says nothing of more', () => {
    const page = html(cleared(12))
    expect(rows(page)).toHaveLength(12)
    expect(page).not.toContain(' more<')
  })

  it('makes a formatter for the page, not one a row', () => {
    const made = vi.spyOn(Intl, 'DateTimeFormat')
    html(cleared(300), 'e299')
    expect(made.mock.calls.length).toBeLessThanOrEqual(2)
  })

  it('draws more as the one picked nears the last that is drawn, and never fewer', () => {
    expect([-1, 0, 79].map((i) => drawnFor(100, i))).toEqual([100, 100, 100])
    expect(drawnFor(100, 80)).toBe(200)
    // Straight to the last one, and up again from there.
    expect(drawnFor(100, 4999)).toBe(5100)
    expect(drawnFor(5100, 0)).toBe(5100)
    // What it comes to stands: asked again, it is the same.
    for (let i = -1; i < 700; i++) expect(drawnFor(drawnFor(100, i), i)).toBe(drawnFor(100, i))
    for (let i = 0; i < 700; i++) expect(drawnFor(100, i)).toBeGreaterThan(i + 1)
  })
})
