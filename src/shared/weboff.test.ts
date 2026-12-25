import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, migrate, ownSettings, reduce, sampleState, type MayorlyState, type Settings } from '../core/index'
import { promptStep, type AgentApp } from './aiswitch'
import { openStep, streamArm, adArm } from './streamdeath'
import { inBrowser, untilText, webAllOff, webAsked, WEB_FOREVER, webNext, webOn, webOver, webSet, webToggled, webView } from './weboff'

// The browser's triggers off for a while (MAYOR-106).

const NOW = new Date('2026-12-25T15:00:00').getTime()
const MIN = 60_000
const st = (p: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...p })

describe('turning them off', () => {
  it('takes one, or all of them, for so long or until they are turned on, and leaves the rules as they are', () => {
    let s = st()
    s = st(webAsked(s, { id: 'streamOpen', on: false, min: 15 }, NOW)!)
    expect(s.webOff).toEqual({ ai: 0, streamDeath: 0, streamAd: 0, streamOpen: NOW + 15 * MIN, streamMute: 0 })
    expect(s.autoSwitch).toEqual(DEFAULT_SETTINGS.autoSwitch)
    expect([webOn(s, 'streamOpen'), webOn(s, 'ai'), webAllOff(s)]).toEqual([false, true, false])
    s = { ...s, ...webAsked(s, { on: false }, NOW)! }
    expect(webAllOff(s)).toBe(true)
    expect(webNext(s.webOff)).toBeNull()
    s = { ...s, ...webAsked(s, { on: true }, NOW)! }
    expect(s.webOff).toEqual(DEFAULT_SETTINGS.webOff)
  })

  it('turns on the rule of one that is off in Settings, which is what was asked', () => {
    const s = st({ autoSwitch: { ...DEFAULT_SETTINGS.autoSwitch, streamAd: false } })
    expect(webView(s, NOW, '').triggers.find((t) => t.id === 'streamAd')).toEqual({ id: 'streamAd', name: 'The stream plays an ad', on: false, says: 'Off in Settings' })
    expect(webAsked(s, { id: 'streamAd', on: true }, NOW)?.autoSwitch?.streamAd).toBe(true)
    // All on again brings back what was off for now, never a rule somebody turned off.
    expect(webAsked(s, { on: true }, NOW)).toEqual({ webOff: DEFAULT_SETTINGS.webOff })
  })

  it('takes nothing for an ask that is none', () => {
    for (const x of [null, undefined, 'off', {}, { on: 'no' }, { id: 'leaguePlay', on: false }, { id: 7, on: false }]) expect(webAsked(st(), x, NOW)).toBeNull()
    expect(webAsked(st(), { on: false, min: -5 }, NOW)?.webOff?.ai).toBe(WEB_FOREVER)
    expect(webAsked(st(), { on: false, min: 1e9 }, NOW)?.webOff?.ai).toBe(NOW + 7 * 24 * 60 * MIN)
  })

  it('comes back when its time is over, each on its own', () => {
    const off = webSet(webSet(DEFAULT_SETTINGS.webOff, NOW + MIN, ['ai']), WEB_FOREVER, ['streamAd'])
    expect(webNext(off)).toBe(NOW + MIN)
    expect(webOver(off, NOW)).toBeNull()
    expect(webOver(off, NOW + MIN)).toEqual({ ...DEFAULT_SETTINGS.webOff, streamAd: WEB_FOREVER })
  })

  it('is all off and all on by the shortcut, also with one rule off in Settings', () => {
    let s = st({ autoSwitch: { ...DEFAULT_SETTINGS.autoSwitch, streamMute: false } })
    const off = webToggled(s)
    expect(off.off).toBe(true)
    s = { ...s, webOff: off.webOff }
    expect(webAllOff(s)).toBe(true)
    expect(webToggled(s)).toEqual({ webOff: DEFAULT_SETTINGS.webOff, off: false })
    // With one off for a while already, it turns off the rest.
    expect(webToggled({ ...s, webOff: webSet(DEFAULT_SETTINGS.webOff, NOW + MIN, ['ai']) }).off).toBe(true)
  })

  it('says until when', () => {
    expect(untilText(NOW + 40 * MIN, NOW)).toBe('until 3:40 PM')
    expect(untilText(NOW + 10 * 60 * MIN, NOW)).toBe('until Saturday at 1:00 AM')
    expect(untilText(WEB_FOREVER, NOW)).toBe('until you turn it on')
    const v = webView(st({ webOff: webSet(DEFAULT_SETTINGS.webOff, NOW + 40 * MIN) }), NOW, 'Option+Shift+X')
    expect(v).toMatchObject({ off: true, key: 'Option+Shift+X' })
    expect(v.triggers.map((t) => t.says)).toEqual(Array(5).fill('Off until 3:40 PM'))
  })
})

describe('what they do meanwhile', () => {
  let n = 0
  const ctx = (now = NOW) => ({ now, newId: () => `w${++n}`, random: () => 0.5, device: 'here' })
  const world = (webOff: Settings['webOff']): MayorlyState => {
    let s = sampleState(NOW, () => `w${++n}`)
    const step = (a: Parameters<typeof reduce>[1]) => (s = reduce(s, a, ctx()).state)
    step({ type: 'leisure/add', title: 'Watch a stream' })
    const stream = s.leisure.find((l) => l.title === 'Watch a stream')!.id
    step({ type: 'entry/cue-add', id: stream, text: 'the streamer dies' })
    s = { ...s, tokens: [{ id: 'seed', at: NOW, amount: 40, reason: 'tomato', sittingId: null } as never] }
    step({ type: 'entry/capture', text: 'legal: one', start: true })
    step({ type: 'entry/capture', text: 'legal: two', start: true })
    step({ type: 'settings/update', patch: { webOff } })
    return s
  }
  const all = webSet(DEFAULT_SETTINGS.webOff, WEB_FOREVER)
  const prompt = (app: AgentApp) => ({ at: NOW, app, manual: true })

  it('leaves the desk where it is for a prompt on a page, and still switches for one in an app', () => {
    expect((['chatgpt-web', 'claude-web', 'gemini-web', 'aside', 'browser'] as const).every(inBrowser)).toBe(true)
    expect((['claude', 'codex', 'gemini', 'claude-app', 'claude-duet', 'chatgpt-app', 'gemini-app'] as const).some(inBrowser)).toBe(false)
    const s = world(all)
    expect(promptStep(s, prompt('aside'))).toEqual({ act: null, why: "the browser's triggers are off for now" })
    expect(promptStep(s, prompt('claude')).act).not.toBeNull()
    expect(promptStep(world(DEFAULT_SETTINGS.webOff), prompt('aside')).act).not.toBeNull()
  })

  it('lets a stream be watched in peace', () => {
    const page = { title: 'somebody live', live: true }
    expect(openStep(world(DEFAULT_SETTINGS.webOff), 'here', page, { sinceFireMs: Infinity }).act).not.toBeNull()
    expect(openStep(world(all), 'here', page, { sinceFireMs: Infinity })).toEqual({ act: null, why: 'the rule is off' })
    expect([streamArm(world(all), 'here').why, adArm(world(all), 'here').why]).toEqual(['the rule is off', 'the rule is off'])
  })

  it("is this computer's own, through a sync, a launch and an app that never heard of it", () => {
    const s = world(all)
    expect(migrate(JSON.parse(JSON.stringify(s)))!.settings.webOff).toEqual(all)
    expect(ownSettings(s, 'here').settings.webOff).toEqual(all)
    // Taken from another computer by an app from before there was such a thing.
    expect(ownSettings(s, 'there').settings.webOff).toEqual(DEFAULT_SETTINGS.webOff)
    const old = JSON.parse(JSON.stringify(s)) as MayorlyState
    delete (old.settings as Partial<Settings>).webOff
    expect(migrate(old)!.settings.webOff).toEqual(DEFAULT_SETTINGS.webOff)
    const odd = reduce(s, { type: 'settings/update', patch: { webOff: { ai: 'soon', streamAd: -4 } as never } }, ctx()).state
    expect(odd.settings.webOff).toEqual(DEFAULT_SETTINGS.webOff)
  })
})
