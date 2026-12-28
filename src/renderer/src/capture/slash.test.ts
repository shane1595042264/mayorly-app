import { describe, expect, it } from 'vitest'
import { parseSuperset, sampleState } from '@core/index'
import { likeOf, SLASH, slashEnter, slashList, slashTo } from './slash'

const names = (typed: string) => slashList(typed).map((o) => o.name)

describe('the orders behind a slash', () => {
  it('are all there at first, and fewer with each letter', () => {
    expect(names('/')).toEqual(SLASH.map((o) => o.name))
    expect(names('/st')[0]).toBe('stand')
    expect(names('/go')[0]).toBe('go')
    expect(names('/res')).toEqual(['go', 'skip'])
    // By what one would say of it.
    expect(names('/pause')).toEqual(['hold'])
    expect(names('/stop')).toEqual(['hold', 'stand'])
    expect(names('/zzz')).toEqual([])
    expect(names('dance')).toEqual([])
  })
  it('is the one alone once something stands behind it', () => {
    expect(names('/pomo dance')).toEqual(['pomo'])
    expect(names('/superset legal 25')).toEqual(['ss'])
    expect(names('/po dance')).toEqual([])
  })
  it('complete with Tab, and run with Enter unless they need more', () => {
    const [flow, pomo, ss] = SLASH
    expect([slashTo(flow, '/fl'), slashTo(pomo, '/p'), slashTo(ss, '/'), slashTo(ss, '/ss legal 25')]).toEqual(['/flow', '/pomo ', '/ss ', '/ss legal 25'])
    expect(slashEnter(flow, '/fl')).toEqual({ run: '/flow' })
    expect(slashEnter(pomo, '/')).toEqual({ run: '/pomo' })
    expect(slashEnter(pomo, '/pomo dance')).toEqual({ run: '/pomo dance' })
    expect(slashEnter(ss, '/s')).toEqual({ type: '/ss ' })
    expect(slashEnter(ss, '/superset legal 25')).toEqual({ run: '/superset legal 25' })
    // Another one is lit than the one typed: what stands there is not its own.
    expect(slashEnter(flow, '/go')).toEqual({ run: '/flow' })
  })
  it('say what works', () => {
    const ss = SLASH.find((o) => o.name === 'ss')!
    let n = 0
    const { ledgers } = sampleState(0, () => `id${++n}`)
    for (const some of [ledgers, ledgers.slice(0, 1)]) expect(parseSuperset(likeOf(ss, some), some, () => `id${++n}`)).toMatchObject({ ok: true })
    expect(likeOf(ss, [])).toBe('study 25, home 10 x3')
    for (const o of SLASH) expect(`${o.does} ${o.words}`).not.toMatch(/\u2014/)
  })
})
