import { describe, expect, it } from 'vitest'
import './frozen.setup'
import {
  BIRTHDAYS_CAP, BIRTHDAYS_KEEP_MS, BIRTHDAYS_RESTAMP_MS, birthdayCount, birthdayIndex, birthdaysOn, cleanBirthdays, cleanBooks, isDeviceOnly,
  mergeStates, migrate, reduce, sampleState, syncContent, type Action, type Birthday, type MayorlyState,
} from './index'

const DAY = 86_400_000
const T0 = new Date('2026-12-19T12:00:00Z').getTime()

/** One device's copy of the account: its own clock and id, as main or the phone runs it. */
function device(id: string, state: MayorlyState = sampleState(T0, () => `${id}-0`)) {
  let n = 0
  let now = T0
  const d = {
    state,
    get now() { return now },
    wait(ms: number) { now += ms },
    do(action: Action) {
      d.state = reduce(d.state, action, { now, newId: () => `${id}-${++n}`, random: () => 0.5, device: id }).state
      return d.state
    },
  }
  return d
}

const ann: Birthday = { name: 'Ann Lee', month: 3, day: 14 }
const bo: Birthday = { name: 'Bo Chen', month: 2, day: 29 }
const lunar: Birthday = { name: '外婆', dates: ['2026-09-25', '2027-09-15', '2028-10-03'] }

describe('a list of birthdays as it is kept', () => {
  it('keeps names on one line, real days only, each birthday once, in order', () => {
    expect(cleanBirthdays([
      { name: '  Zed   Ray ', month: 1, day: 31 },
      { name: 'Ann Lee', month: 3, day: 14 },
      { name: 'Ann Lee', month: 3, day: 14 },
      { name: 'Bo Chen', month: 2, day: 29 },
      { name: 'No Such Day', month: 2, day: 30 },
      { name: 'Month 13', month: 13, day: 1 },
      { name: '', month: 1, day: 1 },
      { name: 'Half', month: 1.5, day: 1 },
      { name: 'Lunar', dates: ['2027-09-15', 'not a day', '2026-02-30', '2026-09-25', '2026-09-25'] },
      { name: 'Nothing' },
      null,
      'Ann',
    ])).toEqual([
      { name: 'Ann Lee', month: 3, day: 14 },
      { name: 'Bo Chen', month: 2, day: 29 },
      { name: 'Lunar', dates: ['2026-09-25', '2027-09-15'] },
      { name: 'Zed Ray', month: 1, day: 31 },
    ])
    expect(cleanBirthdays('nope')).toEqual([])
    // Never the year, whatever a reader sends.
    expect(cleanBirthdays([{ name: 'Ann', month: 3, day: 14, year: 1990 }])).toEqual([{ name: 'Ann', month: 3, day: 14 }])
  })
  it('cuts by whole characters, so the server can always keep the document', () => {
    // 79 letters and an emoji fit; one letter more and the emoji goes whole, never half of it.
    const fits = `${'a'.repeat(79)}🏀`
    expect(cleanBirthdays([{ name: fits, month: 1, day: 1 }])[0].name).toBe(fits)
    expect(cleanBirthdays([{ name: `${'a'.repeat(80)}🏀`, month: 1, day: 1 }])[0].name).toBe('a'.repeat(80))
    // Half an emoji from anywhere is dropped: JSON keeps it, the server's database refuses it.
    expect(cleanBirthdays([{ name: 'Ann \ud83c Lee\udfc0', month: 1, day: 1 }])[0].name).toBe('Ann Lee')
    expect(JSON.stringify(cleanBirthdays([{ name: `${'b'.repeat(80)}🏀🏀`, month: 2, day: 2 }]))).not.toMatch(/\\ud8/)
    expect(cleanBooks({ mac: { at: 1, from: `${'M'.repeat(59)}💻💻`, people: [] } }).mac.from).toBe(`${'M'.repeat(59)}💻`)
  })
  it('cuts long names and long lists', () => {
    expect(cleanBirthdays([{ name: 'x'.repeat(200), month: 1, day: 1 }])[0].name).toHaveLength(80)
    const many = Array.from({ length: BIRTHDAYS_CAP + 50 }, (_, i) => ({ name: `P${String(i).padStart(5, '0')}`, month: 1, day: 1 }))
    expect(cleanBirthdays(many)).toHaveLength(BIRTHDAYS_CAP)
  })
  it('reads the same list the same way whatever order it came in', () => {
    expect(cleanBirthdays([bo, lunar, ann])).toEqual(cleanBirthdays([ann, bo, lunar]))
    expect(cleanBirthdays(cleanBirthdays([bo, lunar, ann]))).toEqual(cleanBirthdays([ann, bo, lunar]))
  })
})

describe('a device reading its Contacts', () => {
  it("keeps the list under the device's own id, with its name", () => {
    const mac = device('mac')
    mac.do({ type: 'birthdays/read', people: [bo, ann], from: 'MacBook' })
    expect(mac.state.birthdays).toEqual({ mac: { at: T0, from: 'MacBook', people: [ann, bo] } })
  })
  it('writes nothing when the list is the same, so reading again never wakes the other devices', () => {
    const mac = device('mac')
    mac.do({ type: 'birthdays/read', people: [ann], from: 'MacBook' })
    const before = mac.state
    const hash = syncContent(before, 'mac')
    mac.wait(6 * 60 * 60 * 1000)
    expect(mac.do({ type: 'birthdays/read', people: [ann], from: 'MacBook' })).toBe(before)
    expect(syncContent(mac.state, 'mac')).toBe(hash)
    // A week on, the same list is stamped again, so lists from devices still reading never age out.
    mac.wait(BIRTHDAYS_RESTAMP_MS)
    expect(mac.do({ type: 'birthdays/read', people: [ann], from: 'MacBook' })).not.toBe(before)
    expect(mac.state.birthdays.mac.at).toBe(mac.now)
  })
  it('replaces the list when a contact changes, and takes it back out with an empty one', () => {
    const mac = device('mac')
    mac.do({ type: 'birthdays/read', people: [ann, bo] })
    mac.wait(1000)
    mac.do({ type: 'birthdays/read', people: [ann] })
    expect(mac.state.birthdays.mac.people).toEqual([ann])
    mac.wait(1000)
    mac.do({ type: 'birthdays/read', people: [] })
    expect(mac.state.birthdays.mac).toEqual({ at: T0 + 2000, people: [] })
  })
  it('makes no list on a device that never read one (Windows, Contacts refused from the start)', () => {
    const pc = device('pc')
    const before = pc.state
    expect(pc.do({ type: 'birthdays/read', people: [] })).toBe(before)
    expect(pc.state.birthdays).toEqual({})
  })
  it('never takes the desk or plans anything: it is the app reading, not a person', () => {
    const mac = device('mac')
    const desk = mac.state.desk
    const calendar = mac.state.calendar
    mac.do({ type: 'birthdays/read', people: [ann] })
    expect(mac.state.desk).toBe(desk)
    expect(mac.state.calendar).toBe(calendar)
  })
})

describe('birthdays across devices', () => {
  it('keeps both devices\' lists through a merge, either way round', () => {
    const mac = device('mac')
    const phone = device('phone', structuredClone(mac.state))
    mac.do({ type: 'birthdays/read', people: [ann], from: 'MacBook' })
    phone.wait(5000)
    phone.do({ type: 'birthdays/read', people: [bo], from: 'iPhone' })
    const a = mergeStates(mac.state, phone.state, null, 'mac').birthdays
    const b = mergeStates(phone.state, mac.state, null, 'phone').birthdays
    expect(a).toEqual(b)
    expect(Object.keys(a).sort()).toEqual(['mac', 'phone'])
  })
  it("lets a device's later reading win, so a list taken back out stays out", () => {
    const mac = device('mac')
    mac.do({ type: 'birthdays/read', people: [ann, bo] })
    const stale = structuredClone(mac.state)
    mac.wait(1000)
    mac.do({ type: 'birthdays/read', people: [] })
    expect(mergeStates(mac.state, stale, null, 'mac').birthdays.mac.people).toEqual([])
    expect(mergeStates(stale, mac.state, null, 'mac').birthdays.mac.people).toEqual([])
    // Through the reducer's own sync, as another device would take it.
    const pc = device('pc', stale)
    pc.do({ type: 'sync/merge', state: structuredClone(mac.state), syncedAt: null })
    expect(pc.state.birthdays.mac.people).toEqual([])
  })
  it('empties a list from a device that stopped reading long ago (a phone replaced), in every copy', () => {
    const old = device('old-phone')
    old.do({ type: 'birthdays/read', people: [ann], from: 'iPhone' })
    const pc = device('pc', structuredClone(old.state))
    const phone = device('phone', structuredClone(old.state))
    phone.wait(30 * DAY)
    phone.do({ type: 'birthdays/read', people: [bo], from: 'iPhone' })
    // A month on, the old list still stands.
    expect(phone.state.birthdays['old-phone'].people).toEqual([ann])
    phone.wait(BIRTHDAYS_KEEP_MS)
    phone.do({ type: 'birthdays/read', people: [bo], from: 'iPhone' })
    expect(phone.state.birthdays['old-phone']).toEqual({ at: old.state.birthdays['old-phone'].at + 1, people: [] })
    expect(phone.state.birthdays.phone.people).toEqual([bo])
    // A copy that still has the old list (a PC, which reads nothing) takes the emptying, either way round.
    for (const merged of [mergeStates(pc.state, phone.state, null, 'pc'), mergeStates(phone.state, pc.state, null, 'phone')]) {
      expect(merged.birthdays['old-phone'].people).toEqual([])
      expect(birthdayIndex(merged.birthdays).yearly.has('03-14')).toBe(false)
    }
    // The old phone, back after all, puts its own list back.
    old.state = mergeStates(old.state, phone.state, null, 'old-phone')
    old.wait(100 * DAY)
    old.do({ type: 'birthdays/read', people: [ann], from: 'iPhone' })
    expect(mergeStates(phone.state, old.state, null, 'phone').birthdays['old-phone'].people).toEqual([ann])
  })
  it('empties an old list whenever a device reads, its own list the same or turned off', () => {
    const old = device('old-phone')
    old.do({ type: 'birthdays/read', people: [ann] })
    const mac = device('mac', structuredClone(old.state))
    mac.wait(BIRTHDAYS_KEEP_MS + DAY)
    // This Mac has the setting off and never read: its empty reading still lets the old list go.
    mac.do({ type: 'birthdays/read', people: [] })
    expect(mac.state.birthdays['old-phone'].people).toEqual([])
    expect(mac.state.birthdays.mac).toBeUndefined()
    const before = mac.state
    expect(mac.do({ type: 'birthdays/read', people: [] })).toBe(before)
  })
  it('lets no device with its clock far ahead make the other lists look old', () => {
    const mac = device('mac')
    mac.do({ type: 'birthdays/read', people: [ann], from: 'MacBook' })
    // The phone's date is set three months ahead.
    const phone = device('phone', structuredClone(mac.state))
    phone.wait(90 * DAY)
    phone.do({ type: 'birthdays/read', people: [lunar], from: 'iPhone' })
    mac.state = mergeStates(mac.state, phone.state, null, 'mac')
    mac.wait(1000)
    mac.do({ type: 'birthdays/read', people: [ann, bo], from: 'MacBook' })
    expect(Object.keys(mac.state.birthdays).sort()).toEqual(['mac', 'phone'])
    expect(mac.state.birthdays.phone.people).toEqual([lunar])
    expect(mac.state.birthdays.mac.people).toEqual([ann, bo])
    // Nothing a load or a merge does drops a list either.
    expect(migrate(structuredClone(mac.state))!.birthdays).toEqual(mac.state.birthdays)
    expect(mergeStates(phone.state, mac.state, null, 'phone').birthdays.mac.people).toEqual([ann, bo])
  })
  it('writes nothing for the same list when the clock went back behind its stamp', () => {
    const mac = device('mac')
    mac.wait(10 * DAY)
    mac.do({ type: 'birthdays/read', people: [ann] })
    const before = mac.state
    mac.wait(-10 * DAY)
    for (let i = 0; i < 5; i++) {
      mac.wait(6 * 60 * 60 * 1000)
      expect(mac.do({ type: 'birthdays/read', people: [ann] })).toBe(before)
    }
    // A changed list still writes, stamped after the last, so it wins every merge.
    mac.do({ type: 'birthdays/read', people: [ann, bo] })
    expect(mac.state.birthdays.mac.at).toBe(before.birthdays.mac.at + 1)
  })
  it("keeps this computer's own switch through another's copy", () => {
    const mac = device('mac')
    expect(mac.state.settings.birthdays).toBe(true)
    expect(isDeviceOnly({ type: 'settings/update', patch: { birthdays: false } }, mac.state)).toBe(true)
    mac.do({ type: 'settings/update', patch: { birthdays: false } })
    const theirs = structuredClone(mac.state)
    theirs.settings.birthdays = true
    mac.do({ type: 'sync/merge', state: theirs, syncedAt: null })
    expect(mac.state.settings.birthdays).toBe(false)
    mac.do({ type: 'sync/replace', state: theirs })
    expect(mac.state.settings.birthdays).toBe(false)
  })
})

describe('an old document', () => {
  it('loads with no birthdays and the switch on', () => {
    const raw = structuredClone(sampleState(T0, () => 'x')) as Partial<MayorlyState>
    delete raw.birthdays
    delete (raw.settings as Partial<MayorlyState['settings']>).birthdays
    const s = migrate(raw)!
    expect(s.birthdays).toEqual({})
    expect(s.settings.birthdays).toBe(true)
  })
  it('cleans what anyone may have written', () => {
    expect(cleanBooks({ mac: { at: T0, people: [{ name: ' Ann ', month: 3, day: 14 }, { name: 'X', month: 2, day: 31 }], from: 7 }, bad: { people: [] }, '': { at: T0, people: [] } })).toEqual({ mac: { at: T0, people: [{ name: 'Ann', month: 3, day: 14 }] } })
    expect(cleanBooks([1, 2])).toEqual({})
    expect(cleanBooks(null)).toEqual({})
  })
})

describe('the calendar\'s birthdays', () => {
  const books = {
    mac: { at: T0, from: 'MacBook', people: [ann, bo, lunar] },
    phone: { at: T0 + 1000, from: 'iPhone', people: [{ name: 'ann lee', month: 3, day: 14 }, { name: 'Clé Moss', month: 3, day: 14 }] },
  }
  const ix = birthdayIndex(books)
  it('shows each person once on their day every year, the newest spelling of their name', () => {
    expect(birthdaysOn(ix, 2027, 3, 14)).toEqual(['ann lee', 'Clé Moss'])
    expect(birthdaysOn(ix, 2031, 3, 14)).toEqual(['ann lee', 'Clé Moss'])
    expect(birthdaysOn(ix, 2027, 3, 15)).toEqual([])
  })
  it('shows 29 February on the 28th in a common year', () => {
    expect(birthdaysOn(ix, 2027, 2, 28)).toEqual(['Bo Chen'])
    expect(birthdaysOn(ix, 2027, 3, 1)).toEqual([])
    expect(birthdaysOn(ix, 2028, 2, 28)).toEqual([])
    expect(birthdaysOn(ix, 2028, 2, 29)).toEqual(['Bo Chen'])
  })
  it('shows a lunar birthday on the days its device worked out', () => {
    expect(birthdaysOn(ix, 2026, 9, 25)).toEqual(['外婆'])
    expect(birthdaysOn(ix, 2027, 9, 15)).toEqual(['外婆'])
    expect(birthdaysOn(ix, 2027, 9, 25)).toEqual([])
  })
  it('counts each person once, and says which devices they came from', () => {
    expect(birthdayCount(books)).toEqual({
      people: 4,
      from: [{ device: 'phone', from: 'iPhone', people: 2, at: T0 + 1000 }, { device: 'mac', from: 'MacBook', people: 3, at: T0 }],
    })
    expect(birthdayCount(undefined)).toEqual({ people: 0, from: [] })
  })
  it('counts a lunar birthday once whatever years each device worked out, and a card with both as two', () => {
    const two = {
      mac: { at: T0, people: [{ name: '外婆', dates: ['2025-10-06', '2026-09-25'] }] },
      phone: { at: T0 + 1, people: [{ name: '外婆', dates: ['2026-09-25', '2027-09-15'] }, { name: '外婆', month: 5, day: 2 }] },
    }
    expect(birthdayCount(two).people).toBe(2)
    // Both show, each on its own day.
    const ix2 = birthdayIndex(two)
    expect(birthdaysOn(ix2, 2027, 5, 2)).toEqual(['外婆'])
    expect(birthdaysOn(ix2, 2027, 9, 15)).toEqual(['外婆'])
  })
})
