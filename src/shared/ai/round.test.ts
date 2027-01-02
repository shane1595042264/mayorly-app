import { describe, expect, it } from 'vitest'
import { ASKERS, emptyState, migrate, sanitiseSettings, type Asker, type VoiceTrigger } from '../../core/index'
import { usageUnknown, WEEK, type Limit, type PlanUsage, type UsageView } from '../usage'
import { planUnknown, routesOf, type PlanStatus } from './plans'
import { goRound, inWindow, needOf, rowsOf, standsWords, withNames, type Stands, type Turns } from './round'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = Date.UTC(2026, 11, 26, 16, 0)
const week = (used: number, inMs: number, more: Partial<Limit> = {}): Limit => ({ id: 'week', name: 'Week', used, resetsAt: NOW + inMs, windowMs: WEEK, main: true, ...more })
const plan = (id: PlanUsage['id'], ...limits: Limit[]): PlanUsage => ({ ...usageUnknown(id), is: 'ready', limits, at: NOW })
const view = (...plans: PlanUsage[]): UsageView => ({ plans, spells: null, reading: [] })
const signed = (id: 'claude' | 'chatgpt', is: PlanStatus['is'] = 'ready'): PlanStatus => ({ ...planUnknown(id), is, quick: `${id}-quick`, better: `${id}-better` })
const stands = (more: Partial<Stands> = {}): Stands => ({ plans: [signed('claude'), signed('chatgpt')], usage: view(plan('claude', week(50, WEEK / 2)), plan('chatgpt', week(50, WEEK / 2)), plan('gemini', week(50, WEEK / 2))), apps: { skydive: true, gemini: true }, ...more })
/** So many questions, one after the other: who was asked. */
function asked(n: number, askers: readonly Asker[], s: Stands, by: 'order' | 'turns' = 'turns'): string[] {
  let turns: Turns = {}
  return Array.from({ length: n }, () => {
    const r = goRound(rowsOf(askers, s, NOW), turns, null, by)
    turns = r.turns
    return r.order[0]?.id
  })
}
const count = (ids: string[]) => ids.reduce<Record<string, number>>((n, id) => ({ ...n, [id]: (n[id] ?? 0) + 1 }), {})

describe('how much a plan has to use up', () => {
  it('is what is left of it for the time there is', () => {
    expect(needOf(plan('claude', week(50, WEEK / 2)), NOW)).toBeCloseTo(1)
    // Three quarters left and a quarter of the week to go.
    expect(needOf(plan('claude', week(25, WEEK / 4)), NOW)).toBeCloseTo(3)
    expect(needOf(plan('claude', week(75, WEEK / 2)), NOW)).toBeCloseTo(0.5)
  })
  it('never makes one the only one, and is nothing at a limit', () => {
    expect(needOf(plan('gemini', week(2, HOUR)), NOW)).toBe(4)
    expect(needOf(plan('claude', week(97, 6 * DAY)), NOW)).toBe(0.25)
    expect(needOf(plan('claude', week(100, DAY)), NOW)).toBe(0)
    expect(needOf(plan('claude', week(20, DAY), week(100, HOUR, { id: '5h', windowMs: 5 * HOUR, main: false })), NOW)).toBe(0)
  })
  it('is as on pace where nobody could read it, or its week has not begun', () => {
    expect([needOf(undefined, NOW), needOf(usageUnknown('claude'), NOW), needOf(plan('claude', { ...week(0, 0), resetsAt: null }), NOW)]).toEqual([1, 1, 1])
  })
})

describe('whose turn it is', () => {
  it('goes round them all, and two on one plan have its turns between them', () => {
    expect(count(asked(60, ASKERS, stands()))).toEqual({ claude: 20, gemini: 20, chatgpt: 10, skydive: 10 })
    // Mixed, and none twice in a row where they are even.
    const ids = asked(30, ASKERS, stands())
    expect(ids.slice(1).filter((id, i) => id === ids[i])).toEqual([])
  })
  it('gives the one with the most to use up the most turns, and the others theirs', () => {
    const s = stands({ usage: view(plan('claude', week(50, WEEK / 2)), plan('chatgpt', week(50, WEEK / 2)), plan('gemini', week(8, 9 * HOUR))) })
    expect(count(asked(60, ASKERS, s))).toEqual({ gemini: 40, claude: 10, chatgpt: 5, skydive: 5 })
  })
  it('passes over one that is off, signed out or not here, leaves one at its limit for last, and asks the next where one does not answer', () => {
    const off = ASKERS.map((a) => (a.id === 'skydive' ? { ...a, on: false } : a))
    expect(new Set(asked(20, off, stands()))).toEqual(new Set(['claude', 'chatgpt', 'gemini']))
    expect(new Set(asked(20, ASKERS, stands({ plans: [signed('claude', 'out'), signed('chatgpt')], apps: { skydive: true, gemini: false } })))).toEqual(new Set(['chatgpt', 'skydive']))
    const s = stands({ usage: view(plan('claude', week(100, DAY)), plan('chatgpt', week(50, WEEK / 2)), plan('gemini', week(50, WEEK / 2))) })
    expect(new Set(asked(20, ASKERS, s))).toEqual(new Set(['chatgpt', 'skydive', 'gemini']))
    // Last of all, since it may have been read wrong.
    expect(goRound(rowsOf(ASKERS, s, NOW), {}).order.map((r) => r.id)).toEqual(['gemini', 'chatgpt', 'skydive', 'claude'])
  })
  it('with all of them at their limit it is whoever is back first, and with none of them nobody', () => {
    const s = stands({ usage: view(plan('claude', week(100, 3 * DAY)), plan('chatgpt', week(100, DAY)), plan('gemini', week(100, 2 * DAY))) })
    expect(goRound(rowsOf(ASKERS, s, NOW), {}).order.map((r) => r.id)).toEqual(['chatgpt', 'skydive', 'gemini', 'claude'])
    expect(goRound(rowsOf(ASKERS, stands({ plans: [], apps: { skydive: false, gemini: false } }), NOW), { claude: 3 })).toEqual({ order: [], turns: { claude: 3 } })
  })
  it('takes another app of theirs in, once it has a shortcut', () => {
    const more: Asker[] = [...ASKERS, { id: 'x', on: true, name: 'Aside', keys: 'Alt+J' }, { id: 'y', on: true, name: 'Grok' }]
    expect(count(asked(80, more, stands()))).toEqual({ claude: 20, gemini: 20, chatgpt: 10, skydive: 10, x: 20 })
    expect(rowsOf(more, stands(), NOW).slice(-2).map((r) => [r.name, r.is, standsWords(r, NOW, 'Option+J')])).toEqual([['Aside', 'ready', 'Answers in its own window, Option+J'], ['Grok', 'keys', 'Needs the shortcut that opens it']])
  })
  it('asks the plans in that order, in the window, and one by its name alone', () => {
    const order = goRound(rowsOf(ASKERS, stands(), NOW), { chatgpt: 5 }).order
    expect(inWindow(order)).toEqual(['chatgpt', 'claude'])
    const plans = [signed('claude'), signed('chatgpt')]
    expect(routesOf('', 'better', plans, inWindow(order))).toEqual([{ by: 'chatgpt', model: 'chatgpt-better' }, { by: 'claude', model: 'claude-better' }])
    expect(routesOf('', 'quick', plans, ['claude'])).toEqual([{ by: 'claude', model: 'claude-quick' }])
    // The model that was picked for it, and never a pick of another in its place.
    expect(routesOf('claude:opus', 'better', plans, ['claude'])).toEqual([{ by: 'claude', model: 'opus' }])
    expect(routesOf('claude:opus', 'better', plans, ['chatgpt'])).toEqual([{ by: 'chatgpt', model: 'chatgpt-better' }])
  })
})

describe('in the order they put them', () => {
  it('is the first of them that can, every time, and the next where that one cannot', () => {
    expect(ASKERS.map((a) => a.id)).toEqual(['gemini', 'chatgpt', 'claude', 'skydive'])
    expect(new Set(asked(9, ASKERS, stands(), 'order'))).toEqual(new Set(['gemini']))
    const s = stands({ usage: view(plan('claude', week(50, WEEK / 2)), plan('chatgpt', week(50, WEEK / 2)), plan('gemini', week(10, DAY), week(100, HOUR, { id: '5h', windowMs: 5 * HOUR, main: false }))) })
    // At its limit it comes last; and whose turn it was meanwhile is left as it is.
    const r = goRound(rowsOf(ASKERS, s, NOW), { claude: 3 }, null, 'order')
    expect([r.order.map((x) => x.id), r.turns]).toEqual([['chatgpt', 'claude', 'skydive', 'gemini'], { claude: 3 }])
    const mine = [...ASKERS].reverse().map((a) => ({ ...a, on: a.id !== 'skydive' }))
    expect(goRound(rowsOf(mine, stands(), NOW), {}, null, 'order').order.map((x) => x.id)).toEqual(['claude', 'chatgpt', 'gemini'])
    // Skydive is on and hears it.
    expect(goRound(rowsOf(ASKERS, stands(), NOW), {}, 'skydive', 'order').order[0].id).toBe('skydive')
  })
  it('has Gemini answer here where Google\'s program is signed in, else in its app, and says which', () => {
    const row = (is: PlanStatus['is'], gemini: boolean) => rowsOf(ASKERS, stands({ plans: [{ ...planUnknown('gemini'), is }], apps: { skydive: true, gemini } }), NOW)[0]
    expect([row('ready', true), row('out', true), row('missing', true), row('out', false), row('missing', false)].map((r) => [r.here, r.is])).toEqual([[true, 'ready'], [false, 'ready'], [false, 'ready'], [true, 'out'], [true, 'missing']])
    expect(standsWords(row('missing', true), NOW)).toBe('Answers in its own app')
  })
})

describe('words that ask a certain one', () => {
  const ask: VoiceTrigger = { id: 'ask', words: 'ask AI', does: 'ask', keys: '', enter: true }
  it('come with "ask AI", for those that are here, and never over words of their own', () => {
    expect(withNames([ask], ASKERS, (id) => id !== 'gemini').map((t) => [t.words, t.to])).toEqual([['ask AI', undefined], ['ask ChatGPT', 'chatgpt'], ['ask Claude', 'claude'], ['ask Skydive', 'skydive']])
    const mine: VoiceTrigger = { id: 'mine', words: 'Ask Claude', does: 'type', keys: 'Alt+J', enter: true }
    expect(withNames([ask, mine], ASKERS, () => true).filter((t) => /claude/i.test(t.words))).toEqual([mine])
    expect(withNames([mine], ASKERS, () => true)).toEqual([mine])
  })
})

describe('the AIs in the settings', () => {
  /** As a save with these is loaded, and then as they are kept once something is changed. */
  const loads = (v: object) => migrate({ ...emptyState(), settings: { ...emptyState().settings, voice: v } })!.settings
  const voice = (v: object) => sanitiseSettings(loads(v)).voice
  const types = { id: 'ask', words: 'ask AI', does: 'type', keys: 'Alt+Space', enter: true }
  it('an "ask AI" that typed into whatever one shortcut opened goes round them all, once', () => {
    const v = voice({ on: true, triggers: [types, { id: 'm', words: 'mute me', does: 'keys', keys: 'Cmd+Shift+M', enter: true }] })
    expect(v.triggers.map((t) => [t.words, t.does, t.keys])).toEqual([['ask AI', 'ask', ''], ['mute me', 'keys', 'Cmd+Shift+M']])
    expect(v.askers).toEqual(ASKERS)
    // At once, not when a setting is next changed.
    expect(loads({ triggers: [types] }).voice.triggers[0]).toMatchObject({ does: 'ask', keys: '' })
    // Set so again, it stays.
    expect(voice({ ...v, triggers: [types] }).triggers[0]).toMatchObject({ does: 'type', keys: 'Alt+Space' })
    // The shortcut it had is the one that opens Skydive.
    expect(voice({ triggers: [{ ...types, keys: 'Alt+J', at: 'KeyJ' }] }).askers.find((a) => a.id === 'skydive')).toEqual({ id: 'skydive', on: true, keys: 'Alt+J', at: 'KeyJ' })
  })
  it('keeps the four it knows whatever is in the save, and those of their own by their names, in the order they are in', () => {
    const v = voice({ askBy: 'order', askers: [{ id: 'gemini', on: false }, { id: 'skydive', on: true, keys: '' }, { id: 'a', on: true, name: '  Aside ', keys: 'Alt+J' }, { id: 'a', on: true, name: 'Twice' }, null, { name: 'none' }] })
    expect(v.askers).toEqual([{ id: 'gemini', on: false }, { id: 'skydive', on: true }, { id: 'a', on: true, name: 'Aside', keys: 'Alt+J' }, { id: 'chatgpt', on: true }, { id: 'claude', on: true }])
  })
  it('a save from before their order said anything has them put into the one to begin with, once', () => {
    const before = [{ id: 'claude', on: true }, { id: 'a', on: true, name: 'Aside', keys: 'Alt+J' }, { id: 'chatgpt', on: false }, { id: 'skydive', on: true, keys: 'Alt+K' }, { id: 'gemini', on: true }]
    const v = voice({ askers: before })
    expect([v.askBy, v.askers.map((a) => a.id)]).toEqual(['order', ['gemini', 'chatgpt', 'claude', 'skydive', 'a']])
    expect(v.askers.find((a) => a.id === 'chatgpt')!.on).toBe(false)
    expect(voice({ ...v, askers: before }).askers.map((a) => a.id)).toEqual(['claude', 'a', 'chatgpt', 'skydive', 'gemini'])
  })
})
