import { reduce, sampleState, type Birthday, type MayorlyState } from '@core/index'

// Sample data for the browser preview (?demo). Never used by the desktop app.

const MIN = 60_000

export function demoState(now: number, newId: () => string): MayorlyState {
  let s = sampleState(now - 7 * 86_400_000, newId)
  let t = now - 7 * 86_400_000
  const run = (a: Parameters<typeof reduce>[1], at = t) => {
    s = reduce(s, a, { now: at, newId, random: () => 0.42, device: 'web' }).state
  }

  // A week of history so the record has something to show.
  const [lgl, dnc, car] = s.ledgers
  // Each sample ledger wears its own colour, as a person's would.
  run({ type: 'ledger/update', id: lgl.id, patch: { theme: 'blue' } })
  run({ type: 'ledger/update', id: dnc.id, patch: { theme: 'rose' } })
  run({ type: 'ledger/update', id: car.id, patch: { theme: 'teal' } })
  run({ type: 'settings/update', patch: { shortRestMin: 0, longRestMin: 0 } })
  const mins = [[50, 25, 75], [25, 50, 50], [0, 75, 25], [75, 25, 100], [50, 50, 25], [25, 0, 50]]
  for (let d = 0; d < mins.length; d++) {
    const day = new Date(now)
    day.setDate(day.getDate() - (6 - d))
    day.setHours(10, 0, 0, 0)
    t = day.getTime()
    run({ type: 'desk/deploy', mode: 'pomodoro' })
    let at = t
    for (const [i, ledger] of [lgl, dnc, car].entries()) {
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
    'legal: Review lease renewal clause 7 ~30',
    'legal: Scan and file the signed NDA ~15',
    'dance: Footwork drills, three sets ~25',
    'dance: Freestyle to the battle playlist ~40',
    'career: Tailor resume for the next posting ~45',
    'career: Send two follow-up emails ~20',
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
  return s
}
