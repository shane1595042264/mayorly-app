import { describe, expect, it } from 'vitest'
import { firstRunState, marketList, reduce, type Action, type MayorlyState } from '../core/index'
import { bringBackIdeas, IDEAS, ideasAway, ideasLeft, NOTE_MAX, putAwayIdea, sellIdea, standing, TITLE_MAX, wholePrice } from './market'

function world() {
  let n = 0
  const ctx = { now: 1_760_000_000_000, newId: () => `id-${++n}`, random: () => 0.5, device: 'here' }
  let s: MayorlyState = firstRunState(ctx.now, ctx.newId)
  return { get s() { return s }, run: (a: Action) => (s = reduce(s, a, ctx).state) }
}

describe('the market’s counter', () => {
  it('offers every idea until it is on sale, and a renamed one stays put', () => {
    const w = world()
    expect(ideasLeft(w.s)).toHaveLength(IDEAS.length)
    w.run(sellIdea(IDEAS[2]))
    expect(ideasLeft(w.s).map((x) => x.title)).not.toContain('A movie night')
    const it = marketList(w.s)[0]
    expect(it).toMatchObject({ title: 'A movie night', price: 6, idea: 'A movie night' })
    w.run({ type: 'market/update', id: it.id, patch: { title: 'Cinema' } })
    expect(ideasLeft(w.s).map((x) => x.title)).not.toContain('A movie night')
    // Off the market again, it is an idea again.
    w.run({ type: 'market/delete', id: it.id })
    expect(ideasLeft(w.s).map((x) => x.title)).toContain('A movie night')
  })

  it('does not offer an idea typed by hand in other capitals', () => {
    const w = world()
    w.run({ type: 'market/add', title: 'takeout DINNER', price: 9 })
    expect(ideasLeft(w.s).map((x) => x.title)).not.toContain('Takeout dinner')
  })

  it('knows an idea by what it was called before', () => {
    const [now, was] = ['Empower the next hard task', 'Empower the next LeetCode']
    const shown = (s: ReturnType<typeof world>['s']) => ideasLeft(s).some((x) => x.title === now)
    const w = world()
    expect(shown(w.s)).toBe(true)
    w.run({ type: 'settings/update', patch: { marketHidden: [was] } })
    expect([shown(w.s), ideasAway(w.s)]).toEqual([false, 1])
    w.run(bringBackIdeas(w.s))
    expect([shown(w.s), w.s.settings.marketHidden]).toEqual([true, []])
    w.run({ type: 'market/add', title: was, price: 10, idea: was })
    expect(shown(w.s)).toBe(false)
  })

  it('puts an idea away and brings them all back', () => {
    const w = world()
    w.run(putAwayIdea(w.s, 'Takeout dinner'))
    w.run(putAwayIdea(w.s, 'Sleep in tomorrow'))
    expect(ideasAway(w.s)).toBe(2)
    expect(ideasLeft(w.s)).toHaveLength(IDEAS.length - 2)
    w.run(bringBackIdeas(w.s))
    expect(ideasAway(w.s)).toBe(0)
    expect(ideasLeft(w.s)).toHaveLength(IDEAS.length)
  })

  it('says how an item stands against the coins', () => {
    expect(standing(14, 10)).toEqual({ can: true, times: 1, need: 0, share: 1 })
    expect(standing(30, 10)).toMatchObject({ can: true, times: 3 })
    expect(standing(4, 10)).toEqual({ can: false, times: 0, need: 6, share: 0.4 })
    // Coins owed from long ago count as none, never as a longer way to go.
    expect(standing(-3, 10)).toEqual({ can: false, times: 0, need: 10, share: 0 })
  })

  it('turns whatever was typed into a price the reducer takes as it is', () => {
    const w = world()
    for (const [n, p] of [[0, 1], [-4, 1], [2.4, 2], [1200, 999], [NaN, 1]] as const) {
      expect(wholePrice(n)).toBe(p)
      w.run({ type: 'market/add', title: `typed ${n}`, price: wholePrice(n) })
      expect(marketList(w.s).find((x) => x.title === `typed ${n}`)?.price).toBe(p)
    }
  })

  it('lets nothing longer be typed than the reducer keeps', () => {
    const w = world()
    w.run({ type: 'market/add', title: 'x'.repeat(TITLE_MAX + 5), price: 3, note: 'y'.repeat(NOTE_MAX + 5) })
    const it = marketList(w.s)[0]
    expect([it.title.length, it.note?.length]).toEqual([TITLE_MAX, NOTE_MAX])
  })
})
