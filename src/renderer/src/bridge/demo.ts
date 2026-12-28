import { reduce, sampleState, type Birthday, type MayorlyState } from '@core/index'
import { OFFERS } from '../../../shared/welcome'

// Sample data for the browser preview (?demo), which is also what somebody sees who tries Mayorly before they have it: a
// life anybody knows. Never used by the desktop app.

const MIN = 60_000

export function demoState(now: number, newId: () => string): MayorlyState {
  let s = sampleState(now - 7 * 86_400_000, newId)
  let t = now - 7 * 86_400_000
  const run = (a: Parameters<typeof reduce>[1], at = t) => {
    s = reduce(s, a, { now: at, newId, random: () => 0.42, device: 'web' }).state
  }

  // A week of history so the record has something to show.
  // The ledgers a first run offers, in the place of core's own three, each in a colour of its own, as a person's would be.
  for (const [i, theme] of (['blue', 'rose', 'teal'] as const).entries()) {
    const { name, belongs, glyph } = OFFERS[i]
    run({ type: 'ledger/update', id: s.ledgers[i].id, patch: { name, code: ['WRK', 'HOM', 'STU'][i], criterion: belongs, glyph, theme } })
  }
  s = { ...s, clerkLog: [{ at: t, text: 'shelf opened: WRK HOM STU (hand-written, locked)' }] }
  const [work, home, study] = s.ledgers
  run({ type: 'settings/update', patch: { shortRestMin: 0, longRestMin: 0 } })
  const mins = [[50, 25, 75], [25, 50, 50], [0, 75, 25], [75, 25, 100], [50, 50, 25], [25, 0, 50]]
  for (let d = 0; d < mins.length; d++) {
    const day = new Date(now)
    day.setDate(day.getDate() - (6 - d))
    day.setHours(10, 0, 0, 0)
    t = day.getTime()
    run({ type: 'desk/deploy', mode: 'pomodoro' })
    let at = t
    for (const [i, ledger] of [work, home, study].entries()) {
      if (!mins[d][i]) continue
      run({ type: 'desk/swap', ledgerId: ledger.id }, at)
      at += mins[d][i] * MIN
      run({ type: 'desk/tick' }, at)
    }
    run({ type: 'desk/standDown' }, at)
  }
  run({ type: 'settings/update', patch: { shortRestMin: 5, longRestMin: 15 } })

  t = now - 40 * MIN
  // Entries arrive after the history so past time is ledger-only.
  for (const text of [
    'work: Write up the notes from the meeting ~30',
    'work: Send the invoice ~15',
    'home: Fix the kitchen tap ~25',
    'home: Sort the photos from the summer ~40',
    'study: Outline the essay ~45',
    'study: Read chapter seven ~20',
    'Book a haircut',
  ]) run({ type: 'entry/capture', text })

  // Mid-way through the second slot of today's rotation.
  t = now - 34 * MIN
  run({ type: 'desk/deploy', mode: 'superset', supersetId: s.supersets[0].id })
  for (let at = t; at <= now; at += 1000) run({ type: 'desk/tick' }, at)

  // Birthdays from Contacts as a Mac and a phone would have read them, on days of this week (Sunday
  // to Saturday, as the calendar opens), so the calendar shows them: one person on both devices and
  // today, four on Wednesday, one on Monday, and a lunar birthday from the phone on Friday.
  const today = new Date(now)
  const on = (weekday: number) => new Date(today.getFullYear(), today.getMonth(), today.getDate() - today.getDay() + weekday, 12)
  const md = (weekday: number) => ({ month: on(weekday).getMonth() + 1, day: on(weekday).getDate() })
  const ymd = (weekday: number) => `${on(weekday).getFullYear()}-${String(on(weekday).getMonth() + 1).padStart(2, '0')}-${String(on(weekday).getDate()).padStart(2, '0')}`
  const read = (device: string, from: string, people: Birthday[]) => {
    s = reduce(s, { type: 'birthdays/read', people, from }, { now, newId, random: () => 0.42, device }).state
  }
  read('demo-mac', 'MacBook', [
    { name: 'Maya Chen', ...md(today.getDay()) },
    { name: 'Jordan Ellis', ...md(1) },
    { name: 'Sam Rivera', ...md(3) },
    { name: 'Ana Souza', ...md(3) },
    { name: 'Leo Park', ...md(3) },
    { name: 'Ruth Okafor', ...md(3) },
  ])
  read('demo-phone', 'iPhone', [{ name: 'maya chen', ...md(today.getDay()) }, { name: 'Grandma', dates: [ymd(5)] }])

  // What a rest asks for: skip a focus block to see one.
  for (const title of ['Fix the lamp', 'Sort the mail']) run({ type: 'chore/add', title }, now)
  run({ type: 'chore/add', title: 'Dishes', repeat: { every: 'day', n: 1 } }, now)
  run({ type: 'chore/add', title: 'Water the plants', repeat: { every: 'day', n: 3 } }, now)
  run({ type: 'chore/add', title: 'Clean the bathroom', repeat: { every: 'week', n: 1, days: [(today.getDay() + 2) % 7] } }, now)
  run({ type: 'chore/add', title: 'Change the air filter', repeat: { every: 'month', n: 3, day: 1 } }, now)

  // The calendar beside the plan's blocks: two events of yours, a session pinned within the hour,
  // an outside calendar's busy, free and all-day time, and an entry already past its due. Weekend
  // hours too, so a demo opened on a Saturday or a Sunday has a planned day.
  const cal = s.settings.calendar
  run({ type: 'settings/update', patch: { calendar: { ...cal, hours: cal.hours.map((h, d) => (d === 0 || d === 6 ? [{ start: 10 * 60, end: 16 * 60 }] : h)) } } }, now)
  const wall = (days: number, h: number, m = 0) => new Date(today.getFullYear(), today.getMonth(), today.getDate() + days, h, m).getTime()
  run({ type: 'calendar/event-add', title: 'Lunch with Maya', start: wall(0, 12, 30), end: wall(0, 13, 30), note: 'The ramen place on 5th' }, now)
  run({ type: 'calendar/event-add', title: 'Dentist', start: wall(1, 9), end: wall(1, 10) }, now)
  const photos = s.entries.find((e) => e.title.startsWith('Sort the photos'))
  const soon = Math.ceil((now + 60 * MIN) / (15 * MIN)) * 15 * MIN
  if (photos) run({ type: 'calendar/event-add', title: '', entryId: photos.id, start: soon, end: soon + 40 * MIN }, now)
  const chapter = s.entries.find((e) => e.title.startsWith('Read chapter'))
  if (chapter) run({ type: 'entry/update', id: chapter.id, patch: { due: wall(-1, 17) } }, now)
  const feed = newId()
  run({ type: 'calendar/feed-add', id: feed, label: 'Personal', titles: true }, now)
  run({
    type: 'calendar/external', feedId: feed, fetchedAt: now, error: null, events: [
      { id: `${feed}:gym:${wall(0, 18)}`, feedId: feed, title: 'Climbing gym', start: wall(0, 18), end: wall(0, 19, 30), allDay: false, free: false },
      { id: `${feed}:run:${wall(1, 8)}`, feedId: feed, title: 'Run club, maybe', start: wall(1, 7, 30), end: wall(1, 8, 30), allDay: false, free: true },
      { id: `${feed}:recycling:${wall(1, 0)}`, feedId: feed, title: 'Recycling pickup', start: wall(1, 0), end: wall(2, 0), allDay: true, free: true },
    ],
  }, now)
  return s
}
