import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, reduce, sampleState, sanitiseSettings, type Action, type HudEvent, type MayorlyState, type Settings } from '../core/index'
import { THEME_COLORS } from './themes'
import { deskSeen, framesOn, impactFor, lastImpact, momentOf, REST_COLOR, previewImpact, reachOf, sweepOf, wallsOf, withEffect, type Impact, voiceImpact } from './impact'

const now = Date.parse('2026-11-24T18:00:00Z')

/** A desk driven one step at a time, as the engine drives it, keeping the moment each step made. */
function desk(device = 'here') {
  let n = 0
  let t = now
  const ctx = () => ({ now: t, newId: () => `id${++n}`, random: () => 0.5, device })
  let s: MayorlyState = sampleState(now, () => `id${++n}`)
  s = { ...s, tokens: [...s.tokens, { id: 'seed', at: now, amount: 40, reason: 'tomato', sittingId: null } as never] }
  const act = (a: Action, on = device): Impact | null => {
    const before = deskSeen(s)
    const r = reduce(s, a, ctx())
    s = r.state
    return impactFor(r.events as HudEvent[], before, s, on)
  }
  const wait = (ms: number) => {
    t += ms
    return act({ type: 'desk/tick' })
  }
  return { get s() { return s }, act, wait }
}

describe('what hits the screen', () => {
  it('a start, a switch, a task done: each its own moment, style and words', () => {
    const d = desk()
    const start = d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    expect(start).toMatchObject({ moment: 'start', style: 'shadow', kicker: 'Starting', title: 'alpha' })
    d.act({ type: 'entry/capture', text: 'legal: beta' })
    const beta = d.s.entries.find((e) => e.title === 'beta')!
    const sw = d.act({ type: 'desk/select', entryId: beta.id, ledgerId: beta.ledgerId } as Action)
    expect(sw).toMatchObject({ moment: 'switch', style: 'lightning', kicker: 'Switched to', title: 'beta' })
    const done = d.act({ type: 'entry/complete', id: beta.id })
    expect(done).toMatchObject({ moment: 'done', style: 'fire', kicker: 'Done', title: 'beta' })
  })

  it('a couch item cleared is Done too, in the couch colour, though the desk goes back to the task', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    d.act({ type: 'leisure/add', title: 'Arcane' })
    const leisureId = d.s.leisure[0].id
    d.act({ type: 'desk/select', leisureId } as Action)
    const sw = d.act({ type: 'desk/select', leisureId } as Action)
    expect(sw).toBeNull()
    const done = d.act({ type: 'leisure/clear', id: leisureId })
    expect(done).toMatchObject({ moment: 'done', style: 'fire', kicker: 'Done', title: 'Arcane' })
    expect(d.s.desk.block?.entryId).toBe(d.s.entries.find((e) => e.title === 'alpha')!.id)
  })

  it('a desk that stood on one task and runs on another was switched, whatever the step says of it', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    d.act({ type: 'entry/capture', text: 'legal: beta' })
    d.act({ type: 'desk/pause' })
    const [alpha, beta] = ['alpha', 'beta'].map((t) => d.s.entries.find((e) => e.title === t)!.id)
    // An agent's start, heard of minutes later when the Mac woke: no events come with it.
    const on = (id: string): MayorlyState => ({ ...d.s, desk: { ...d.s.desk, status: 'running', heldAt: null, runStartedAt: now, block: { ...d.s.desk.block!, entryId: id } } })
    expect(momentOf([], deskSeen(d.s), on(beta), 'here')).toMatchObject({ moment: 'switch', kicker: 'Switched to', title: 'beta' })
    expect(momentOf([], deskSeen(d.s), on(alpha), 'here')).toMatchObject({ moment: 'resume', kicker: 'Resumed', title: 'alpha' })
  })

  it('focus that ends, and a tomato, hit in the colour of the task they were for, not in one that is another ledger\'s', () => {
    const d = desk()
    const [first, second] = d.s.ledgers
    d.act({ type: 'ledger/update', id: first.id, patch: { theme: 'coral' } })
    d.act({ type: 'ledger/update', id: second.id, patch: { theme: 'amber' } })
    d.act({ type: 'entry/capture', text: `${first.code}: alpha`, start: true })
    d.act({ type: 'entry/capture', text: `${second.code}: beta` })
    const beta = d.s.entries.find((e) => e.title === 'beta')!
    d.wait(10 * 60_000)
    d.act({ type: 'desk/select', entryId: beta.id, ledgerId: beta.ledgerId } as Action)
    const mine = THEME_COLORS.amber
    expect(d.wait(d.s.settings.focusMin * 60_000 - 10 * 60_000 + 1000)).toMatchObject({ moment: 'rest', color: mine })
    // Its tomato ripens in the middle of a later block: ten minutes of the first one were alpha's.
    if (d.s.desk.status === 'ready') d.act({ type: 'desk/resume' })
    d.wait(d.s.settings.shortRestMin * 60_000 + 1000)
    if (d.s.desk.status === 'ready') d.act({ type: 'desk/resume' })
    expect(d.wait(11 * 60_000)).toMatchObject({ moment: 'tomato', title: 'beta', color: mine })
  })

  it('focus that went to and fro between two tasks ends in the colour and the name of the one that had most of it, and says what each had', () => {
    const d = desk()
    const [first, second] = d.s.ledgers
    d.act({ type: 'ledger/update', id: first.id, patch: { theme: 'sky' } })
    d.act({ type: 'ledger/update', id: second.id, patch: { theme: 'coral' } })
    d.act({ type: 'entry/capture', text: `${second.code}: beta` })
    const beta = d.s.entries.find((e) => e.title === 'beta')!
    // What came before the last rest is no part of it.
    d.act({ type: 'desk/select', entryId: beta.id, ledgerId: beta.ledgerId } as Action)
    d.wait(d.s.settings.focusMin * 60_000 + 1000)
    d.act({ type: 'desk/skip' })
    d.act({ type: 'entry/capture', text: `${first.code}: alpha`, start: true })
    const alpha = d.s.entries.find((e) => e.title === 'alpha')!
    const on = (e: typeof alpha) => d.act({ type: 'desk/select', entryId: e.id, ledgerId: e.ledgerId } as Action)
    const min = d.s.settings.focusMin
    d.wait(9 * 60_000)
    on(beta)
    d.wait(4 * 60_000)
    on(alpha)
    d.wait((min - 15) * 60_000)
    // A pause is no part of it either.
    d.act({ type: 'desk/pause' })
    d.wait(7 * 60_000)
    d.act({ type: 'desk/resume' })
    // The prompt that moved the desk just before the end.
    on(beta)
    const end = d.wait(2 * 60_000)
    expect(d.s.desk.block?.kind).toBe('rest')
    expect(end).toMatchObject({ moment: 'rest', color: THEME_COLORS.sky, title: 'alpha', parts: [{ code: first.code, color: THEME_COLORS.sky, ms: (min - 6) * 60_000 }, { code: second.code, color: THEME_COLORS.coral, ms: 6 * 60_000 }] })
    // And the rest over says what comes next, which is what stands on the desk.
    expect(d.wait(d.s.settings.shortRestMin * 60_000)).toMatchObject({ moment: 'work', color: THEME_COLORS.coral, title: 'beta' })
  })

  it('focus skipped to its end counts only what it ran, and a couch block says that it was the couch', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    d.wait(3 * 60_000)
    expect(d.act({ type: 'desk/skip' })).toMatchObject({ moment: 'rest', title: 'alpha' })
    d.act({ type: 'desk/skip' })
    d.act({ type: 'leisure/add', title: 'Arcane' })
    d.act({ type: 'desk/select', leisureId: d.s.leisure[0].id } as Action)
    d.wait(5 * 60_000)
    expect(d.act({ type: 'desk/skip' })).toMatchObject({ moment: 'rest', kicker: `Couch time over, rest ${d.s.settings.shortRestMin} min`, title: 'Arcane' })
  })

  it('focus ending is a rest, and the rest ending is back to work', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    const rest = d.wait(d.s.settings.focusMin * 60_000 + 1000)
    expect(rest).toMatchObject({ moment: 'rest', style: 'water', kicker: `Focus done, rest ${d.s.settings.shortRestMin} min`, title: 'alpha' })
    expect(rest?.parts).toBeUndefined()
    if (d.s.desk.status === 'ready') d.act({ type: 'desk/resume' })
    const work = d.wait(d.s.settings.shortRestMin * 60_000 + 1000)
    expect(work?.moment).toBe('work')
    expect(work?.title).toBe('alpha')
    expect(work?.color).toBe(rest?.color)
  })

  it('a rest that asks for a chore says the chore big, and one done is Done in the cool of a rest', () => {
    const d = desk()
    d.act({ type: 'chore/add', title: 'Dishes' })
    d.act({ type: 'chore/add', title: 'Mop' })
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    const len = d.s.desk.block!.durationMs!
    expect(d.wait(len)).toMatchObject({ moment: 'rest', title: 'Dishes', parts: [{ code: 'LGL', ms: len }] })
    expect(d.act({ type: 'desk/skip' })).toMatchObject({ moment: 'work' })
    expect(d.act({ type: 'desk/skip' })).toMatchObject({ moment: 'rest', kicker: `Focus done, rest ${d.s.settings.shortRestMin} min`, title: 'Mop' })
    const id = d.s.chores[1].id
    expect(d.act({ type: 'chore/done', id })).toMatchObject({ moment: 'done', color: REST_COLOR, kicker: 'Chore done', title: 'Mop' })
    expect(d.act({ type: 'chore/done', id, done: false })).toBeNull()
    d.act({ type: 'settings/update', patch: { chores: { ...d.s.settings.chores, pick: 'choose' } } })
    d.act({ type: 'desk/skip' })
    expect(d.act({ type: 'desk/skip' })).toMatchObject({ moment: 'rest', title: 'Pick a chore' })
  })

  it('a pause and a resume show as a change of the desk', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    expect(d.act({ type: 'desk/pause' })).toMatchObject({ moment: 'pause', kicker: 'Paused', title: 'alpha' })
    expect(d.act({ type: 'desk/resume' })).toMatchObject({ moment: 'resume', kicker: 'Resumed', title: 'alpha' })
  })

  it('a resume after time paused is Resumed too', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    d.wait(60_000)
    d.act({ type: 'desk/pause' })
    expect(d.wait(30_000)).toBeNull()
    expect(d.act({ type: 'desk/resume' })).toMatchObject({ moment: 'resume', kicker: 'Resumed' })
  })

  it('an edge glow turned off before there were styles keeps the switch quiet', () => {
    const old = { ...DEFAULT_SETTINGS, switchPulse: false } as Partial<Settings> & { switchPulse: boolean }
    delete old.impact
    expect(sanitiseSettings(old as Settings).impact.styles.switch).toBe('off')
    expect(sanitiseSettings(old as Settings).impact.styles.done).toBe('fire')
    expect(sanitiseSettings({ ...DEFAULT_SETTINGS }).impact.styles.switch).toBe('lightning')
    expect('switchPulse' in sanitiseSettings(old as Settings)).toBe(false)
  })

  it('gives a start, a task done and a rest their own once, where they were as they came', () => {
    const was = (styles: Partial<Settings['impact']['styles']>, made?: 2 | 3) => ({ ...DEFAULT_SETTINGS, impact: { styles: { ...DEFAULT_SETTINGS.impact.styles, switch: 'lightning', start: 'edges', done: 'shockwave', rest: 'tide', ...styles }, everyScreen: false, words: true, ...(made ? { made } : {}) } }) as Settings
    expect(sanitiseSettings(was({}, 2)).impact.styles).toMatchObject({ switch: 'lightning', start: 'shadow', done: 'fire', rest: 'water', work: 'sweep' })
    expect(sanitiseSettings(was({ start: 'off', rest: 'ripple' }, 2)).impact.styles).toMatchObject({ start: 'off', done: 'fire', rest: 'ripple' })
    // A switch picked since lightning came is let be, and so is anything picked again after this.
    expect(sanitiseSettings(was({ switch: 'edges' }, 2)).impact.styles.switch).toBe('edges')
    expect(sanitiseSettings(was({}, 3)).impact.styles).toMatchObject({ start: 'edges', done: 'shockwave', rest: 'tide' })
  })

  it('gives a switch on the glow or the tsunami the lightning once, and leaves every other choice alone', () => {
    const was = (sw: string, made?: 2) => ({ ...DEFAULT_SETTINGS, impact: { styles: { ...DEFAULT_SETTINGS.impact.styles, switch: sw, done: 'ripple' }, everyScreen: true, words: false, ...(made ? { made } : {}) } }) as Settings
    for (const old of ['ripple', 'edges']) expect(sanitiseSettings(was(old)).impact).toMatchObject({ styles: { switch: 'lightning', done: 'ripple' }, everyScreen: true, words: false, made: 3 })
    for (const kept of ['off', 'tide', 'sweep', 'shockwave']) expect(sanitiseSettings(was(kept)).impact.styles.switch).toBe(kept)
    // Picked again afterwards, it stays.
    expect(sanitiseSettings(was('ripple', 2)).impact.styles.switch).toBe('ripple')
  })

  it('standing down ends the sitting', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    expect(d.act({ type: 'desk/standDown' })).toMatchObject({ moment: 'stop', title: 'Stood down' })
  })

  it('a moment whose style is off plays nothing, and the others still do', () => {
    const d = desk()
    d.act({ type: 'settings/update', patch: { impact: { ...d.s.settings.impact, styles: { ...d.s.settings.impact.styles, start: 'off' } } } })
    expect(d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })).toBeNull()
    expect(d.act({ type: 'desk/pause' })?.moment).toBe('pause')
  })

  it('a computer holding a desk that runs elsewhere shows nothing', () => {
    const d = desk()
    d.act({ type: 'desk/claim', name: 'Here' })
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    const before = deskSeen(d.s)
    const r = reduce(d.s, { type: 'desk/pause' }, { now, newId: () => 'x', random: () => 0.5, device: 'here' })
    expect(momentOf(r.events, before, r.state, 'somewhere else')).toBeNull()
    expect(momentOf(r.events, before, r.state, 'here')?.moment).toBe('pause')
  })

  it('a step that changes nothing makes no moment', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    expect(d.wait(1000)).toBeNull()
  })

  it('voice falling asleep and waking have a style each, and none when that is off', () => {
    const d = desk()
    expect(voiceImpact('asleep', d.s)).toMatchObject({ style: 'silence', kicker: 'Voice is asleep', title: 'Silence' })
    expect(voiceImpact('awake', d.s)).toMatchObject({ style: 'shatter', kicker: 'Voice listens', title: 'Awake' })
    d.act({ type: 'settings/update', patch: { impact: { ...d.s.settings.impact, styles: { ...d.s.settings.impact.styles, asleep: 'off' } } } })
    expect(voiceImpact('asleep', d.s)).toBeNull()
  })

  it('Try shows the moment as it would look now, in the style asked for', () => {
    const d = desk()
    d.act({ type: 'entry/capture', text: 'legal: alpha', start: true })
    expect(previewImpact('switch', 'sweep', d.s)).toMatchObject({ moment: 'switch', style: 'sweep', kicker: 'Switched to', title: 'alpha' })
    expect(previewImpact('rest', 'tide', d.s)).toMatchObject({ kicker: `Focus done, rest ${d.s.settings.shortRestMin} min`, title: 'alpha' })
  })
})

describe('one wave across every screen', () => {
  const left = { x: -1920, y: 0, width: 1920, height: 1080 }
  const main = { x: 0, y: 0, width: 2560, height: 1440 }

  it('reaches the farthest corner of every screen from the tomato', () => {
    const tomato = { x: 2500, y: 1400 }
    expect(reachOf(tomato, [main])).toBe(Math.ceil(Math.hypot(2500, 1400)))
    expect(reachOf(tomato, [main, left])).toBe(Math.ceil(Math.hypot(2500 + 1920, 1400)))
  })

  it('crashes into every edge but the ones another screen touches', () => {
    const portrait = { x: 2560, y: -300, width: 1080, height: 1920 }
    expect(wallsOf(main, [main])).toEqual({ left: true, right: true, top: true, bottom: true })
    expect(wallsOf(main, [main, left])).toEqual({ left: false, right: true, top: true, bottom: true })
    expect(wallsOf(left, [main, left])).toEqual({ left: true, right: false, top: true, bottom: true })
    expect(wallsOf(main, [main, left, portrait])).toEqual({ left: false, right: false, top: true, bottom: true })
    expect(wallsOf(portrait, [main, left, portrait])).toEqual({ left: false, right: true, top: true, bottom: true })
  })

  it('sweeps away from the tomato, across them all', () => {
    expect(sweepOf({ x: 2500, y: 1400 }, [main, left])).toEqual({ dir: -1, reachX: 2500 + 1920 })
    expect(sweepOf({ x: -1800, y: 500 }, [main, left])).toEqual({ dir: 1, reachX: 2560 + 1800 })
  })
})

describe('the windows lightning can hit', () => {
  const area = { x: 0, y: 25, width: 1512, height: 919 }
  const w = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })
  it('are those whose upper edge is in sight, the one in front first', () => {
    const front = w(300, 100, 800, 600)
    const beside = w(900, 60, 580, 500)
    const behind = w(400, 200, 500, 300)
    expect(framesOn([front, behind, beside], area)).toEqual([front, beside])
  })
  it('are none that fills the screen, is a scrap, or stands on another one', () => {
    expect(framesOn([w(0, 25, 1512, 919)], area)).toEqual([])
    expect(framesOn([w(100, 100, 200, 400), w(100, 100, 400, 90)], area)).toEqual([])
    expect(framesOn([w(1600, 100, 800, 600)], area)).toEqual([])
    // Nor any behind one that does fill it.
    expect(framesOn([w(0, 25, 1512, 919), w(300, 100, 800, 600)], area)).toEqual([])
  })
  it('are three at most', () => {
    expect(framesOn([0, 1, 2, 3, 4].map((i) => w(20 + i * 290, 40 + i, 280, 300)), area)).toHaveLength(3)
  })
})

describe('impacts on a page', () => {
  it('keeps the last one finishing under a new one, and only the newest speaks', () => {
    let list: { kind: string; seq: number }[] = []
    list = withEffect(list, { kind: 'impact', seq: 1 })
    list = withEffect(list, { kind: 'cashin', seq: 2 })
    list = withEffect(list, { kind: 'impact', seq: 3 })
    list = withEffect(list, { kind: 'impact', seq: 4 })
    expect(list.map((x) => x.seq)).toEqual([2, 3, 4])
    expect(lastImpact(list)).toBe(4)
  })
})
