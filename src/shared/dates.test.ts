import { describe, expect, it } from 'vitest'
import { emptyState, mergeStates, READER_KEEP_MS, READER_RESTAMP_MS, readersOf, reduce, type Action, type MayorlyState } from '../core/index'
import { datesReading, FRESH, isTicked, keptOf, plainUid, spanOf, STALE_MS, STAMP_MS, stepsOf, type Kept, type OwnCal, type OwnEvent } from './dates'
import { eventsOf } from './gcal'
import { outId } from './gcalout'

const DAY = 86_400_000
const HOUR = 3_600_000
const NOW = Date.UTC(2026, 11, 28, 15)
const TZ = 'America/Chicago'

let made = 0
const act = (s: MayorlyState, a: Action, now = NOW, device = 'mac') => reduce(s, a, { now, newId: () => `x${++made}`, random: () => 0.5, device }).state
const start = (): MayorlyState => {
  const s = emptyState()
  s.settings.calendar = { ...s.settings.calendar, tz: TZ }
  return s
}

const cal = (name: string, key = name.toLowerCase(), more: Partial<OwnCal> = {}): OwnCal => ({ key, name, account: 'iCloud', color: '#1badf8', first: true, ...more })
/** `n` events on a calendar, one a day from tomorrow on, named by its key. */
const week = (key: string, n: number, uid = key): OwnEvent[] => Array.from({ length: n }, (_, i) => ({ cal: key, uid: `${uid}-${i}`, title: `${uid} ${i}`, start: NOW + (i + 1) * DAY, end: NOW + (i + 1) * DAY + HOUR, allDay: false, free: false }))

/** A Mac or an iPhone: what it has, what it keeps, and its copy of the account. */
class Device {
  kept: Kept = FRESH
  full = false
  constructor(readonly id: string, public s: MayorlyState, public cals: OwnCal[] = [], public events: OwnEvent[] = [], readonly name = `Dana's ${id}`) {}
  known: Record<string, string> = {}
  read(now = NOW): Action[] {
    const x = stepsOf(this.s, { id: this.id, name: this.name }, this.kept, this.cals, this.events, now, () => `f${++made}`, this.known)
    this.kept = x.kept
    this.full = x.full
    for (const a of x.actions) this.s = act(this.s, a, now, this.id)
    return x.actions
  }
  get feeds() { return this.s.calendar.feeds }
  on(label: string) { return this.s.calendar.external.filter((x) => x.feedId === this.feeds.find((f) => f.label === label)?.id).map((x) => x.title) }
}
/** Both copies as they are once both have heard of each other. */
const meet = (a: Device, b: Device, base: MayorlyState | null = null) => {
  const s = mergeStates(a.s, b.s, base ? NOW : null, a.id, base)
  b.s = mergeStates(b.s, s, base ? NOW : null, b.id, base)
  a.s = s
}

describe("what the reader's line means", () => {
  it('knows the answers of the system and nothing else', () => {
    expect(datesReading({ status: 'denied' }, TZ)).toEqual({ access: 'denied' })
    expect(datesReading({ status: 'writeOnly' }, TZ)).toEqual({ access: 'writeOnly' })
    expect(datesReading({ status: 'authorized', error: 'x' }, TZ)).toEqual({ access: 'authorized', error: 'x' })
    expect(datesReading({ status: 'maybe' }, TZ)).toBeNull()
    expect(datesReading('no', TZ)).toBeNull()
  })

  it('ticks what they write in, and leaves birthdays, holidays and what is only shared to be looked at', () => {
    const { cals } = datesReading({ status: 'authorized', calendars: [
      { id: 'h', title: 'Home', account: 'iCloud', kind: 'caldav', writable: true, subscribed: false, color: '#1BADF8' },
      { id: 'b', title: 'Birthdays', account: 'Other', kind: 'birthday', writable: false, subscribed: false },
      { id: 'u', title: 'US Holidays', account: 'Subscribed Calendars', kind: 'subscription', writable: false, subscribed: true },
      { id: 'c', title: 'Choir', account: 'iCloud', kind: 'caldav', writable: false, subscribed: false },
      { id: 'q', title: '  ', account: 'iCloud', kind: 'caldav', writable: true },
      { title: 'No id' },
    ] }, TZ)!
    expect(cals!.map((c) => [c.name, c.first])).toEqual([['Calendar', true], ['Home', true], ['Choir', false], ['Birthdays', false], ['US Holidays', false]])
    expect(cals!.find((c) => c.name === 'Home')!.color).toBe('#1badf8')
    expect(cals!.filter((c) => isTicked(c, { ...FRESH, ticks: { h: false, u: true } })).map((c) => c.key)).toEqual(['q', 'u'])
    expect(cals!.filter((c) => isTicked(c, { ...FRESH, on: false }))).toEqual([])
  })

  it('never lists a calendar of its own: the plan in Google, or its address read by the system', () => {
    expect(datesReading({ status: 'authorized', calendars: [{ id: 'm', title: 'Mayorly', writable: true }] }, TZ)!.cals).toEqual([])
  })

  it('takes the events, and leaves out what was cancelled and what they said no to', () => {
    const { events } = datesReading({ status: 'authorized', events: [
      { cal: 'h', uid: 'A1@google.com', title: ' Dentist ', start: NOW, end: NOW + HOUR },
      { cal: 'h', uid: 'a2', title: 'Cancelled', start: NOW, end: NOW + HOUR, canceled: true },
      { cal: 'h', uid: 'a3', title: 'Not going', start: NOW, end: NOW + HOUR, declined: true },
      { cal: 'h', uid: 'a4', title: '', start: NOW, end: NOW + HOUR, free: true },
      { cal: 'h', uid: 'a5', title: 'No time', start: NOW, end: NOW },
      { cal: 'h', title: 'No id', start: NOW, end: NOW + HOUR },
    ] }, TZ)!
    expect(events!.map((e) => [e.uid, e.title, e.free])).toEqual([['a1', 'Dentist', false], ['a4', 'Busy', true], ['none5', 'No id', false]])
  })

  it("puts an all-day one on its days in the calendar's zone, wherever it is read", () => {
    const { events } = datesReading({ status: 'authorized', events: [{ cal: 'h', uid: 'a', title: 'Garden show', allDay: true, start: 1, end: 2, from: '2026-12-30', to: '2026-12-31' }] }, TZ)!
    expect([events![0].start, events![0].end]).toEqual([Date.UTC(2026, 11, 30, 6), Date.UTC(2027, 0, 1, 6)])
  })

  it('knows an event by its id at its server, however it was read', () => {
    expect(plainUid('abc123@google.com')).toBe('abc123')
    expect(plainUid('abc123_20260105T150000Z')).toBe('abc123')
    expect(plainUid('abc123_R20260105T150000_20260112T150000Z')).toBe('abc123')
    expect(plainUid('1F2A-77/RID=631152000')).toBe('1f2a-77')
    expect(plainUid('team_2026@example.com')).toBe('team_2026@example.com')
  })

  it('reads as far as every outside calendar is read, and keeps its choice whatever the file says', () => {
    const s = start()
    expect(spanOf(s, NOW)).toEqual({ lo: NOW - DAY, hi: NOW + 14 * DAY })
    expect(keptOf(null)).toEqual(FRESH)
    expect(keptOf({ on: false, askedAt: 5, ticks: { a: true, b: 'x' }, held: ['a', 3] })).toEqual({ on: false, askedAt: 5, ticks: { a: true }, held: ['a'] })
  })
})

describe('a calendar of one device', () => {
  it('is a feed with its name, its colour and who reads it, and nothing is written when nothing is new', () => {
    const mac = new Device('mac', start(), [cal('Home')], week('home', 3))
    mac.read()
    expect(mac.feeds).toMatchObject([{ label: 'Home', color: '#1badf8', own: true, titles: true, lastFetchedAt: NOW, error: null, by: { mac: { from: "Dana's mac", cals: ['home'] } } }])
    expect(mac.on('Home')).toEqual(['home 0', 'home 1', 'home 2'])
    expect(mac.read(NOW + 15 * 60_000)).toEqual([])
    expect(mac.read(NOW + STAMP_MS).map((a) => a.type)).toEqual(['calendar/external'])
    expect(mac.read(NOW + READER_RESTAMP_MS).map((a) => a.type)).toContain('calendar/feed-update')
  })

  it('follows what changes on it, and an event keeps its id', () => {
    const mac = new Device('mac', start(), [cal('Home')], week('home', 2))
    mac.read()
    const ids = mac.s.calendar.external.map((x) => x.id)
    mac.events = [{ ...mac.events[0], title: 'Moved the ferns' }, mac.events[1], ...week('home', 1, 'new')]
    mac.read(NOW + 1000)
    expect(mac.on('Home').sort()).toEqual(['Moved the ferns', 'home 1', 'new 0'])
    expect(mac.s.calendar.external.map((x) => x.id)).toEqual(expect.arrayContaining(ids))
  })

  it('takes no room while there is nothing on it', () => {
    const mac = new Device('mac', start(), [cal('Home'), cal('Old')], week('home', 1))
    mac.read()
    expect(mac.feeds.map((f) => f.label)).toEqual(['Home'])
    // One that had something keeps its feed when it is empty for a while.
    mac.events = []
    mac.read(NOW + 1000)
    expect([mac.feeds.length, mac.on('Home')]).toEqual([1, []])
  })

  it('goes as it is unticked, and as all of it is turned off', () => {
    const mac = new Device('mac', start(), [cal('Home'), cal('Work')], [...week('home', 2), ...week('work', 2)])
    mac.read()
    mac.kept = { ...mac.kept, ticks: { work: false } }
    mac.read()
    expect(mac.feeds.map((f) => f.label)).toEqual(['Home'])
    mac.kept = { ...mac.kept, on: false }
    mac.read()
    expect([mac.feeds, mac.s.calendar.external, mac.kept.held]).toEqual([[], [], []])
    // Turned on again it is as it was chosen.
    mac.kept = { ...mac.kept, on: true }
    mac.read()
    expect(mac.feeds.map((f) => f.label)).toEqual(['Home'])
  })

  it('goes when the calendar itself is gone from the device', () => {
    const mac = new Device('mac', start(), [cal('Home')], week('home', 2))
    mac.read()
    mac.cals = []
    mac.events = []
    mac.read()
    expect(mac.feeds).toEqual([])
  })

  it('stays off once it was taken off on another computer', () => {
    const mac = new Device('mac', start(), [cal('Home'), cal('Work')], [...week('home', 2), ...week('work', 2)])
    mac.read()
    mac.s = act(mac.s, { type: 'calendar/feed-remove', id: mac.feeds.find((f) => f.label === 'Work')!.id }, NOW, 'pc')
    mac.read()
    expect([mac.feeds.map((f) => f.label), mac.kept.ticks]).toEqual([['Home'], { work: false }])
    mac.kept = { ...mac.kept, ticks: { work: true } }
    mac.read()
    expect(mac.feeds.map((f) => f.label)).toEqual(['Home', 'Work'])
  })

  it('says when there is no room left, and gives none away', () => {
    const cals = Array.from({ length: 18 }, (_, i) => cal(`Cal ${i}`, `c${i}`))
    const mac = new Device('mac', start(), cals, cals.flatMap((c) => week(c.key, 3)))
    mac.read()
    expect([mac.feeds.length, mac.full]).toEqual([16, true])
    expect(mac.read(NOW + 1000)).toEqual([])
  })

  it('never brings back what Mayorly wrote into a calendar itself', () => {
    let s = start()
    s = act(s, { type: 'calendar/event-put', event: { id: 'gor:lunch77', title: 'Lunch', start: NOW + DAY, end: NOW + DAY + HOUR } } as Action)
    const mac = new Device('mac', s, [cal('Home')], [
      ...week('home', 1), ...[`${outId('b', 'sink#1')}@google.com`, 'due-sink-1@mayorly', 'lunch77_20261229T150000Z@google.com'].map((uid, i) => ({ ...week('home', 1)[0], uid: plainUid(uid), title: 'Ours', start: NOW + (i + 3) * DAY, end: NOW + (i + 3) * DAY + HOUR })),
    ])
    mac.read()
    expect(mac.on('Home')).toEqual(['home 0'])
  })
})

describe('one calendar of a Mac and an iPhone', () => {
  const two = (macCals: OwnCal[], phoneCals: OwnCal[], macEvents: OwnEvent[], phoneEvents: OwnEvent[]) => {
    const s = start()
    return [new Device('mac', s, macCals, macEvents), new Device('phone-1', s, phoneCals, phoneEvents)] as const
  }

  it('shows once, by what is on it, though each device has another id for it', () => {
    const [mac, phone] = two([cal('Home', 'k1')], [cal('Home', 'k2')], week('k1', 4, 'home'), week('k2', 4, 'home'))
    mac.read()
    phone.s = mac.s
    phone.read()
    expect(phone.feeds).toHaveLength(1)
    expect(readersOf(phone.feeds[0]).map(([id, r]) => [id, r.cals])).toEqual([['mac', ['k1']], ['phone-1', ['k2']]])
    expect(phone.on('Home')).toHaveLength(4)
    // Nothing goes back and forth between them.
    mac.s = phone.s
    expect(mac.read(NOW + 1000)).toEqual([])
    expect(phone.read(NOW + 1000)).toEqual([])
  })

  it('becomes one when both read it before they had heard of each other, whoever looks first', () => {
    for (const first of ['mac', 'phone'] as const) {
      const [mac, phone] = two([cal('Home', 'k1')], [cal('Home', 'k2')], week('k1', 4, 'home'), week('k2', 4, 'home'))
      mac.read()
      phone.read(NOW + 5000)
      meet(mac, phone)
      expect(mac.feeds).toHaveLength(2)
      const [a, b] = first === 'mac' ? [mac, phone] : [phone, mac]
      a.read(NOW + 7000)
      expect(a.feeds).toHaveLength(1)
      // The older of the two is the one that stays.
      expect(a.feeds[0].createdAt).toBe(NOW)
      b.s = a.s
      expect(b.read(NOW + 8000)).toEqual([])
      expect([mac.kept.ticks, phone.kept.ticks]).toEqual([{}, {}])
      expect(readersOf(b.feeds[0])).toHaveLength(2)
    }
  })

  it('stands as whoever read it last says', () => {
    const [mac, phone] = two([cal('Home', 'k1')], [cal('Home', 'k2')], week('k1', 4, 'home'), week('k2', 4, 'home'))
    mac.read()
    phone.s = mac.s
    phone.events = [...week('k2', 4, 'home'), ...week('k2', 1, 'dentist')]
    phone.read(NOW + 1000)
    expect(phone.on('Home')).toContain('dentist 0')
    mac.s = phone.s
    mac.read(NOW + 2000)
    // The Mac has not heard of it yet; once it has, both say the same.
    expect(mac.on('Home')).not.toContain('dentist 0')
    mac.events = phone.events.map((e) => ({ ...e, cal: 'k1' }))
    mac.read(NOW + 3000)
    expect(mac.on('Home')).toContain('dentist 0')
  })

  it('turned off on one, stays for as long as the other reads it', () => {
    const [mac, phone] = two([cal('Home', 'k1'), cal('Garage', 'g')], [cal('Home', 'k2')], [...week('k1', 4, 'home'), ...week('g', 2)], week('k2', 4, 'home'))
    mac.read()
    phone.s = mac.s
    phone.read()
    mac.s = phone.s
    mac.kept = { ...mac.kept, on: false }
    mac.read(NOW + 1000)
    // What the Mac alone gave goes, the rest does not.
    expect(mac.feeds.map((f) => [f.label, readersOf(f).map(([id]) => id)])).toEqual([['Home', ['phone-1']]])
    expect(mac.on('Home')).toHaveLength(4)
    phone.s = mac.s
    phone.kept = { ...phone.kept, on: false }
    phone.read(NOW + 2000)
    expect([phone.feeds, phone.s.calendar.external]).toEqual([[], []])
  })

  it('turned off on both before either had heard, is gone once they meet', () => {
    const [mac, phone] = two([cal('Home', 'k1')], [cal('Home', 'k2')], week('k1', 4, 'home'), week('k2', 4, 'home'))
    mac.read()
    phone.s = mac.s
    phone.read()
    const base = (mac.s = phone.s)
    for (const d of [mac, phone]) {
      d.kept = { ...d.kept, on: false }
      d.read(NOW + 1000)
      expect(d.feeds).toHaveLength(1)
    }
    meet(mac, phone, base)
    expect([mac.feeds, phone.feeds, mac.s.calendar.external]).toEqual([[], [], []])
  })

  it('loses a device that was not heard of for sixty days, by the clock of the one that looks', () => {
    const [mac, phone] = two([cal('Home', 'k1')], [cal('Kids', 'k2')], week('k1', 4, 'home'), week('k2', 4, 'kids'))
    phone.read()
    mac.s = phone.s
    mac.events = []
    mac.read(NOW + READER_KEEP_MS - DAY)
    expect(mac.feeds.map((f) => f.label)).toEqual(['Kids'])
    mac.events = week('k1', 4, 'home').map((e) => ({ ...e, start: e.start + READER_KEEP_MS, end: e.end + READER_KEEP_MS }))
    mac.read(NOW + READER_KEEP_MS + DAY)
    expect(mac.feeds.map((f) => f.label)).toEqual(['Home'])
  })

  it('is two when the name is all they have in common', () => {
    const [mac, phone] = two([cal('Calendar', 'k1')], [cal('Calendar', 'k2')], week('k1', 3, 'office'), week('k2', 3, 'garden'))
    mac.read()
    phone.s = mac.s
    phone.read()
    expect(phone.feeds).toHaveLength(2)
  })

  it('goes its own way when it was taken for another one', () => {
    const [mac, phone] = two([cal('Home', 'k1')], [cal('Home', 'k2')], week('k1', 1, 'party'), week('k2', 1, 'party'))
    mac.read()
    phone.s = mac.s
    phone.read()
    expect(phone.feeds).toHaveLength(1)
    mac.events = week('k1', 3, 'office')
    mac.s = phone.s
    mac.read(NOW + 1000)
    phone.s = mac.s
    phone.events = week('k2', 3, 'garden')
    phone.read(NOW + 2000)
    expect(phone.feeds.map((f) => readersOf(f).map(([id]) => id))).toEqual([['mac'], ['phone-1']])
  })
})

describe('a calendar that is read from Google as well', () => {
  /** The account's own calendar and another one, as Feeds reads them with the sign-in. */
  const google = (label: string, uid: string, n: number, at = NOW, titles = true) => {
    let s = act(start(), { type: 'calendar/feed-add', id: 'g', label, titles }, at)
    const items = Array.from({ length: n }, (_, i) => ({ id: `${uid}-${i}`.replace('-', ''), summary: `${uid} ${i}`, start: { dateTime: new Date(NOW + (i + 1) * DAY).toISOString() }, end: { dateTime: new Date(NOW + (i + 1) * DAY + HOUR).toISOString() } }))
    s = act(s, { type: 'calendar/external', feedId: 'g', events: eventsOf(items, 'g', titles), fetchedAt: at, error: null }, at)
    return s
  }
  const onMac = (key: string, uid: string, n: number) => week(key, n, uid).map((e, i) => ({ ...e, uid: plainUid(`${uid}${i}@google.com`) }))

  it('shows once, and Google goes on reading it', () => {
    const mac = new Device('mac', google('Family', 'family', 4), [cal('Family', 'k')], onMac('k', 'family', 4))
    expect(mac.read().map((a) => a.type)).toEqual(['calendar/feed-update'])
    expect(mac.feeds).toHaveLength(1)
    expect(mac.feeds[0].own).toBeUndefined()
  })

  it("knows the account's own calendar by its mail address, with nothing on it", () => {
    const mac = new Device('mac', google('Me', 'me', 0), [cal('dana@example.com', 'k')], onMac('k', 'me', 1))
    mac.known = { g: 'dana@example.com' }
    mac.read()
    expect(mac.feeds).toHaveLength(1)
  })

  it('shows once as well with its titles kept out, and never brings them in', () => {
    const mac = new Device('mac', google('Office', 'office', 4, NOW, false), [cal('Office', 'k')], week('k', 4, 'other'))
    mac.events = mac.events.map((e, i) => ({ ...e, title: `Secret ${i}` }))
    mac.read(NOW + STALE_MS)
    expect([mac.feeds.length, new Set(mac.s.calendar.external.map((x) => x.title))]).toEqual([1, new Set(['Busy'])])
  })

  it('is read by the phone once the computers have been off for a while, and the events keep their ids', () => {
    const s = google('Family', 'family', 4)
    const ids = s.calendar.external.map((x) => x.id)
    const phone = new Device('phone-1', s, [cal('Family', 'k')], [...onMac('k', 'family', 4), ...onMac('k', 'dentist', 1)])
    phone.read(NOW + 1000)
    expect(phone.on('Family')).not.toContain('dentist 0')
    phone.read(NOW + STALE_MS)
    expect(phone.on('Family')).toContain('dentist 0')
    expect(phone.s.calendar.external.map((x) => x.id)).toEqual(expect.arrayContaining(ids))
  })

  it('takes the place of the one the devices gave, and they go along', () => {
    const phone = new Device('phone-1', start(), [cal('Family', 'k')], onMac('k', 'family', 4))
    phone.read(NOW - 1000)
    // A sign-in on a computer, and its first reading.
    const g = google('Family', 'family', 4)
    const mac = new Device('mac', { ...phone.s, calendar: { ...phone.s.calendar, feeds: [...phone.feeds, ...g.calendar.feeds], external: [...phone.s.calendar.external, ...g.calendar.external] } }, [cal('Family', 'm')], onMac('m', 'family', 4))
    mac.read()
    expect(mac.feeds.map((f) => [f.id, readersOf(f).map(([id]) => id).sort()])).toEqual([['g', ['mac', 'phone-1']]])
    phone.s = mac.s
    phone.read(NOW + 1000)
    expect(phone.feeds.map((f) => f.id)).toEqual(['g'])
    expect(phone.kept.ticks).toEqual({})
  })

  it('keeps titles out that were kept out before', () => {
    const phone = new Device('phone-1', start(), [cal('Family', 'k')], onMac('k', 'family', 4))
    phone.read(NOW - 1000)
    phone.s = act(phone.s, { type: 'calendar/feed-update', id: phone.feeds[0].id, patch: { titles: false } })
    const g = google('Family', 'family', 4)
    phone.s = { ...phone.s, calendar: { ...phone.s.calendar, feeds: [...phone.feeds, ...g.calendar.feeds], external: [...phone.s.calendar.external, ...g.calendar.external] } }
    phone.read()
    expect(phone.feeds.map((f) => [f.id, f.titles])).toEqual([['g', false]])
  })
})
