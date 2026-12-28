import { addDays, dayAt, type Epoch } from '../core/index'
import type { DatesDeps } from './datesread'
import type { RemindersRead } from './import/reminders'

// A reader with made-up calendars and reminders behind it, for looking at the screens where there is no device to read:
// `npm run web` and the phone's page with ?demo. Nothing of anybody's is in it.

const HOUR = 3_600_000
const DAY = 24 * HOUR

const CALS = [
  { id: 'home', title: 'Home', account: 'iCloud', kind: 'caldav', writable: true, subscribed: false, color: '#1badf8' },
  { id: 'garden', title: 'Garden club', account: 'iCloud', kind: 'caldav', writable: true, subscribed: false, color: '#63da38' },
  { id: 'work', title: 'Calendar', account: 'Exchange', kind: 'exchange', writable: true, subscribed: false, color: '#ff9500' },
  { id: 'birthdays', title: 'Birthdays', account: 'Other', kind: 'birthday', writable: false, subscribed: false, color: '#8295af' },
  { id: 'holidays', title: 'US Holidays', account: 'Subscribed Calendars', kind: 'subscription', writable: false, subscribed: true, color: '#ff2968' },
]

/** `access`: what the system says at first; asked, it says yes. */
export function pretendDates(access: 'notDetermined' | 'authorized' | 'denied', tz: string): DatesDeps['reader'] & { reminders(): Promise<RemindersRead> } {
  let is: string = access
  const at = (days: number, hours: number): Epoch => {
    const now = Date.now()
    const [y, m, d] = addDays(dayAt(now, tz), days).split('-').map(Number)
    return new Date(y, m - 1, d, hours).getTime()
  }
  const on = (cal: string, title: string, days: number, hours: number, long = 1) => ({ cal, uid: `${cal}-${title}`, title, start: at(days, hours), end: at(days, hours) + long * HOUR })
  const events = () => [on('home', 'Pick up the parcel', 0, 17), on('home', 'Dinner with the neighbours', 1, 19, 2), on('garden', 'Repotting', 2, 10, 2), on('garden', 'Seed swap', 5, 14), on('work', 'Weekly review', 1, 11), on('work', 'Training', 3, 9, 3), { ...on('holidays', "New Year's Day", 4, 0), allDay: true, from: '2027-01-01', to: '2027-01-01' }]
  return {
    status: async () => ({ status: is }),
    ask: async () => {
      await new Promise((r) => setTimeout(r, 400))
      if (is === 'notDetermined') is = 'authorized'
      return { status: is }
    },
    calendars: async () => ({ status: is, ...(is === 'authorized' ? { calendars: CALS } : {}) }),
    read: async (_from, _to, ids) => ({ status: is, ...(is === 'authorized' ? { events: events().filter((e) => ids.includes(e.cal)) } : {}) }),
    reminders: async () => {
      if (access === 'denied') return { access: 'denied', file: null, error: null }
      const day = (n: number) => addDays(dayAt(Date.now(), tz), n)
      const reminders = [
        { id: 'r1', list: 'Reminders', title: 'Call the plumber', priority: 1, due: { day: day(1), min: 540 }, alarms: [{ at: at(1, 9) }] },
        { id: 'r2', list: 'Reminders', title: 'Return the ladder', priority: 0 },
        { id: 'r3', list: 'Garden', title: 'Water the ferns', priority: 0, due: { day: day(0) }, rules: ['FREQ=DAILY;INTERVAL=3'] },
        { id: 'r4', list: 'Garden', title: 'Order seeds', priority: 5, notes: 'Tomatoes and basil', url: 'https://example.com/seeds' },
        { id: 'r5', list: 'Shopping', title: 'Light bulbs', priority: 0, alarms: [{ place: { name: 'The hardware shop', lat: 41.9, lng: -87.6, radius: 150, on: 'arrive' } }] },
        { id: 'r6', list: 'Shopping', title: 'Dish soap', priority: 0 },
      ]
      return { access: 'authorized', file: { name: 'Apple Reminders', text: JSON.stringify({ status: 'authorized', reminders, at: Date.now() - DAY }) }, error: null }
    },
  }
}
