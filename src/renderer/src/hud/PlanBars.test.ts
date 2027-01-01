import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { KeyCost } from '../../../shared/admin'
import { PET, barsHeight } from '../../../shared/pet'
import { planBars, type UsageView } from '../../../shared/usage'
import { PlanBars } from './PlanBars'

const NOW = Date.UTC(2026, 11, 31, 18)
const DAY = 86_400_000
const view = (ids: readonly ('claude' | 'gemini')[]): UsageView => ({
  plans: ids.map((id) => ({ id, is: 'ready', plan: 'Pro', at: NOW, limits: [{ id: 'week', name: 'Week', used: 40, resetsAt: NOW + 3 * DAY, windowMs: 7 * DAY, main: true }] })),
  spells: [], reading: [],
}) as unknown as UsageView
const cost = (wrong: string | null = null): KeyCost => ({ total: { micro: 130_000, uses: 326 }, month: { micro: 20_000, uses: 40 }, today: { micro: 0, uses: 0 }, since: '2026-12-01', wrong })
const draw = (ids: readonly ('claude' | 'gemini')[], k: KeyCost | null) =>
  renderToStaticMarkup(createElement(PlanBars, { bars: planBars(view(ids), NOW), cost: k, side: 'right', now: NOW, point: () => {}, open: () => {} }))
const plate = (html: string) => /class="plan-bars" style="([^"]*)"/.exec(html)![1]

describe('the bars under the tomato', () => {
  it('have what the AI key has cost at their right, and the plate stays as wide and as high as it was', () => {
    const plain = draw(['claude', 'gemini'], null)
    const html = draw(['claude', 'gemini'], cost())
    expect(plain).not.toContain('plan-key')
    expect(html.indexOf('plan-key')).toBeGreaterThan(html.lastIndexOf('plan-bar-track'))
    expect(/<span class="num">([^<]*)<\/span>/.exec(html)![1]).toBe('$0.13')
    expect(html).toContain('aria-label="Mayorly&#x27;s AI key: $0.13 so far, 326 answers since Dec 1. Of that, $0.02 this month."')
    expect(plate(html)).toBe(plate(plain))
    expect(plate(html)).toContain(`width:${PET.width}px;height:${barsHeight(2)}px`)
  })

  it('is a small plate of its own with no plan to show, and no wider than it has to be', () => {
    const html = draw([], cost())
    expect(html).toContain('plan-key')
    expect(html).not.toContain('plan-lines')
    expect(plate(html)).toContain(`height:${barsHeight(1)}px`)
    expect(plate(html)).not.toContain('width')
  })

  it('has a warning for a mark when the key does not answer, and says why', () => {
    expect(draw(['claude'], cost())).not.toContain('is-wrong')
    const html = draw(['claude'], cost('Google Gemini refuses this key.'))
    expect(html).toContain('is-wrong')
    expect(html).toContain('aria-label="Google Gemini refuses this key. It has cost $0.13 so far."')
  })
})
