import { describe, expect, it } from 'vitest'
import {
  accountCopy, alarmInstead, baseOf, DEFAULT_SETTINGS, DEVICE_SETTINGS, entryTomatoes, isDeviceOnly, leftAt, migrate, ownSettings, reduce, sampleState, SCOPES, scopeOf, settingOf, syncContent, thereNow, timersOf, unheld,
  type Action, type MayorlyState, type Scope, type ScopedKey, type SyncBase,
} from './index'
import { LATELY_MS, lately } from '../shared/lately'

// MAYOR-79: a setting is the same on every device, or this device's own, and a person turns each round on each
// device. The founder's case first: rests start on their own on the laptop and wait on the phone.

const T0 = Date.parse('2026-12-23T15:00:00Z')
const MIN = 60_000
let n = 0

const run = (s: MayorlyState, a: Action, now: number, device: string) => reduce(s, a, { now, newId: () => `n${++n}`, random: () => 0.5, device }).state
/** Somebody does something at a device. */
const act = (s: MayorlyState, device: string, now: number, a: Action) => run(run(s, { type: 'desk/claim', name: device }, now, device), a, now, device)
const set = (s: MayorlyState, device: string, patch: Extract<Action, { type: 'settings/update' }>['patch'], now = T0) => run(s, { type: 'settings/update', patch }, now, device)
const turn = (s: MayorlyState, device: string, key: ScopedKey, scope: Scope) => run(s, { type: 'settings/scope', key, scope }, T0, device)
/** The page somebody has the Settings on, with what it remembers of the last minutes. */
const page = (device: string) => {
  const meant = lately()
  return (s: MayorlyState, a: Action, now = T0) => run(s, meant(s, a, now), now, device)
}
/** What a device sends, as the server has it. */
const doc = (s: MayorlyState) => JSON.parse(JSON.stringify(accountCopy(unheld(s)))) as MayorlyState
/** A device that changed nothing itself takes it whole. */
const hear = (s: MayorlyState, device: string, sent: MayorlyState, now = T0) => run(s, { type: 'sync/replace', state: doc(sent) }, now, device)
/** One that did merges it, against what they last had in common. */
const meetIn = (s: MayorlyState, device: string, sent: MayorlyState, base: SyncBase | null, now = T0) =>
  run(s, { type: 'sync/merge', state: doc(sent), syncedAt: T0 - MIN, base: base && (JSON.parse(JSON.stringify(baseOf(base))) as SyncBase), computer: !device.startsWith('phone') }, now, device)
/** What it says to the others, to compare: the same means there is nothing to send. */
const says = (s: MayorlyState, device: string) => syncContent(s, device)

/** Two devices in step: rests and focus start on their own, 25 and 5 minutes. */
function pair() {
  let s: MayorlyState = { ...sampleState(T0 - 60 * MIN, () => `s${++n}`), entries: [], leisure: [], tokens: [], segments: [], sittings: [], supersets: [] }
  s = set(s, 'mac', { focusMin: 25, shortRestMin: 5, longRestMin: 15, longRestEvery: 4, autoStartFocus: true, autoStartRest: true }, T0 - 60 * MIN)
  s = run(s, { type: 'entry/capture', text: 'legal: Report' }, T0 - 60 * MIN, 'mac')
  return { mac: s, phone: hear(s, 'phone-1', s), report: s.entries[0].id }
}

describe('a setting this device keeps to itself', () => {
  it('stays through every sync, and nobody else hears of it: rests start on the laptop and wait on the phone', () => {
    const { mac, phone, report } = pair()
    const own = set(turn(phone, 'phone-1', 'autoStartRest', 'device'), 'phone-1', { autoStartRest: false })
    expect([scopeOf(own, 'autoStartRest'), own.settings.autoStartRest, doc(own).settings.autoStartRest, 'here' in doc(own)]).toEqual(['device', false, true, false])
    // Nothing to send, before or after.
    expect(says(own, 'phone-1')).toBe(says(phone, 'phone-1'))
    // The laptop changes another setting, then this very one, and the phone takes both ways of hearing of it.
    const longer = set(mac, 'mac', { shortRestMin: 10, autoStartRest: false })
    const back = set(longer, 'mac', { autoStartRest: true })
    for (const heard of [hear(own, 'phone-1', back), meetIn(run(own, { type: 'entry/capture', text: 'Milk' }, T0, 'phone-1'), 'phone-1', back, own)]) {
      expect([heard.settings.autoStartRest, heard.settings.shortRestMin, doc(heard).settings.autoStartRest]).toEqual([false, 10, true])
      expect(scopeOf(heard, 'autoStartRest')).toBe('device')
    }
    // The desk goes by the settings of the device it runs on.
    const at = (s: MayorlyState, device: string) => run(act(s, device, T0, { type: 'desk/select', entryId: report }), { type: 'desk/tick' }, T0 + 26 * MIN, device).desk
    expect([at(back, 'mac').status, at(own, 'phone-1').status]).toEqual(['running', 'ready'])
    expect([at(back, 'mac').block?.kind, at(own, 'phone-1').block?.kind]).toEqual(['rest', 'rest'])
  })

  it('and going back to Universal, it is what the others have by then; its own value comes back if it is turned round again', () => {
    const { mac, phone } = pair()
    let own = set(turn(phone, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 })
    own = hear(own, 'phone-1', set(mac, 'mac', { focusMin: 30 }))
    expect(own.settings.focusMin).toBe(50)
    const joined = turn(own, 'phone-1', 'focusMin', 'universal')
    expect([joined.settings.focusMin, scopeOf(joined, 'focusMin'), doc(joined).settings.focusMin]).toEqual([30, 'universal', 30])
    // Joining the others changes nothing for them.
    expect(says(joined, 'phone-1')).toBe(says(own, 'phone-1'))
    expect(turn(joined, 'phone-1', 'focusMin', 'device').settings.focusMin).toBe(50)
    // Universal again, a change here is for all.
    expect(hear(mac, 'mac', set(joined, 'phone-1', { focusMin: 45 })).settings.focusMin).toBe(45)
  })

  it('stays as it is on the screen when it was set here since, for all: what it was here once before is past', () => {
    const { mac, phone } = pair()
    // Kept to the phone and back, just to look. Weeks later rests are turned off for all, and then kept to the phone.
    const looked = turn(turn(phone, 'phone-1', 'autoStartRest', 'device'), 'phone-1', 'autoStartRest', 'universal')
    const off = turn(set(looked, 'phone-1', { autoStartRest: false }), 'phone-1', 'autoStartRest', 'device')
    expect([off.settings.autoStartRest, doc(off).settings.autoStartRest]).toEqual([false, false])
    // One that starts as a computer's own: the key set here last is the key it keeps.
    const hk = (s: MayorlyState, capture: string) => ({ hotkeys: { ...s.settings.hotkeys, capture } })
    const all = turn(turn(turn(set(mac, 'mac', hk(mac, 'Alt+K')), 'mac', 'hotkeys', 'universal'), 'mac', 'hotkeys', 'device'), 'mac', 'hotkeys', 'universal')
    const mine = turn(set(all, 'mac', hk(all, 'Alt+J')), 'mac', 'hotkeys', 'device')
    expect([mine.settings.hotkeys.capture, (doc(mine).common?.hotkeys as { capture: string }).capture]).toEqual(['Alt+J', 'Alt+J'])
    // Another device's change is no word of this one's: what it had comes back.
    const joined = turn(set(turn(phone, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 }), 'phone-1', 'focusMin', 'universal')
    expect(turn(hear(joined, 'phone-1', set(mac, 'mac', { focusMin: 30 })), 'phone-1', 'focusMin', 'device').settings.focusMin).toBe(50)
  })

  it('is no change of the account\'s in a merge, whichever way the two copies differ', () => {
    const { mac, phone } = pair()
    // Kept at 50 here; the laptop makes it 30 for all while something else is changed here.
    const own = set(set(turn(phone, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 }), 'phone-1', { shortRestMin: 7 })
    const met = meetIn(own, 'phone-1', set(mac, 'mac', { focusMin: 30 }), phone)
    expect([met.settings.focusMin, met.settings.shortRestMin, doc(met).settings.focusMin, doc(met).settings.shortRestMin]).toEqual([50, 7, 30, 7])
    // And changed for all here before it was kept: that change is still this device's to send.
    const said = set(turn(set(phone, 'phone-1', { focusMin: 40 }), 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 })
    const sent = meetIn(said, 'phone-1', set(mac, 'mac', { longRestMin: 20 }), phone)
    expect([doc(sent).settings.focusMin, doc(sent).settings.longRestMin, sent.settings.focusMin]).toEqual([40, 20, 50])
  })

  it('of a group, only that one: the clerk may ask here what it does by itself elsewhere', () => {
    const { mac, phone } = pair()
    const clerk = (s: MayorlyState) => [s.settings.clerk.createLedgers, s.settings.clerk.consolidate]
    const base = set(mac, 'mac', { clerk: { ...mac.settings.clerk, createLedgers: true, consolidate: true } })
    let own = turn(hear(phone, 'phone-1', base), 'phone-1', 'clerk.createLedgers', 'device')
    own = set(own, 'phone-1', { clerk: { ...own.settings.clerk, createLedgers: false } })
    const heard = hear(own, 'phone-1', set(base, 'mac', { clerk: { ...base.settings.clerk, consolidate: false } }))
    expect([clerk(heard), clerk(doc(heard))]).toEqual([[false, false], [true, false]])
  })

  it('a set of hotkeys put away before an update comes back with the key that is new since', () => {
    const { mac } = pair()
    const { find: _, ...before } = set(mac, 'mac', { hotkeys: { ...mac.settings.hotkeys, capture: 'Alt+J' } }).settings.hotkeys
    const heard = { ...mac, here: { kept: [], account: {}, own: { hotkeys: before } }, common: { hotkeys: mac.settings.hotkeys } } as MayorlyState
    const { hotkeys } = turn(heard, 'mac', 'hotkeys', 'device').settings
    expect([hotkeys.capture, hotkeys.find]).toEqual(['Alt+J', DEFAULT_SETTINGS.hotkeys.find])
  })

  it('a phone whose next block waits is said to have ended once its block has, and one whose blocks go on is not', () => {
    const { mac, phone, report } = pair()
    const seen = (patch: Extract<Action, { type: 'settings/update' }>['patch']) => {
      const kept = set((Object.keys(patch) as ScopedKey[]).reduce((s, k) => turn(s, 'phone-1', k, 'device'), phone), 'phone-1', patch)
      const held = hear(mac, 'mac', act(kept, 'phone-1', T0, { type: 'desk/select', entryId: report }), T0 + 1000)
      return [24, 26, 31, 300].map((min) => thereNow(held, T0 + min * MIN)!.over)
    }
    expect(seen({ autoStartRest: false })).toEqual([false, true, true, true])
    // The rest starts by itself, and what comes after it waits.
    expect(seen({ autoStartFocus: false })).toEqual([false, false, true, true])
    expect(seen({})).toEqual([false, false, false, false])
  })

  it('a blitz gone on with at a device of another focus length is not taken for left between two of its tomatoes', () => {
    const { mac, phone } = pair()
    const long = set(turn(phone, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 })
    const blitz = act(long, 'phone-1', T0, { type: 'desk/deploy', mode: 'blitz' })
    const here = act(hear(mac, 'mac', blitz, T0 + 1000), 'mac', T0 + 5 * MIN, { type: 'entry/capture', text: 'Milk' })
    const there = (heard: number) => unheld(hear(blitz, 'phone-1', run(here, { type: 'desk/tick' }, T0 + heard * MIN, 'mac'), T0 + heard * MIN + 1000))
    expect([timersOf(there(5)).focusMin, there(5).desk.device!.name]).toEqual([25, 'mac'])
    // A computer that is up says so as each tomato ripens: this sitting's take 50 minutes.
    expect([34, 51].map((min) => leftAt(there(5), T0 + min * MIN, null))).toEqual([null, null])
    expect([80, 101].map((min) => leftAt(there(50), T0 + min * MIN, null))).toEqual([null, null])
    expect(leftAt(there(50), T0 + 103 * MIN, null)).toBe(T0 + 50 * MIN)
  })

  it('a block after a rest skipped, or its task picked, on another device is as long as that one has it', () => {
    const { mac, phone, report } = pair()
    const long = set(turn(phone, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 })
    const rest = run(act(long, 'phone-1', T0, { type: 'desk/select', entryId: report }), { type: 'desk/tick' }, T0 + 51 * MIN, 'phone-1')
    const held = hear(mac, 'mac', rest, T0 + 51 * MIN)
    expect(held.desk.block?.kind).toBe('rest')
    for (const a of [{ type: 'desk/skipRest' }, { type: 'desk/select', entryId: report }, { type: 'desk/skip' }] as const)
      expect([a.type, act(held, 'mac', T0 + 52 * MIN, a).desk.block?.durationMs, act(rest, 'phone-1', T0 + 52 * MIN, a).desk.block?.durationMs]).toEqual([a.type, 25 * MIN, 50 * MIN])
  })
})

describe('a setting that starts as a device\'s own', () => {
  it('made universal, it is every device\'s, each remembering what it had; a change on one is a change on all', () => {
    const { mac, phone } = pair()
    const quiet = set(mac, 'mac', { sound: false })
    expect([scopeOf(quiet, 'sound'), hear(phone, 'phone-1', quiet).settings.sound]).toEqual(['device', true])
    const all = turn(quiet, 'mac', 'sound', 'universal')
    const heard = hear(phone, 'phone-1', all)
    expect([scopeOf(heard, 'sound'), heard.settings.sound]).toEqual(['universal', false])
    // Changed on the phone, it is changed on the laptop.
    const loud = set(heard, 'phone-1', { sound: true })
    expect(says(loud, 'phone-1')).not.toBe(says(heard, 'phone-1'))
    expect(hear(all, 'mac', loud).settings.sound).toBe(true)
    // The phone keeps its own after all: what it had before, and the laptop's changes pass it by.
    const own = turn(heard, 'phone-1', 'sound', 'device')
    expect([own.settings.sound, scopeOf(own, 'sound')]).toEqual([true, 'device'])
    const later = hear(own, 'phone-1', set(set(all, 'mac', { sound: true }), 'mac', { sound: false }))
    expect([later.settings.sound, later.common?.sound]).toEqual([true, false])
    // Turned round once more, it joins the others: theirs stands.
    expect(turn(later, 'phone-1', 'sound', 'universal').settings.sound).toBe(false)
  })

  it('one rule of the auto switch is universal and the others stay each computer\'s', () => {
    const { mac, phone } = pair()
    const rules = (s: MayorlyState) => [s.settings.autoSwitch.aiPrompt, s.settings.autoSwitch.streamAd]
    const on = set(mac, 'mac', { autoSwitch: { ...mac.settings.autoSwitch, aiPrompt: true, streamAd: false } })
    const pc = set(phone, 'pc', { autoSwitch: { ...phone.settings.autoSwitch, aiPrompt: false, streamAd: true } })
    const heard = hear(pc, 'pc', turn(on, 'mac', 'autoSwitch.aiPrompt', 'universal'))
    expect(rules(heard)).toEqual([true, true])
    // Changing its neighbour here says nothing to the others.
    expect(says(set(heard, 'pc', { autoSwitch: { ...heard.settings.autoSwitch, streamAd: false } }), 'pc')).toBe(says(heard, 'pc'))
  })

  it('of one group two devices changed different parts of at once, both changes stand', () => {
    const { mac } = pair()
    const all = (['hotkeys', 'impact'] as const).reduce((s, key) => turn(s, 'mac', key, 'universal'), mac)
    const pc = hear(mac, 'pc', all)
    const macs = set(all, 'mac', { hotkeys: { ...all.settings.hotkeys, capture: 'Alt+K' }, impact: { ...all.settings.impact, words: false } })
    const pcs = set(pc, 'pc', { hotkeys: { ...pc.settings.hotkeys, find: 'Alt+J' }, impact: { ...pc.settings.impact, everyScreen: true } })
    const met = meetIn(pcs, 'pc', macs, all)
    for (const s of [met, hear(macs, 'mac', met)]) {
      expect([s.settings.hotkeys.capture, s.settings.hotkeys.find, s.settings.impact.words, s.settings.impact.everyScreen]).toEqual(['Alt+K', 'Alt+J', false, true])
    }
  })

  it('two made universal on two devices at once are both; one another version tells more of keeps what this one has', () => {
    const { mac, phone } = pair()
    const a = turn(set(mac, 'mac', { trayTimer: true }), 'mac', 'trayTimer', 'universal')
    const b = turn(set(phone, 'pc', { sound: false }), 'pc', 'sound', 'universal')
    const both = meetIn(b, 'pc', a, phone)
    expect([both.common, both.settings.sound, both.settings.trayTimer]).toEqual([{ trayTimer: true, sound: false }, false, true])
    // An older app elsewhere knows of fewer moments, a newer one of a setting this one has never heard of.
    const { switch: only } = mac.settings.impact.styles
    const odd = { ...doc(a), common: { impact: { made: 2, styles: { switch: only === 'off' ? 'ripple' : 'off' } }, 'hud.tail': 7, sound: 'loud' } } as unknown as MayorlyState
    const heard = hear(mac, 'mac', odd)
    expect(Object.keys(heard.settings.impact.styles).sort()).toEqual(Object.keys(mac.settings.impact.styles).sort())
    expect([heard.settings.impact.styles.switch, typeof heard.settings.sound, (doc(heard).common as Record<string, unknown>)['hud.tail']]).toEqual([only === 'off' ? 'ripple' : 'off', 'boolean', 7])
  })

  it('a young one made universal stays so through a launch, which puts back only what came from an app that did not know whose it is', () => {
    const { mac, phone } = pair()
    const eyes = { ...DEFAULT_SETTINGS.eyes, on: true }
    const launched = (s: MayorlyState, device: string) => ownSettings(migrate(JSON.parse(JSON.stringify(s)))!, device)
    const looking = (s: MayorlyState, device: string) => [scopeOf(s, 'eyes.on'), s.settings.eyes.on, launched(s, device).settings.eyes.on]
    // On at the Mac alone, and off on the phone that hears of it, also where an old app had taken it over.
    const on = set(mac, 'mac', { eyes })
    expect(looking(on, 'mac')).toEqual(['device', true, true])
    expect(looking(hear(phone, 'phone-1', on), 'phone-1')).toEqual(['device', false, false])
    expect(looking({ ...phone, settings: doc(on).settings }, 'phone-1')).toEqual(['device', true, false])
    // For all of them: the phone has it, and goes on having it when it is opened again.
    const all = turn(on, 'mac', 'eyes.on', 'universal')
    const heard = hear(phone, 'phone-1', all)
    expect(looking(all, 'mac')).toEqual(['universal', true, true])
    expect(looking(heard, 'phone-1')).toEqual(['universal', true, true])
    // Its own again there: off, as it was, and what is set on it from then on is its own through every launch.
    const own = turn(heard, 'phone-1', 'eyes.on', 'device')
    expect(looking(own, 'phone-1')).toEqual(['device', false, false])
    expect(looking(set(own, 'phone-1', { eyes }), 'phone-1')).toEqual(['device', true, true])
    // And the Mac's its own again: as it had it.
    expect(looking(turn(all, 'mac', 'eyes.on', 'device'), 'mac')).toEqual(['device', true, true])
    // Turned to this device by somebody at a PC that only ever had it from the others: theirs to keep, on.
    const pc = turn(turn(hear(pair().mac, 'pc', all), 'pc', 'eyes.on', 'device'), 'pc', 'eyes.on', 'universal')
    expect(looking(pc, 'pc')).toEqual(['universal', true, true])
  })

  it('of the eye break the phone turns only its switch: when it counts and which screens go black stay each computer\'s', () => {
    const { mac, phone } = pair()
    const pc = set(mac, 'pc', { eyes: { on: true, when: 'always', everyScreen: false, skipped: 'part', force: true, video: true } })
    const on = turn(set(phone, 'phone-1', { eyes: { ...phone.settings.eyes, on: true } }), 'phone-1', 'eyes.on', 'universal')
    expect(hear(pc, 'pc', on).settings.eyes).toEqual({ on: true, when: 'always', everyScreen: false, skipped: 'part', force: true, video: true })
    const off = set(on, 'phone-1', { eyes: { ...on.settings.eyes, on: false } })
    expect(hear(pc, 'pc', off).settings.eyes).toEqual({ on: false, when: 'always', everyScreen: false, skipped: 'part', force: true, video: true })
  })

  it('an alarm of one\'s own is a file on the computer it was given to: elsewhere what was there before plays, and never silence', () => {
    const { mac, phone } = pair()
    const file = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
    const gong = set(mac, 'mac', { alarms: { work: { tone: 'custom', customId: file(1), customName: 'gong.mp3' }, rest: { tone: 'custom', customId: file(2), customName: 'waves.mp3' } } })
    const pc = set(phone, 'pc', { alarms: { work: { tone: 'custom', customId: file(3), customName: 'bird.mp3' }, rest: { tone: 'silent' } } })
    const all = turn(gong, 'mac', 'alarms', 'universal')
    const heard = hear(pc, 'pc', all)
    expect([heard.settings.alarms.work.customName, alarmInstead(heard, 'work').customName, alarmInstead(heard, 'rest').tone]).toEqual(['gong.mp3', 'bird.mp3', 'classic'])
    // Another given to the PC is everybody's too, and the Mac goes on with its own.
    const bell = hear(all, 'mac', set(heard, 'pc', { alarms: { ...heard.settings.alarms, work: { tone: 'custom', customId: file(4), customName: 'horn.mp3' } } }))
    expect([bell.settings.alarms.work.customName, alarmInstead(bell, 'work').customName]).toEqual(['horn.mp3', 'gong.mp3'])
  })
})

describe('what an AI agent changes of a setting that starts as a device\'s own', () => {
  const order = (s: MayorlyState, device: string | null, patch: Extract<Action, { type: 'settings/order' }>['patch'], now = T0) => run(doc(s), { type: 'settings/order', device, patch }, now, 'mayorly-connector')

  it('is one change for all once it is universal, which the next word from anybody leaves alone', () => {
    const { mac, phone } = pair()
    const all = turn(mac, 'mac', 'sound', 'universal')
    const there = hear(phone, 'phone-1', all)
    for (const device of ['mac', null]) {
      const asked = order(all, device, { sound: false })
      const [atMac, atPhone] = [hear(all, 'mac', asked), hear(there, 'phone-1', asked)]
      expect([asked.common?.sound, atMac.settings.sound, atPhone.settings.sound]).toEqual([false, false, false])
      // Nothing left to send, and the next document from anybody says the same.
      expect([says(atMac, 'mac'), says(atPhone, 'phone-1')]).toEqual([says(hear(atMac, 'mac', asked), 'mac'), says(hear(atPhone, 'phone-1', asked), 'phone-1')])
      const more = run(doc(asked), { type: 'entry/capture', text: 'Milk' }, T0 + MIN, 'mayorly-connector')
      expect([hear(atMac, 'mac', more).settings.sound, hear(atPhone, 'phone-1', more).settings.sound]).toEqual([false, false])
    }
  })

  it('is not carried out again over what somebody has chosen since, by a device that hears of it late', () => {
    const { mac, phone } = pair()
    const all = turn(mac, 'mac', 'sound', 'universal')
    const there = hear(phone, 'phone-1', all)
    const loud = set(hear(all, 'mac', order(all, null, { sound: false })), 'mac', { sound: true }, T0 + MIN)
    const late = hear(there, 'phone-1', loud, T0 + 60 * MIN)
    expect([late.settings.sound, late.common?.sound]).toEqual([true, true])
    // A computer that signs in weeks later, too.
    const pc = hear(pair().mac, 'pc', loud, T0 + 20 * 24 * 60 * MIN)
    expect([pc.settings.sound, pc.common?.sound]).toEqual([true, true])
  })

  it('reaches the one that keeps its own, as it reaches each while it is their own, and only the part that is', () => {
    const { mac, phone } = pair()
    const quiet = hear(mac, 'mac', order(mac, 'mac', { sound: false }))
    expect([quiet.settings.sound, quiet.common, hear(phone, 'phone-1', order(mac, 'mac', { sound: false })).settings.sound]).toEqual([false, undefined, true])
    const all = turn(turn(mac, 'mac', 'sound', 'universal'), 'mac', 'autoSwitch.aiPrompt', 'universal')
    const own = turn(hear(phone, 'pc', all), 'pc', 'sound', 'device')
    const asked = order(all, 'pc', { sound: false, trayTimer: true, autoSwitch: { aiPrompt: true, streamAd: false } })
    const pc = hear(own, 'pc', asked)
    expect([pc.settings.sound, pc.settings.trayTimer, pc.settings.autoSwitch.aiPrompt, pc.settings.autoSwitch.streamAd]).toEqual([false, true, true, false])
    expect(asked.common).toEqual({ sound: false, 'autoSwitch.aiPrompt': true })
    // The Mac has the shared ones by the account, and the rest, asked of the PC, passes it by.
    const at = hear(all, 'mac', asked)
    expect([at.settings.sound, at.settings.autoSwitch.aiPrompt, at.settings.trayTimer, at.settings.autoSwitch.streamAd]).toEqual([false, true, mac.settings.trayTimer, mac.settings.autoSwitch.streamAd])
  })
})

describe('what an AI agent changes on the computer that runs the desk, which keeps it to itself', () => {
  const order = (s: MayorlyState, device: string | null, patch: Extract<Action, { type: 'settings/order' }>['patch']) => run(doc(s), { type: 'settings/order', device, patch }, T0, 'mayorly-connector')

  it('changes there alone, and for all when all were asked', () => {
    const { mac, phone, report } = pair()
    const all = turn(turn(mac, 'mac', 'sound', 'universal'), 'mac', 'trayTimer', 'universal')
    const there = hear(phone, 'phone-1', all)
    // Its claim says what it keeps, whether it had the desk before or took it since.
    const ran = turn(act(all, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', 'sound', 'device')
    const takes = act(turn(all, 'mac', 'sound', 'device'), 'mac', T0, { type: 'desk/select', entryId: report })
    for (const own of [ran, takes]) {
      expect(own.desk.device?.keeps).toEqual(['sound'])
      const asked = order(own, 'mac', { sound: false, trayTimer: false })
      expect(asked.common).toMatchObject({ sound: true, trayTimer: false })
      const [atMac, atPhone] = [hear(own, 'mac', asked), hear(there, 'phone-1', asked)]
      expect([atMac.settings.sound, atMac.settings.trayTimer, atPhone.settings.sound, atPhone.settings.trayTimer]).toEqual([false, false, true, false])
      const every = order(own, null, { sound: false })
      expect([every.common?.sound, hear(own, 'mac', every).settings.sound, hear(there, 'phone-1', every).settings.sound]).toEqual([false, false, false])
      // Universal there again, its claim says nothing of it any more.
      expect(turn(own, 'mac', 'sound', 'universal').desk.device?.keeps).toBeUndefined()
    }
  })
})

describe('a device that updates from an app from before there was a choice', () => {
  /** What such an app makes of a document: its own settings stay, and what it does not know is carried along. */
  const before79 = (s: MayorlyState, sent: MayorlyState): MayorlyState => {
    const { eyes: _e, runWhenClosed: _r, ...mine } = s.settings
    return { ...doc(sent), settings: { ...doc(sent).settings, ...Object.fromEntries(DEVICE_SETTINGS.filter((k) => k in mine).map((k) => [k, s.settings[k]])) } } as MayorlyState
  }

  it('has the account\'s value of a part it did not know of yet, and shows it, though its own save has none', () => {
    const { mac, phone } = pair()
    const all = turn(set(mac, 'mac', { eyes: { ...mac.settings.eyes, skipped: 'part' } }), 'mac', 'eyes.skipped', 'universal')
    // From before the eye break had it.
    const old = before79(phone, all)
    const known: Partial<MayorlyState['settings']['eyes']> = { ...phone.settings.eyes }
    delete known.skipped
    const saved = { ...old, settings: { ...old.settings, eyes: known } } as MayorlyState
    const pc = ownSettings(migrate(JSON.parse(JSON.stringify(saved)))!, 'pc')
    expect(pc.settings.eyes).toEqual({ ...phone.settings.eyes, skipped: 'part' })
  })

  it('has what was made universal meanwhile from its first launch on, and remembers what it had', () => {
    const { mac, phone } = pair()
    let all = set(mac, 'mac', { sound: false, eyes: { ...mac.settings.eyes, on: true }, hotkeys: { ...mac.settings.hotkeys, capture: 'Alt+M' } })
    for (const key of ['sound', 'hotkeys', 'eyes.on'] as const) all = turn(all, 'mac', key, 'universal')
    const old = before79(set(phone, 'pc', { hotkeys: { ...phone.settings.hotkeys, capture: 'Alt+J' } }), all)
    expect([old.settings.sound, old.settings.hotkeys.capture]).toEqual([true, 'Alt+J'])
    const pc = ownSettings(migrate(JSON.parse(JSON.stringify(old)))!, 'pc')
    expect([pc.settings.sound, pc.settings.hotkeys.capture, pc.settings.eyes.on]).toEqual([false, 'Alt+M', true])
    // Nothing of its own goes to the others, and changing one key there changes that key alone.
    expect(says(pc, 'pc')).toBe(says(migrate(JSON.parse(JSON.stringify(old)))!, 'pc'))
    // Turned to this device, each is as it was; the eye break, which it only ever had from the others, goes on as it is.
    const own = (['sound', 'hotkeys', 'eyes.on'] as const).reduce((s, key) => turn(s, 'pc', key, 'device'), pc)
    expect([own.settings.sound, own.settings.hotkeys.capture, own.settings.eyes.on]).toEqual([true, 'Alt+J', true])
    // A launch of one in step changes nothing at all.
    for (const [s, device] of [[pc, 'pc'], [all, 'mac'], [own, 'pc']] as const) expect(ownSettings(s, device)).toBe(s)
  })
})

describe('a desk goes by the timers of the device that runs it', () => {
  /** The phone keeps rests waiting and a focus of 15 minutes; the account has 25 and rests that start. */
  function phoneDesk() {
    const { mac, phone, report } = pair()
    let own = set(turn(phone, 'phone-1', 'autoStartRest', 'device'), 'phone-1', { autoStartRest: false })
    own = set(turn(own, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 15 })
    return { mac, own, started: act(own, 'phone-1', T0, { type: 'desk/select', entryId: report }), report }
  }

  it('whoever works out what it did: the server, a computer that takes it over, the phone itself', () => {
    const { mac, started, report } = phoneDesk()
    expect(started.desk.device?.own).toEqual({ focusMin: 15, autoStartRest: false })
    // As the server plays it, two hours on: one block, then a rest that waits.
    const played = run(doc(started), { type: 'desk/tick' }, T0 + 120 * MIN, 'phone-1')
    expect([played.desk.status, played.desk.block?.kind, played.segments.length]).toEqual(['ready', 'rest', 1])
    // The laptop holds it, and takes it over: the same, and from there on it goes by its own.
    const held = hear(mac, 'mac', started, T0 + MIN)
    const taken = act(held, 'mac', T0 + 120 * MIN, { type: 'desk/resume' })
    expect(taken.segments.filter((x) => x.kind === 'focus').map((x) => (x.end! - x.start) / MIN)).toEqual([15])
    expect(taken.desk.device).not.toHaveProperty('own')
    expect(timersOf(taken).focusMin).toBe(25)
    // On the phone, a desk of the laptop's goes by the account's, not by what the phone keeps.
    const there = hear(started, 'phone-1', act(taken, 'mac', T0 + 121 * MIN, { type: 'desk/select', entryId: report }), T0 + 122 * MIN)
    expect([there.settings.autoStartRest, timersOf(there).autoStartRest, timersOf(there).focusMin]).toEqual([false, true, 25])
  })

  it('an agent acting for the phone goes by what the phone keeps; a change of it there reaches the others with the desk', () => {
    const { mac, started } = phoneDesk()
    const asked = run(run(doc(started), { type: 'desk/claim', name: 'iPhone', asked: true }, T0 + 5 * MIN, 'phone-1'), { type: 'desk/pause' }, T0 + 5 * MIN, 'phone-1')
    expect(asked.desk.device).toMatchObject({ id: 'phone-1', asked: true, own: { focusMin: 15, autoStartRest: false } })
    // It changes the account's for every device: the phone's own stand, which its copy cannot see.
    expect(set(asked, 'phone-1', { focusMin: 40 }, T0 + 5 * MIN).desk.device?.own).toEqual({ focusMin: 15, autoStartRest: false })
    // Rests start by themselves on the phone after all: its desk says so, and only its desk.
    const changed = set(started, 'phone-1', { autoStartRest: true }, T0 + MIN)
    expect(changed.desk.device?.own).toEqual({ focusMin: 15, autoStartRest: true })
    expect(says(changed, 'phone-1')).not.toBe(says(started, 'phone-1'))
    // The laptop's own change of a setting it does not keep leaves the phone's desk alone.
    expect(set(hear(mac, 'mac', started), 'mac', { focusMin: 40 }).desk.device?.own).toEqual({ focusMin: 15, autoStartRest: false })
    const joined = turn(turn(started, 'phone-1', 'autoStartRest', 'universal'), 'phone-1', 'focusMin', 'universal')
    expect(joined.desk.device).not.toHaveProperty('own')
  })

  /** Begun at one device, carried on at another after a minute: the block on then, and `blocks` more of the other's own, a rest of five minutes before each. */
  function carried(from: number, to: number, begin: (s: MayorlyState) => Action, blocks = 3) {
    const { mac, phone } = pair()
    const rich = run({ ...mac, tokens: [{ id: 'c', at: T0 - 60 * MIN, amount: 50, reason: 'tomato' as const, sittingId: 'x' }] }, { type: 'leisure/add', title: 'Zelda' }, T0 - MIN, 'mac')
    const [there, here] = [
      set(turn(hear(phone, 'phone-1', rich), 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: from }),
      set(turn(rich, 'mac', 'focusMin', 'device'), 'mac', { focusMin: to }),
    ]
    const began = act(there, 'phone-1', T0, begin(there))
    const taken = act(hear(here, 'mac', began, T0 + MIN), 'mac', T0 + MIN, { type: 'desk/resume' })
    const end = T0 + (from + blocks * (5 + to)) * MIN + 1000
    return { there: began, mac: run(taken, { type: 'desk/tick' }, end, 'mac'), end }
  }

  it('a tomato is as long as the focus block it grew in, wherever the sitting began', () => {
    for (const [from, to] of [[25, 50], [50, 25], [10, 60]]) {
      const { mac, there, end } = carried(from, to, (s) => ({ type: 'desk/select', entryId: s.entries[0].id }))
      const lengths = (s: MayorlyState) => s.segments.filter((x) => x.kind === 'focus').map((x) => (x.end! - x.start) / MIN)
      expect([from, to, lengths(mac), entryTomatoes(mac, mac.entries[0].id, end)]).toEqual([from, to, [from, to, to, to], 4])
      expect(mac.sittings).toHaveLength(1)
      // One coin for each block, and the phone, which hears of it all at once, says the same.
      const cleared = act(mac, 'mac', end, { type: 'entry/complete', id: mac.entries[0].id })
      expect(cleared.tokens.filter((t) => t.reason === 'harvest').map((t) => [t.amount, t.tomatoes])).toEqual([[4, 4]])
      expect(entryTomatoes(hear(there, 'phone-1', mac, end), mac.entries[0].id, end)).toBe(4)
    }
  })

  it('and so is one on the couch, or of time on a ledger with nothing open', () => {
    for (const [from, to] of [[25, 50], [50, 25]]) {
      const couch = carried(from, to, (s) => ({ type: 'desk/deploy', mode: 'couch', leisureId: s.leisure[0].id }))
      expect([from, to, couch.mac.tokens.filter((t) => t.reason === 'leisure').length]).toEqual([from, to, 4])
      const free = carried(from, to, (s) => ({ type: 'desk/deploy', mode: 'pomodoro', ledgerId: s.ledgers.find((l) => !s.entries.some((e) => e.ledgerId === l.id))!.id }))
      expect([from, to, free.mac.tokens.filter((t) => t.reason === 'tomato' && t.id !== 'c').length]).toEqual([from, to, 4])
    }
  })

  it('Focus changed in the middle of a sitting counts from the next block on; what ran before keeps its count', () => {
    const { mac, report } = pair()
    const long = set(act(mac, 'mac', T0, { type: 'desk/select', entryId: report }), 'mac', { focusMin: 50 }, T0 + 10 * MIN)
    const at = (min: number) => entryTomatoes(run(long, { type: 'desk/tick' }, T0 + min * MIN, 'mac'), report, T0 + min * MIN)
    // 25 minutes, a rest of five, then a block of 50.
    expect([25, 30, 55, 80].map(at)).toEqual([1, 1, 1.5, 2])
    // And back again, with that block on the desk: it is still one tomato, the next ones are shorter.
    const short = set(run(long, { type: 'desk/tick' }, T0 + 31 * MIN, 'mac'), 'mac', { focusMin: 25 }, T0 + 31 * MIN)
    const later = run(short, { type: 'desk/tick' }, T0 + 110 * MIN, 'mac')
    expect(entryTomatoes(later, report, T0 + 110 * MIN)).toBe(3)
    expect(later.segments.filter((x) => x.kind === 'focus').map((x) => x.tomatoMs)).toEqual([undefined, 50 * MIN, undefined])
  })

  it('a block picked again after a rest, or a blitz going on to the next task, has the length of where it goes on', () => {
    const { mac, phone, report } = pair()
    const long = set(turn(mac, 'mac', 'focusMin', 'device'), 'mac', { focusMin: 50 })
    const rest = run(act(phone, 'phone-1', T0, { type: 'desk/select', entryId: report }), { type: 'desk/tick' }, T0 + 26 * MIN, 'phone-1')
    const back = run(act(hear(long, 'mac', rest, T0 + 26 * MIN), 'mac', T0 + 26 * MIN, { type: 'desk/skipRest' }), { type: 'desk/tick' }, T0 + 77 * MIN, 'mac')
    expect(entryTomatoes(back, report, T0 + 77 * MIN)).toBe(2)
    // A computer that times a blitz is up as long as it tells of each tomato of the block that is on, not of the one the sitting began with.
    const blitz = act(run(phone, { type: 'entry/capture', text: 'legal: Letter' }, T0 - MIN, 'phone-1'), 'phone-1', T0, { type: 'desk/deploy', mode: 'blitz' })
    const next = act(hear(long, 'mac', blitz, T0 + MIN), 'mac', T0 + MIN, { type: 'entry/complete', id: blitz.desk.block!.entryId! })
    const told = doc(run(next, { type: 'desk/tick' }, T0 + 51 * MIN, 'mac'))
    expect([next.desk.block!.tomatoMs, told.entries.find((e) => e.id === next.desk.block!.entryId)!.tomatoes]).toEqual([50 * MIN, 1])
    expect(leftAt(told, T0 + 90 * MIN, null)).toBeNull()
    // Gone three minutes on with the phone's blitz, that computer is not believed to have done one of its own long tomatoes of it.
    expect((leftAt(doc(act(hear(long, 'mac', blitz, T0 + MIN), 'mac', T0 + MIN, { type: 'entry/capture', text: 'Milk' })), T0 + 40 * MIN, null)! - T0) / MIN).toBe(1)
    // A blitz times each task by itself, so one picked in the middle of it starts afresh too.
    const letter = blitz.entries.find((e) => e.title === 'Letter')!.id
    const picked = act(hear(long, 'mac', blitz, T0 + MIN), 'mac', T0 + MIN, { type: 'desk/select', entryId: letter === blitz.desk.block!.entryId ? report : letter })
    expect([picked.desk.bankMs, picked.desk.block!.tomatoMs]).toEqual([0, 50 * MIN])
  })

  it('two copies that replayed one block under two lengths agree on one of them', () => {
    const { mac, report } = pair()
    const ran = (tomatoMs?: number): MayorlyState => ({
      ...mac,
      sittings: [{ id: 'sat', startedAt: T0, endedAt: T0 + 50 * MIN, tomatoMs: 25 * MIN, focusMs: 50 * MIN, tomatoes: 0, ledgerTomatoes: {}, tokens: 0 }],
      segments: [{ id: 'run', sittingId: 'sat', kind: 'focus', ledgerId: null, entryId: report, ...(tomatoMs ? { tomatoMs } : {}), start: T0, end: T0 + 50 * MIN }],
    })
    const count = (s: MayorlyState) => entryTomatoes(s, report, T0 + 60 * MIN)
    const [one, other] = [ran(), ran(50 * MIN)]
    expect([count(one), count(other)]).toEqual([2, 1])
    expect(count(meetIn(one, 'mac', other, null))).toBe(count(meetIn(other, 'phone-1', one, null)))
  })

  it('and a blitz left running by a computer that is gone ends by its own tomato', () => {
    const { mac } = pair()
    const own = set(turn(mac, 'mac', 'focusMin', 'device'), 'mac', { focusMin: 60 })
    const left = act(own, 'mac', T0, { type: 'desk/deploy', mode: 'blitz', supersetId: null, ledgerId: null, entryId: null })
    const asked = run(doc(left), { type: 'desk/claim', name: 'Mac', asked: true }, T0, 'mac')
    expect(Math.round((leftAt(asked, T0 + 10 * 60 * MIN, null)! - T0) / MIN)).toBe(60)
  })
})

describe('what a save and a document may say of it', () => {
  it('junk is left out, and what a device keeps is never another\'s', () => {
    const { mac, phone } = pair()
    const own = set(turn(phone, 'phone-1', 'focusMin', 'device'), 'phone-1', { focusMin: 50 })
    const saved = migrate(JSON.parse(JSON.stringify(own)))!
    expect([saved.settings.focusMin, scopeOf(saved, 'focusMin'), doc(saved).settings.focusMin]).toEqual([50, 'device', 25])
    for (const here of ['x', [], { kept: 'focusMin' }, null]) expect(migrate({ ...own, here } as unknown)).not.toHaveProperty('here.kept')
    const odd = migrate({ ...own, here: { kept: ['focusMin', 'nothing'], account: { focusMin: 25, nothing: 1 }, own: 3 }, common: 'all' } as unknown)!
    expect([odd.here, odd.common]).toEqual([{ kept: ['focusMin'], account: { focusMin: 25 }, own: {} }, undefined])
    // Sent along by mistake, or in a save somebody imports: what it kept is not this device's, nor the account's.
    for (const type of ['sync/replace', 'sync/merge'] as const) {
      const heard = run(mac, { type, state: JSON.parse(JSON.stringify(own)), syncedAt: T0, base: null } as Action, T0, 'mac')
      expect([heard.here, heard.settings.focusMin]).toEqual([undefined, 25])
      const back = run(own, { type, state: JSON.parse(JSON.stringify(own)), syncedAt: T0, base: null } as Action, T0, 'phone-1')
      expect([back.settings.focusMin, doc(back).settings.focusMin]).toEqual([50, 25])
    }
  })

  it('a value put away long ago is read as any other: out of range, it is brought back in', () => {
    const { phone } = pair()
    const own = { ...phone, here: { kept: [], account: {}, own: { focusMin: 9999 } } } as MayorlyState
    expect(turn(own, 'phone-1', 'focusMin', 'device').settings.focusMin).toBe(180)
  })

  it('the settings nobody can turn round stay as they are', () => {
    const { phone } = pair()
    for (const key of ['calendar', 'marketHidden', 'hudSide', 'gaming', 'here'] as unknown as ScopedKey[]) expect(turn(phone, 'phone-1', key, 'device').here).toBeUndefined()
    // Every one that can has a value to turn.
    for (const key of Object.keys(SCOPES) as ScopedKey[]) expect([key, settingOf(phone.settings, key) !== undefined]).toEqual([key, true])
  })
})

describe('a change that is only this device\'s does not take the desk', () => {
  it('what it keeps, and the turning round itself; not a setting for all', () => {
    const { phone } = pair()
    const own = turn(phone, 'phone-1', 'autoStartRest', 'device')
    const update = (patch: Extract<Action, { type: 'settings/update' }>['patch']): Action => ({ type: 'settings/update', patch })
    const { sound, autoSwitch, clerk } = phone.settings
    expect([
      isDeviceOnly({ type: 'settings/scope', key: 'sound', scope: 'universal' }, phone),
      isDeviceOnly(update({ autoStartRest: false }), own), isDeviceOnly(update({ autoStartRest: false }), phone),
      isDeviceOnly(update({ sound: !sound }), phone), isDeviceOnly(update({ sound: !sound }), turn(phone, 'phone-1', 'sound', 'universal')),
      // Of a group, by what changes in it.
      isDeviceOnly(update({ autoSwitch: { ...autoSwitch, aiPrompt: !autoSwitch.aiPrompt } }), turn(phone, 'phone-1', 'autoSwitch.streamAd', 'universal')),
      isDeviceOnly(update({ clerk: { ...clerk, createLedgers: !clerk.createLedgers } }), turn(phone, 'phone-1', 'clerk.createLedgers', 'device')),
      isDeviceOnly(update({ clerk: { ...clerk, consolidate: !clerk.consolidate } }), turn(phone, 'phone-1', 'clerk.createLedgers', 'device')),
      isDeviceOnly(update({ hudSide: 'left' }), phone), isDeviceOnly(update({ marketHidden: ['x'] }), phone),
    ]).toEqual([true, true, false, true, false, true, true, false, true, false])
  })
})

describe('a change meant for one device alone', () => {
  const kept = (s: MayorlyState) => s.here?.kept ?? []

  it('goes back on the others when it is kept here right after: the switch first, then the word', () => {
    const { mac, phone } = pair()
    const on = page('phone-1')
    let mine = on(phone, { type: 'settings/update', patch: { autoStartRest: false } })
    // The Mac may have heard of it in between.
    const heard = hear(mac, 'mac', mine)
    expect(heard.settings.autoStartRest).toBe(false)
    mine = on(mine, { type: 'settings/scope', key: 'autoStartRest', scope: 'device' }, T0 + 20_000)
    expect([mine.settings.autoStartRest, scopeOf(mine, 'autoStartRest'), doc(mine).settings.autoStartRest]).toEqual([false, 'device', true])
    for (const s of [hear(mac, 'mac', mine), hear(heard, 'mac', mine), meetIn(run(heard, { type: 'entry/capture', text: 'Milk' }, T0, 'mac'), 'mac', mine, heard)]) expect(s.settings.autoStartRest).toBe(true)
  })

  it('a stepper tapped five times is one change; a minute later is still it, ten are not', () => {
    const { phone } = pair()
    const tapped = (gap: number) => {
      const on = page('phone-1')
      let s = phone
      for (let i = 1; i <= 5; i++) s = on(s, { type: 'settings/update', patch: { focusMin: 25 + i } }, T0 + i * 1000)
      return doc(on(s, { type: 'settings/scope', key: 'focusMin', scope: 'device' }, T0 + 5000 + gap)).settings.focusMin
    }
    expect([tapped(MIN), tapped(LATELY_MS + 1)]).toEqual([25, 30])
  })

  it('also when the click comes before the change has come back to the page', () => {
    const { phone } = pair()
    const meant = lately()
    const put = meant(phone, { type: 'settings/update', patch: { focusMin: 50 } }, T0)
    const own = meant(phone, { type: 'settings/scope', key: 'focusMin', scope: 'device' }, T0 + 5)
    const s = run(run(phone, put, T0, 'phone-1'), own, T0 + 6, 'phone-1')
    expect([s.settings.focusMin, doc(s).settings.focusMin]).toEqual([50, 25])
  })

  it('not what another device has chosen since', () => {
    const { mac, phone } = pair()
    const on = page('phone-1')
    let mine = on(phone, { type: 'settings/update', patch: { focusMin: 50 } })
    mine = hear(mine, 'phone-1', set(hear(mac, 'mac', mine), 'mac', { focusMin: 40 }))
    mine = on(mine, { type: 'settings/scope', key: 'focusMin', scope: 'device' }, T0 + 30_000)
    expect(doc(mine).settings.focusMin).toBe(40)
  })

  it('and one made universal only to see what that does leaves every device as it was, whatever each had', () => {
    const { mac, phone } = pair()
    const pc = set(hear(mac, 'pc', mac), 'pc', { hotkeys: { ...mac.settings.hotkeys, deck: 'Control+Alt+D' }, sound: false })
    for (const [key, has] of [['hotkeys', pc.settings.hotkeys], ['sound', false]] as const) {
      const on = page('mac')
      const tried = on(mac, { type: 'settings/scope', key, scope: 'universal' })
      const took = hear(pc, 'pc', tried)
      expect(settingOf(took.settings, key)).toEqual(settingOf(mac.settings, key))
      const back = on(tried, { type: 'settings/scope', key, scope: 'device' }, T0 + 4000)
      expect([scopeOf(back, key), kept(back), doc(back).common]).toEqual(['device', [], undefined])
      expect(settingOf(back.settings, key)).toEqual(settingOf(mac.settings, key))
      // The PC hears of both, of the second only, or has something of its own to say meanwhile.
      const busy = run(took, { type: 'entry/capture', text: 'Milk' }, T0, 'pc')
      for (const s of [hear(took, 'pc', back), hear(pc, 'pc', back), meetIn(busy, 'pc', back, took)]) {
        expect([scopeOf(s, key), settingOf(s.settings, key), s.common, s.here]).toEqual(['device', has, undefined, undefined])
      }
      // And the Mac meets a PC that had not heard of the second yet.
      const met = meetIn(back, 'mac', busy, tried)
      expect([scopeOf(met, key), 'common' in doc(met)]).toEqual(['device', false])
    }
    // Changed in between, it stays changed here and nowhere else.
    const on = page('phone-1')
    let mine = on(phone, { type: 'settings/scope', key: 'sound', scope: 'universal' })
    mine = on(mine, { type: 'settings/update', patch: { sound: !phone.settings.sound } }, T0 + 1000)
    mine = on(mine, { type: 'settings/scope', key: 'sound', scope: 'device' }, T0 + 2000)
    expect([mine.settings.sound, doc(mine).common]).toEqual([!phone.settings.sound, undefined])
  })

  it('one that was universal long since goes back to what the others had', () => {
    const { mac, phone } = pair()
    const all = turn(mac, 'mac', 'eyes.on', 'universal')
    const on = page('phone-1')
    let mine = hear(phone, 'phone-1', all)
    mine = on(mine, { type: 'settings/update', patch: { eyes: { ...mine.settings.eyes, on: true } } })
    expect(doc(mine).common).toEqual({ 'eyes.on': true })
    mine = on(mine, { type: 'settings/scope', key: 'eyes.on', scope: 'device' }, T0 + 9000)
    expect([mine.settings.eyes.on, doc(mine).common, scopeOf(mine, 'eyes.on')]).toEqual([true, { 'eyes.on': false }, 'device'])
    // Its own, so a launch keeps it.
    expect(ownSettings(mine, 'phone-1').settings.eyes.on).toBe(true)
  })

  it('keeps no wake phrase that nobody could say to it: every command would be shut out', () => {
    const { mac } = pair()
    const after = (phrase: string) => set(mac, 'mac', { voice: { ...DEFAULT_SETTINGS.voice, phrase } }).settings.voice.phrase
    for (const phrase of ['Hey tomato', 'Café, listen!', "Let's go", 'hey tomato 🍅', 'R2']) expect(after(phrase), phrase).toBe(phrase)
    for (const phrase of ['你好番茄', 'hey 番茄', '🍅', '!!!', 'привет', '   ']) expect(after(phrase), phrase).toBe('')
  })

  it('keeps what a shortcut does when it is pressed by hand only where that was turned off', () => {
    const { mac } = pair()
    const t = { id: 'a', words: 'ask AI', does: 'type' as const, keys: 'Alt+Space', enter: true }
    const after = (cursor: unknown) => set(mac, 'mac', { voice: { ...DEFAULT_SETTINGS.voice, triggers: [{ ...t, cursor } as typeof t] } }).settings.voice.triggers
    expect([after(false), after(undefined), after(true)]).toEqual([[{ ...t, cursor: false }], [t], [t]])
  })

  it('listens on no computer where nobody turned it on: an app from before voice took it from another by sync', () => {
    const { mac } = pair()
    const voice = { ...DEFAULT_SETTINGS.voice, on: true, speak: true, mic: 'Blue Yeti' }
    const there = set(mac, 'mac', { voice })
    expect(there.settings.setOn).toMatchObject({ voice: 'mac' })
    expect(ownSettings(there, 'mac').settings.voice).toEqual(voice)
    expect(ownSettings(there, 'pc').settings.voice).toEqual(DEFAULT_SETTINGS.voice)
    // One that knows it never takes it at all, and nobody can make a microphone everyone's.
    expect(hear(pair().phone, 'phone-1', there).settings.voice.on).toBe(false)
    expect('voice' in SCOPES).toBe(false)
  })
})
