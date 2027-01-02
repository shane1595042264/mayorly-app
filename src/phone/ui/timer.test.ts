import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'

// The Desk of the phone's page, drawn without a browser: what stands in its card and what stands under it (MAYOR-215).

const here = vi.hoisted(() => ({ s: null as unknown, now: 0 }))
vi.mock('../store', () => ({ useMayorly: () => here.s, useNow: () => here.now, current: () => here.s, deviceId: () => 'phone-1', act: () => {} }))
vi.mock('../account', () => ({ useAccount: () => ({ account: null, sync: { phase: 'off', at: null, message: null } }) }))
vi.mock('../eyes', () => ({ useEyeRing: () => null }))
vi.mock('../feel', () => ({ onFeel: () => () => {}, tap: () => {} }))
vi.mock('../toast', () => ({ showToast: () => {} }))
vi.mock('../taskacts', () => ({ clearTask: () => {}, openTask: () => {} }))
vi.mock('../feedback', () => ({ openFeedback: () => {} }))
vi.mock('./motion', () => ({ Pop: ({ value }: { value: unknown }) => String(value), RollingText: ({ text }: { text: string }) => text, spring: {}, useFeelKey: () => 0 }))
vi.mock('./parts', () => ({ Coin: () => null, CouchArt: () => null, LedgerDot: () => null, Tomato: () => null }))
vi.mock('./Ais', () => ({ AiBars: () => null }))
vi.mock('./Chore', () => ({ Chore: () => null }))
vi.mock('./GetApp', () => ({ GetApp: () => null }))
vi.mock('./DayWays', () => ({ DayWays: () => null }))
vi.mock('./Silent', () => ({ SilentNote: () => null }))
vi.mock('./Task', () => ({ TaskMarks: () => null, TaskRow: () => null }))

const T0 = Date.UTC(2026, 11, 28, 15)
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, at: number, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: at, newId: () => `id${++n}`, random: () => 0.5, device: 'phone-1' }).state, s)

async function desk(s: MayorlyState, now: number): Promise<string> {
  Object.assign(here, { s, now })
  vi.useFakeTimers({ now, toFake: ['Date'] })
  const { Timer } = await import('./Timer')
  return renderToStaticMarkup(createElement(Timer, { openPicker: () => {}, openSettings: () => {}, openAis: () => {} }))
}
/** What is written inside the element that begins with this tag, up to where that one ends. */
function inside(html: string, open: RegExp): string {
  const from = html.search(open)
  if (from < 0) return ''
  const tag = /^<(\w+)/.exec(html.slice(from))![1]
  let deep = 0
  for (const m of html.slice(from).matchAll(new RegExp(`<(/?)${tag}\\b`, 'g'))) {
    deep += m[1] ? -1 : 1
    if (!deep) return html.slice(from, from + m.index)
  }
  return ''
}

describe("the phone's Desk", () => {
  let s: MayorlyState
  beforeEach(() => {
    s = run(emptyState(), T0, { type: 'entry/add', title: 'Water the ferns', ledgerId: null, estimateMin: 30 })
  })

  it('has the timer and the task in one card, whatever it does, and its buttons under it', async () => {
    const entryId = s.entries[0].id
    const runs = run(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId } as Action)
    const rests = run(runs, T0 + 26 * MIN, { type: 'desk/tick' })
    for (const [what, state, now] of [['nothing on it', s, T0], ['it runs', runs, T0 + 4 * MIN], ['a rest', rests, T0 + 27 * MIN]] as const) {
      const html = await desk(state, now)
      const card = inside(html, /<section class="now"/)
      expect(card, what).toMatch(/class="clock/)
      expect(card, what).toMatch(/role="progressbar"/)
      expect(card, what).toContain('Water the ferns')
      // The clock first, its bar as the line between the two, then the task.
      expect(card.indexOf('class="clock'), what).toBeLessThan(card.indexOf('role="progressbar"'))
      expect(card.indexOf('role="progressbar"'), what).toBeLessThan(card.indexOf('Water the ferns'))
      expect(card, what).not.toContain('class="controls"')
      expect(html.match(/class="clock/g), what).toHaveLength(1)
    }
  })

  it('has an hour and more in smaller figures, so that the card holds them', async () => {
    const long = { ...s, settings: { ...s.settings, focusMin: 90 } }
    expect(await desk(long, T0)).toMatch(/class="clock [^"]*is-long/)
    expect(await desk(s, T0)).not.toMatch(/is-long/)
  })
})
