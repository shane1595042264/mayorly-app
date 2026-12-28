import { describe, expect, it } from 'vitest'
import { againId, baseOf, dayAhead, emptyState, mergeStates, reduce, reminderLine, ringOfTask, ringsAgain, ringSaid, ringsOf, ringStands, whenSaid, readLine, type Action, type Filing, type MayorlyState } from './index'

const TZ = 'America/New_York'
/** Monday 28 December 2026, 9:47 in the morning there. */
const NOW = Date.UTC(2026, 11, 28, 14, 47)
const at = (d: number, h: number, m = 0, mo = 11) => Date.UTC(2026, mo, d, h + 5, m)
const MIN = 60_000
let n = 0
const run = (s: MayorlyState, a: Action, now = NOW) => reduce(s, a, { now, newId: () => `i${++n}`, random: () => 0.5, device: 'mac' }).state
const start = () => {
  const s = emptyState()
  s.settings.calendar.tz = TZ
  return s
}
const said = (text: string) => {
  const r = reminderLine(text, NOW, TZ, 9 * 60)
  return r && [r.title, r.remindAt]
}

describe('remind me', () => {
  it.each([
    ['remind me to call mom at 5pm', 'call mom', at(28, 17)],
    ['Remind me at 5pm to call mom', 'call mom', at(28, 17)],
    ['remind me tomorrow to call the plumber', 'call the plumber', at(29, 9)],
    ['remind me to call the plumber tomorrow at 3', 'call the plumber', at(29, 15)],
    ['remind me in 20 minutes to check the oven', 'check the oven', NOW + 20 * MIN],
    ['remind me to check the oven in 20 minutes', 'check the oven', NOW + 20 * MIN],
    ['in 2 hours remind me to stretch', 'stretch', NOW + 120 * MIN],
    ['tomorrow at 9am remind me to water the ferns', 'water the ferns', at(29, 9)],
    ['please remind me on friday about the rent', 'the rent', at(1, 9, 0, 12)],
    ['remind me about the rent on friday', 'the rent', at(1, 9, 0, 12)],
    ['set a reminder to send the form at noon', 'send the form', at(28, 12)],
    ["don't let me forget to pay the bill tonight", 'pay the bill', at(28, 20)],
    ['remind me that the shop closes at 6', 'the shop closes', at(28, 18)],
    ['明天下午3点提醒我交作业', '交作业', at(29, 15)],
    ['提醒我明天交作业', '交作业', at(29, 9)],
  ])('%s', (line, title, when) => expect(said(line)).toEqual([title, when]))

  it('rings half an hour ahead of what is due by a time, and that morning for a day', () => {
    expect(said('remind me to send the form by friday 5pm')).toEqual(['send the form', at(1, 16, 30, 12)])
    expect(said('remind me to send the form by friday')).toEqual(['send the form', at(1, 9, 0, 12)])
  })

  it('knows no moment where none is said, and is not every line with the words in it', () => {
    expect(said('remind me to call mom')).toEqual(['call mom', null])
    for (const x of ['call mom at 5pm', 'write the reminder email', 'Remind Mike about the rent', 'reminders app review']) expect(said(x)).toBeNull()
  })

  it('said for today with the morning gone, rings at the next whole hour that is half an hour off', () => {
    expect(said('remind me to call mom today')).toEqual(['call mom', at(28, 11)])
  })

  it('makes a task of the line, whose turn comes as it rings', () => {
    const s = run(start(), { type: 'entry/capture', text: 'remind me to call mom at 5pm' })
    const e = s.entries[0]
    expect([e.title, e.remindAt, e.notBefore, e.due]).toEqual(['call mom', at(28, 17), at(28, 17), at(28, 23, 59)])
    expect(ringSaid(e.remindAt, NOW, TZ)).toBe(', rings 5 PM')
    expect(ringSaid(at(29, 9), NOW, TZ)).toBe(', rings tomorrow 9 AM')
  })

  it('keeps its time when the task goes to another day', () => {
    let s = run(start(), { type: 'entry/capture', text: 'remind me to call mom at 5pm' })
    const id = s.entries[0].id
    s = run(s, { type: 'entry/batch', ids: [id], to: { day: '2026-12-29' } })
    expect(s.entries[0].remindAt).toBe(at(29, 17))
    s = run(s, { type: 'entry/update', id, patch: { remindAt: null } })
    expect(ringsOf(s, NOW, at(30, 0)).filter((r) => r.kind === 'remind')).toEqual([])
  })
})

describe('what rings', () => {
  const day = () => {
    let s = start()
    s = run(s, { type: 'entry/capture', text: 'send the form by 5pm' })
    s = run(s, { type: 'entry/capture', text: 'pay the rent tomorrow' })
    s = run(s, { type: 'calendar/event-add', title: 'Dentist', start: at(28, 15), end: at(28, 16) })
    return s
  }
  const shown = (s: MayorlyState, from = NOW, to = at(29, 12)) => ringsOf(s, from, to).map((r) => [r.kind, r.title, new Date(r.at).toISOString().slice(8, 16), r.says])

  it('says an event ten minutes ahead, a due half an hour ahead and the day in the morning', () => {
    expect(shown(day())).toEqual([
      ['event', 'Dentist', '28T19:50', 'In 10 minutes, 3 PM'],
      ['due', 'send the form', '28T21:30', 'Due in 30 minutes, 5 PM'],
      ['day', 'Your day', '29T14:00', 'Due today: pay the rent. Past due: send the form'],
    ])
  })

  it('goes by the settings, and an event by its own word before them', () => {
    let s = day()
    const id = s.calendar.events[0].id
    s = run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, eventMin: null, dueMin: 0, morningMin: null } } })
    expect(shown(s)).toEqual([['due', 'send the form', '28T22:00', 'Due now, 5 PM']])
    s = run(s, { type: 'calendar/event-update', id, patch: { remindMin: 60 } })
    expect(shown(s)[0]).toEqual(['event', 'Dentist', '28T19:00', 'In 1 hour, 3 PM'])
    s = run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, on: false } } })
    expect(shown(s)).toEqual([])
  })

  it('rings on the minute for what was written down with less time than that to go', () => {
    const s = run(start(), { type: 'calendar/event-add', title: 'Call', start: NOW + 5 * MIN, end: NOW + 20 * MIN })
    expect(shown(s)).toEqual([['event', 'Call', '28T14:52', 'Now, 9:52 AM']])
  })

  it('names an outside event once, not one that is free or all day, and none where that is off', () => {
    const s = day()
    const x = { feedId: 'f', allDay: false, free: false }
    s.calendar.external = [
      { ...x, id: 'a', title: 'dentist', start: at(28, 15), end: at(28, 16) }, { ...x, id: 'b', title: 'Standup', start: at(28, 13), end: at(28, 14) },
      { ...x, id: 'c', title: 'Lunch', start: at(28, 12), end: at(28, 13), free: true }, { ...x, id: 'd', title: 'Trip', start: at(29, 0), end: at(30, 0), allDay: true },
    ]
    expect(shown(s).filter((r) => r[0] === 'event').map((r) => r[1])).toEqual(['Standup', 'Dentist'])
    expect(shown(s).at(-1)![3]).toBe('Due today: pay the rent. Past due: send the form. Trip')
    s.settings.reminders = { ...s.settings.reminders, outside: false }
    expect(shown(s).filter((r) => r[0] === 'event').map((r) => r[1])).toEqual(['Dentist'])
  })

  it('says planned sessions only where that is on, each once', () => {
    const s = day()
    const id = s.entries[1].id
    const b = { entryId: id, of: 2, late: false, seq: 0, assumed: false }
    s.calendar.blocks = [{ ...b, id: `${id}#0`, chunk: 0, start: at(28, 13), end: at(28, 14) }, { ...b, id: `${id}#1`, chunk: 1, start: at(28, 14), end: at(28, 15) }]
    expect(shown(s).filter((r) => r[0] === 'plan')).toEqual([])
    s.settings.reminders = { ...s.settings.reminders, plan: true }
    expect(shown(s).filter((r) => r[0] === 'plan').map((r) => r[2])).toEqual(['28T18:00'])
  })

  it('stands no more once the task is cleared or the event has moved', () => {
    let s = day()
    const [event, due] = ringsOf(s, NOW, at(28, 23))
    expect([ringStands(s, event), ringStands(s, due)]).toEqual([true, true])
    s = run(s, { type: 'entry/complete', id: s.entries[0].id })
    s = run(s, { type: 'calendar/event-update', id: s.calendar.events[0].id, patch: { start: at(28, 16), end: at(28, 17) } })
    expect([ringStands(s, event), ringStands(s, due)]).toEqual([false, false])
  })

  it('counts a day apart from the one before', () => {
    const s = day()
    expect(dayAhead(s, '2026-12-28')).toEqual({ late: [], due: ['send the form'], events: [], birthdays: [] })
    expect(dayAhead(s, '2026-12-29')).toEqual({ late: ['send the form'], due: ['pay the rent'], events: [], birthdays: [] })
  })
})

describe('one that rings until it is answered', () => {
  const again = (s: MayorlyState, min: number | null) => run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, again: min, morningMin: null } } })
  const rung = (s: MayorlyState) => ringsOf(s, NOW, at(29, 12)).map((r) => `${new Date(r.at).toISOString().slice(11, 16)} ${r.says}`)

  it('rings three times more, says since when, and only where somebody chose it', () => {
    let s = run(start(), { type: 'entry/capture', text: 'remind me to call the plumber at 5pm' })
    expect(rung(again(s, null))).toHaveLength(1)
    s = again(s, 10)
    expect(rung(s)).toEqual(['22:00 5 PM', '22:10 Again, from 5 PM', '22:20 Again, from 5 PM', '22:30 Again, from 5 PM'])
    // Every one has a name of its own, or a computer would take the second for one that has rung.
    expect(new Set(ringsOf(s, NOW, at(29, 12)).map((r) => r.id)).size).toBe(4)
  })

  it('counts down to a due and says when it has passed', () => {
    const s = again(run(start(), { type: 'entry/capture', text: 'send the form by 5pm' }), 15)
    expect(rung(s)).toEqual(['21:30 Due in 30 minutes, 5 PM', '21:45 Again: due in 15 minutes, 5 PM', '22:00 Again: due now, 5 PM', '22:15 Again: it was due at 5 PM'])
  })

  it('is over once it is answered, and rings anew when it is put off', () => {
    let s = again(run(start(), { type: 'entry/capture', text: 'remind me to call the plumber at 5pm' }), 10)
    const id = s.entries.at(-1)!.id
    const second = ringsOf(s, NOW, at(29, 12))[1]
    expect(ringStands(s, second)).toBe(true)
    s = run(s, { type: 'entry/update', id, patch: { heard: at(28, 17) + 60_000 } }, at(28, 17) + 60_000)
    expect(ringStands(s, second)).toBe(false)
    expect(rung(s)).toEqual(['22:00 5 PM'])
    s = run(s, { type: 'entry/update', id, patch: { remindAt: at(28, 18) } }, at(28, 17) + 60_000)
    expect(rung(s)).toHaveLength(4)
    // Nobody has answered what has not rung yet.
    expect(run(s, { type: 'entry/update', id, patch: { heard: at(28, 23) } }).entries.at(-1)!.heard).toBe(at(28, 17) + 60_000)
  })

  it('leaves an event to ring once', () => {
    const s = again(run(start(), { type: 'calendar/event-add', title: 'Dentist', start: at(28, 15), end: at(28, 16) }), 10)
    expect(rung(s)).toEqual(['19:50 In 10 minutes, 3 PM'])
  })
})

/** What an alarm is for and when it rings; null for a line that asks for none. */
const alarm = (text: string) => {
  const r = reminderLine(text, NOW, TZ, 9 * 60)
  return r?.alarm ? [r.title, r.remindAt] : null
}

describe('an alarm', () => {
  it.each([
    ['alarm at 7am to take the pills', 'take the pills', at(29, 7)],
    ['alarm at 7 to take the pills', 'take the pills', at(28, 19)],
    ['alarm for 6:30', 'Alarm', at(28, 18, 30)],
    ['alarm tomorrow at 7: standup', 'standup', at(29, 7)],
    ['alarm at 7 to take the pills tomorrow', 'take the pills', at(29, 7)],
    ['alarm in an hour: laundry', 'laundry', NOW + 60 * MIN],
    ['set an alarm for 3pm: call the garage', 'call the garage', at(28, 15)],
    ['please set me an alarm at 15:00 to move the car', 'move the car', at(28, 15)],
    ['set my alarm for 7am', 'Alarm', at(29, 7)],
    ['set the alarm for 7am', 'Alarm', at(29, 7)],
    ['take the pills at 5pm with an alarm', 'take the pills', at(28, 17)],
    ['remind me to take the pills at 5pm with an alarm', 'take the pills', at(28, 17)],
    // The morning is what one is woken in.
    ['wake me at 6:30', 'Wake up', at(29, 6, 30)],
    ['wake me up tomorrow at 6 for the flight', 'the flight', at(29, 6)],
    ['tomorrow at 6 wake me up', 'Wake up', at(29, 6)],
    ['can you wake me up at 7 and water the ferns', 'water the ferns', at(29, 7)],
    ['wake me in 20 minutes', 'Wake up', NOW + 20 * MIN],
    ['明天7点叫我起床', '起床', at(29, 7)],
    ['7点叫醒我', '起床', at(29, 7)],
    ['闹钟 明天7点 吃药', '吃药', at(29, 7)],
  ])('%s', (line, title, when) => expect(alarm(line)).toEqual([title, when]))

  it('wakes from a nap in the afternoon it is asked for', () => {
    expect(reminderLine('wake me at 3', at(28, 14), TZ, null)?.remindAt).toBe(at(28, 15))
    expect(reminderLine('wake me at 3', at(28, 22), TZ, null)?.remindAt).toBe(at(29, 3))
  })

  it.each([
    'fix the alarm', 'alarm system quote', 'buy an alarm clock', 'alarm company at 3pm', 'call the alarm company at 3pm', 'alarm test at 5pm', 'alarm in the hall at 5pm', 'alarm 3000 installation',
    'set an alarm', 'set the alarm at 10pm', 'set the alarm at the office', 'test the fire alarm tomorrow', 'alarms review friday', 'alarm-system quote at 7pm', 'replace the smoke alarm with an alarm',
    'wake me when it is over', 'wake up at 6:30', 'wake Tom at 7', 'alarming news at 7', 'alarm', 'wake me', '闹钟坏了', '买个闹钟', 'remind me to call mom at 5pm',
  ])('is none of: %s', (line) => expect(alarm(line)).toBeNull())

  it('is a task whose reminder is one, and the box says so as it is typed', () => {
    const line = 'alarm every weekday at 7am to take the pills'
    const s = run(start(), { type: 'entry/capture', text: line })
    expect(s.entries[0]).toMatchObject({ title: 'take the pills', alarm: true, remindAt: at(29, 7), repeat: { every: 'week', n: 1, days: [1, 2, 3, 4, 5] } })
    expect(whenSaid(readLine(line, [], NOW, TZ), NOW, TZ)).toBe(', weekdays, alarm tomorrow 7 AM')
    expect(whenSaid(readLine('wake me at 6:30', [], NOW, TZ), NOW, TZ)).toBe(', alarm tomorrow 6:30 AM')
    expect(run(start(), { type: 'entry/capture', text: 'fix the alarm' }).entries[0]).not.toHaveProperty('alarm')
  })

  it('stays a task whatever the clerk makes of the line, since an event is no alarm', () => {
    const filing: Filing = { title: 'Take the pills', ledgerId: null, estimateMin: null, log: 'calendar', model: 'x', event: { start: at(28, 17), end: at(28, 18) } }
    const s = run(start(), { type: 'entry/capture', text: 'alarm at 5pm to take the pills', filing })
    expect([s.calendar.events.length, s.entries[0].title, s.entries[0].alarm, s.entries[0].remindAt]).toEqual([0, 'Take the pills', true, at(28, 17)])
    // Nor does the sweep of the tray make one of it.
    expect(run(s, { type: 'entry/toEvent', id: s.entries[0].id, start: at(28, 17), end: at(28, 18) }).entries).toHaveLength(1)
    expect(run(start(), { type: 'entry/capture', text: 'the dentist at 5pm', filing }).calendar.events).toHaveLength(1)
  })

  it('rings until it is answered, for that task alone', () => {
    let s = run(start(), { type: 'entry/capture', text: 'alarm at 5pm to take the pills' })
    s = run(s, { type: 'entry/capture', text: 'remind me to call mom at 5pm' })
    s = run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, morningMin: null } } })
    const rings = ringsOf(s, NOW, at(29, 12))
    expect(rings.filter((r) => r.title === 'call mom')).toHaveLength(1)
    const mine = rings.filter((r) => r.title === 'take the pills')
    expect(mine.map((r) => [r.at, !!r.first, r.alarm])).toEqual([[at(28, 17), false, true], [at(28, 17, 5), true, true], [at(28, 17, 10), true, true], [at(28, 17, 15), true, true]])
    expect([ringsAgain(s, mine[0]), ringsAgain(s, rings.find((r) => r.title === 'call mom')!)]).toEqual([true, false])
    s = run(s, { type: 'entry/update', id: mine[0].of!, patch: { heard: at(28, 17, 1) } }, at(28, 17, 1))
    expect(ringStands(s, mine[1])).toBe(false)
    // As often as is chosen for every reminder, where one is.
    s = run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, again: 15 } } })
    expect(ringsOf(run(s, { type: 'entry/update', id: mine[0].of!, patch: { remindAt: at(28, 18) } }), at(28, 17, 1), at(29, 12)).filter((r) => r.title === 'take the pills')[1].at).toBe(at(28, 18, 15))
  })

  it('goes by a due with a time as well, and means nothing without either', () => {
    let s = run(start(), { type: 'entry/capture', text: 'send the form by 5pm' })
    const id = s.entries[0].id
    s = run(s, { type: 'entry/update', id, patch: { alarm: true } })
    expect(ringsOf(s, NOW, at(28, 23))[0]).toMatchObject({ kind: 'due', at: at(28, 16, 30), alarm: true })
    expect(ringOfTask(s.entries[0], s, NOW)).toBe(at(28, 16, 30))
    // No word ahead of a due is wanted: then the alarm is as it is due.
    s = run(s, { type: 'settings/update', patch: { reminders: { ...s.settings.reminders, dueMin: null } } })
    expect(ringsOf(s, NOW, at(28, 23))[0]).toMatchObject({ kind: 'due', at: at(28, 17), says: 'Due now, 5 PM' })
    s = run(s, { type: 'entry/update', id, patch: { due: null } })
    expect(s.entries[0]).not.toHaveProperty('alarm')
    s = run(s, { type: 'entry/update', id, patch: { alarm: true } })
    expect(s.entries[0]).not.toHaveProperty('alarm')
    s = run(s, { type: 'entry/update', id, patch: { remindAt: at(28, 18), alarm: true } })
    expect(s.entries[0].alarm).toBe(true)
    expect(run(s, { type: 'entry/update', id, patch: { alarm: false } }).entries[0]).not.toHaveProperty('alarm')
    expect(run(s, { type: 'entry/update', id, patch: { remindAt: null } }).entries[0]).not.toHaveProperty('alarm')
  })

  it('goes with a copy and with the next one of a task that comes back', () => {
    let s = run(start(), { type: 'entry/capture', text: 'alarm every day at 5pm to take the pills' })
    const { id } = s.entries[0]
    expect(run(s, { type: 'entry/duplicate', id }).entries[1].alarm).toBe(true)
    // What has rung has rung, and a copy with no time left to ring at is no alarm.
    const once = run(start(), { type: 'entry/capture', text: 'alarm at 5pm to take the pills' })
    expect(run(once, { type: 'entry/duplicate', id: once.entries[0].id }, at(28, 18)).entries[1]).not.toHaveProperty('alarm')
    s = run(s, { type: 'entry/complete', id }, at(28, 17, 2))
    expect(s.entries.find((e) => e.id === againId(id, '2026-12-29'))).toMatchObject({ alarm: true, remindAt: at(29, 17) })
  })

  it('comes through a merge from whichever copy it was set on', () => {
    const was = run(start(), { type: 'entry/capture', text: 'remind me to take the pills at 5pm' })
    const id = was.entries[0].id
    const mine = run(was, { type: 'entry/update', id, patch: { alarm: true } })
    const theirs = run(was, { type: 'entry/note', id, text: 'with water' })
    expect(mergeStates(mine, theirs, NOW, 'mac', baseOf(was)).entries[0]).toMatchObject({ alarm: true, notes: 'with water' })
    // Taken off here since, it stays off.
    expect(mergeStates(run(mine, { type: 'entry/update', id, patch: { alarm: false } }), run(mine, { type: 'entry/note', id, text: 'x' }), NOW, 'mac', baseOf(mine)).entries[0].alarm).toBeUndefined()
  })
})
