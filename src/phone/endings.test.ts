import { describe, expect, it } from 'vitest'
import '@core/frozen.setup'
import { askedChore, firstRunState, reduce, sampleState, type Action, type MayorlyState } from '@core/index'
import { seeded, years } from '@core/scale.fixture'
import { ahead, endings, forward, light } from './endings'

const MIN = 60_000
const T0 = new Date('2026-11-11T09:00:00').getTime()

function desk(patch: Partial<MayorlyState['settings']> = {}) {
  let n = 0
  const ctx = { now: T0, newId: () => `id-${n++}`, random: () => 0.5, device: 'phone' }
  let s = firstRunState(T0, ctx.newId)
  const run = (a: Action) => (s = reduce(s, a, ctx).state)
  run({ type: 'settings/update', patch: { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, ...patch } })
  run({ type: 'ledger/create', name: 'Legal', criterion: 'Anything with a lawyer', glyph: 'scales' })
  run({ type: 'entry/add', title: 'Draft the cover letter', ledgerId: s.ledgers[0].id, estimateMin: null })
  run({ type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries[0].id })
  return s
}

describe('block ends on the phone', () => {
  it('rings at the end of focus and of the rest after it, at the real times', () => {
    const s = desk({ autoStartRest: true, autoStartFocus: true })
    const list = endings(s, T0, 'phone')
    expect(list[0]).toEqual({ at: T0 + 25 * MIN, title: 'Focus done', body: 'Rest 5 min.', ended: 'focus', acts: ['more', 'done'], of: s.entries[0].id })
    expect(list[1]).toEqual({ at: T0 + 30 * MIN, title: 'Rest over', body: 'Back to Draft the cover letter.', ended: 'rest' })
  })

  it('names the chore the rest will ask for, the very one the app then shows', () => {
    const settings = desk().settings.chores
    for (const pick of ['order', 'random'] as const) {
      let s = desk({ autoStartRest: true, autoStartFocus: true, chores: { ...settings, pick } })
      const ctx = (now: number) => ({ now, newId: () => `c${n++}`, random: () => 0.5, device: 'phone' })
      let n = 0
      for (const title of ['Dishes', 'Mop', 'Dust', 'Vacuum']) s = reduce(s, { type: 'chore/add', title }, ctx(T0)).state
      const list = endings(s, T0, 'phone').filter((e) => e.body.startsWith('Rest '))
      // The phone wakes an hour later: every rest since asked for the one its notification named.
      expect(list.length).toBeGreaterThan(3)
      const named = list.map((e) => e.body.match(/^Rest \d+ min\. Chore: (.+)\.$/)?.[1])
      expect(new Set(named.slice(0, 4)).size).toBeGreaterThan(pick === 'order' ? 3 : 1)
      for (const [i, e] of list.slice(0, 4).entries()) {
        const at = reduce(s, { type: 'desk/tick' }, ctx(e.at + 90_000)).state
        expect(askedChore(at)?.chore?.title).toBe(named[i])
      }
    }
  })

  it('says to pick one when the choice is yours, and names it beside a rest that waits', () => {
    const settings = desk().settings.chores
    const ctx = { now: T0, newId: () => 'c1', random: () => 0.5, device: 'phone' }
    const choose = reduce(desk({ autoStartRest: true, chores: { ...settings, pick: 'choose' } }), { type: 'chore/add', title: 'Dishes' }, ctx).state
    expect(endings(choose, T0, 'phone')[0].body).toBe('Rest 5 min. Pick a chore.')
    const waits = reduce(desk({ autoStartRest: false }), { type: 'chore/add', title: 'Dishes' }, ctx).state
    expect(endings(waits, T0, 'phone')[0].body).toBe('Start the rest when you are ready. Chore: Dishes.')
  })

  it('stops at a block that waits to be started', () => {
    const s = desk({ autoStartRest: false })
    const list = endings(s, T0, 'phone')
    expect(list).toHaveLength(1)
    expect(list[0].body).toBe('Start the rest when you are ready.')
  })

  it('has nothing to ring for a paused desk, and leaves out what already passed', () => {
    let s = desk()
    s = reduce(s, { type: 'desk/pause' }, { now: T0 + MIN, newId: () => 'x', random: () => 0.5, device: 'phone' }).state
    expect(endings(s, T0 + MIN, 'phone')).toEqual([])
    const running = desk({ autoStartRest: true, autoStartFocus: true })
    expect(endings(running, T0 + 26 * MIN, 'phone')[0].at).toBe(T0 + 30 * MIN)
  })
})

describe('run on what can matter alone', () => {
  /** Two days of somebody at the desk, ending wherever it ends. */
  function days(seed: number): { s: MayorlyState; now: number } {
    const r = seeded(seed)
    const pick = <T,>(a: T[]): T | undefined => a[Math.floor(r() * a.length)]
    let [n, now] = [0, T0]
    let s = sampleState(T0, () => `s${++n}`)
    const act = (a: Action) => (s = reduce(s, a, { now, newId: () => `n${++n}`, random: () => r(), device: 'phone' }).state)
    act({ type: 'settings/update', patch: { focusMin: 10 + Math.floor(r() * 30), autoStartRest: r() < 0.8, autoStartFocus: r() < 0.8, longRestEvery: 2 + Math.floor(r() * 3) } })
    for (const title of ['Dishes', 'Mop']) if (r() < 0.5) act({ type: 'chore/add', title })
    for (const title of ['A game', 'A show']) act({ type: 'leisure/add', title })
    act({ type: 'desk/claim', name: 'phone' })
    for (let i = 0; i < 90; i++) {
      now += Math.floor(r() * 25) * MIN + 1000
      act({ type: 'desk/tick' })
      const e = r() < 0.5 ? s.desk.block?.entryId ?? undefined : pick(s.entries)?.id
      const w = r()
      if (w < 0.2) act({ type: 'entry/capture', text: `legal: Letter ${i}`, start: r() < 0.3 })
      else if (w < 0.35 && e) act({ type: 'entry/complete', id: e })
      else if (w < 0.4 && e) act({ type: 'entry/delete', id: e })
      else if (w < 0.6) act({ type: 'desk/select', ...(r() < 0.3 ? { leisureId: pick(s.leisure.filter((x) => !x.archivedAt))?.id } : { entryId: pick(s.entries.filter((x) => !x.doneAt))?.id }), ...(r() < 0.3 ? { mode: pick(['pomodoro', 'blitz', 'couch'] as const) } : {}) })
      else if (w < 0.7) act({ type: 'desk/deploy', mode: r() < 0.5 ? 'superset' : 'blitz', supersetId: pick(s.supersets)?.id, entryId: null })
      else if (w < 0.8) act({ type: 'desk/switch' })
      else if (w < 0.85) act({ type: 'desk/skip' })
      else if (w < 0.87) act({ type: 'desk/standDown' })
      else if (w < 0.92) act({ type: 'settings/update', patch: { focusMin: 10 + Math.floor(r() * 30) } })
      else act({ type: 'desk/resume' })
    }
    // A rest already over when Mayorly is opened, a block well under way, or one just begun.
    if (r() < 0.5) act({ type: 'desk/resume' })
    return { s, now: now + Math.floor(r() * 40) * MIN }
  }

  it('it comes out as with everything there, block for block and coin for coin', () => {
    const [kinds, seen] = [new Set<string>(), { running: 0, fewer: 0, ends: 0 }]
    for (let seed = 1; seed <= 250; seed++) {
      const { s, now } = days(seed)
      const whole = forward(s, now, 'phone')
      expect(ahead(s, now, 'phone'), String(seed)).toEqual(whole)
      const less = light(s)
      if (less.segments.length < s.segments.length && less.entries.length < s.entries.length) seen.fewer++
      if (whole.blocks.length) seen.running++
      seen.ends += whole.ends.length
      for (const x of whole.ends) kinds.add(`${x.ended}: ${x.body.replace(/Chore: .*/, 'a chore').replace(/\d+/, 'n').replace(/(to|Next:) .*?\./, '$1 it.')}`)
    }
    // Enough of every kind to mean something.
    expect(seen.running).toBeGreaterThan(150)
    expect(seen.fewer).toBeGreaterThan(200)
    expect(seen.ends).toBeGreaterThan(800)
    expect(kinds.size).toBeGreaterThan(8)
  })

  it('leaves years of it behind', () => {
    const { s, now } = years(500, 5000, 60)
    const on = reduce(s, { type: 'desk/select', mode: 'pomodoro', entryId: s.entries.at(-1)!.id }, { now, newId: () => 'x', random: () => 0.5, device: 'phone' }).state
    const less = light(on)
    expect(less.entries).toHaveLength(60)
    expect(less.segments.length).toBeLessThan(2000)
    expect(less.tokens).toBe(on.tokens)
    expect(ahead(on, now, 'phone')).toEqual(forward(on, now, 'phone'))
  })
})
