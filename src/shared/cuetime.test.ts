import { describe, expect, it } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '../core/index'
import { cueStep, cueTime, cueTimeSaid, type CueWatch } from './cuetime'

describe('a time in a switch rule', () => {
  it.each([
    ['stuck 20 minutes: read the hint', { after: 20 }], ['after 20 min, stand up', { after: 20 }], ['20 minutes: ask somebody', { after: 20 }],
    ['read the hint after 20 minutes', { after: 20 }], ['after an hour: back to work', { after: 60 }], ['after 1.5 hours: stop', { after: 90 }],
    ['after half an hour then walk', { after: 30 }], ['stuck for twenty minutes: read the hint', { after: 20 }], ['after 1h 30m: dinner', { after: 90 }],
    ['after two and a half hours: stop', { after: 150 }], ['more than 2 hours on it: ship what is there', { after: 120 }], ['every 45 minutes: drink something', { after: 45, every: true }],
    ['after 1 hour and 15 minutes: stop', { after: 75 }], ['a 30-minute look: then decide', { after: 30 }],
    ['at 3pm: call the bank', { at: 900 }], ['at 15:30: school', { at: 930 }], ['9:45 pm: bed', { at: 1305 }], ['when it is noon: lunch', { at: 720 }], ['call the bank at 3 pm', { at: 900 }],
    ['卡了20分钟：看提示', { after: 20 }], ['半小时后：休息', { after: 30 }], ['每45分钟：喝水', { after: 45, every: true }],
  ])('%s', (text, t) => expect(cueTime(text)).toEqual(t))
  it.each(['rookie dies in game', 'tired: walk 5 minutes', 'walk for 5 minutes', 'less than 10 minutes left: stop', '5 minutes before the call: wrap up', 'level 20: ask Pat', 'at 3 deaths: stop', 'chapter 12:30 is dull', 'the boss dies', 'done with part 2: 20 minutes of rest', '', 'the last 20 minutes: slow down'])('%s names none', (text) => expect(cueTime(text)).toBeNull())
  it('is said beside the rule', () => {
    expect([{ after: 20 }, { after: 90 }, { after: 60, every: true as const }, { at: 900 }].map(cueTimeSaid)).toEqual(['said after 20 minutes on it', 'said after 1 hour and 30 minutes on it', 'said every 1 hour on it', 'said at 3:00 PM'])
  })
})

describe('its moment', () => {
  const T0 = Date.UTC(2026, 11, 28, 19, 0)
  const MIN = 60_000
  function world() {
    let n = 0
    let s: MayorlyState = emptyState()
    let w: CueWatch | null = null
    let now = T0
    const said: [number, string][] = []
    const run = (a: Action) => { s = reduce(s, a, { now, newId: () => `i${++n}`, random: () => 0.5, device: 'mac' }).state }
    run({ type: 'settings/update', patch: { calendar: { ...s.settings.calendar, tz: 'America/New_York' }, focusMin: 25, restMin: 5, autoStartRests: true, autoStartFocus: true } as never })
    return {
      run, said, id: (t: string) => s.entries.find((e) => e.title === t)!.id,
      /** The clock goes on, looked at every five seconds. */
      go: (min: number) => { for (let i = 0; i < min * 12; i++) { now += 5000; run({ type: 'desk/tick' }); const r = cueStep(w, s, now); w = r.watch; for (const x of r.says) said.push([Math.round((now - T0) / MIN), x]) } },
      sleep: (min: number) => { now += min * MIN }, forget: () => { w = null }, cues: (id: string, ...list: string[]) => list.forEach((text) => run({ type: 'entry/cue-add', id, text })),
    }
  }
  it('comes once, by the time on it in this sitting, whatever stood between', () => {
    const w = world()
    w.run({ type: 'entry/add', title: 'one', ledgerId: null, estimateMin: null })
    w.run({ type: 'entry/add', title: 'two', ledgerId: null, estimateMin: null })
    w.cues(w.id('one'), 'stuck 10 minutes: read the hint', 'the kettle whistles')
    w.run({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.id('one') } as Action)
    w.go(6)
    w.run({ type: 'desk/select', entryId: w.id('two') } as Action)
    w.go(3)
    w.run({ type: 'desk/select', entryId: w.id('one') } as Action)
    w.go(12)
    expect(w.said).toEqual([[13, 'stuck 10 minutes: read the hint']])
  })
  it('comes again where it says every, not in a rest, and not again after a relaunch', () => {
    const w = world()
    w.run({ type: 'entry/add', title: 'one', ledgerId: null, estimateMin: null })
    w.cues(w.id('one'), 'every 10 minutes: drink', 'after 5 minutes: look up')
    w.run({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.id('one') } as Action)
    w.go(24)
    w.forget()
    w.go(12)
    expect(w.said.map(([at, x]) => [at, x.split(':')[1].trim()])).toEqual([[5, 'look up'], [10, 'drink'], [20, 'drink'], [35, 'drink']])
  })
  it('comes at its time of day, only while the task is on and never late', () => {
    const w = world()
    w.run({ type: 'entry/add', title: 'one', ledgerId: null, estimateMin: null })
    w.cues(w.id('one'), 'at 2:10pm: call the bank', 'at 2:40 pm: leave')
    w.go(1)
    w.run({ type: 'desk/deploy', mode: 'pomodoro', entryId: w.id('one') } as Action)
    w.go(15)
    w.sleep(30)
    w.go(3)
    expect(w.said).toEqual([[10, 'at 2:10pm: call the bank']])
  })
})
