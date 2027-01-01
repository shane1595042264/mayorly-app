import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, reduce, sampleState, type MayorlyState } from '../core/index'
import { instructContext, looksLikeInstruction, normaliseKey, orderWay, parseInstruction, permit, resolveInstruction } from './instruct'
import { recipeRunsOn } from './windows'

const now = Date.parse('2026-11-17T20:00:00Z')
let n = 0
const ctx = { now, newId: () => `id${++n}`, random: () => 0.5, device: 'here' }
const base = (): MayorlyState => {
  let s = sampleState(now, ctx.newId)
  s = reduce(s, { type: 'settings/update', patch: { calendar: { ...s.settings.calendar, tz: 'America/Chicago' } } }, ctx).state
  return s
}
const apply = (s: MayorlyState, actions: unknown[]) => actions.reduce<MayorlyState>((st, a) => reduce(st, a as never, ctx).state, s)

describe('an instruction', () => {
  it('is told apart from a task by its first words, or by a leading !', () => {
    expect(looksLikeInstruction('set work schedule to workdays 7am to 4pm')).toBe(true)
    expect(looksLikeInstruction('auto create task everyday PRO: REPORT {date}')).toBe(true)
    expect(looksLikeInstruction('in the future i want to press alt+H to create a task')).toBe(true)
    expect(looksLikeInstruction('! file taxes reminder rule')).toBe(true)
    expect(looksLikeInstruction('legal: reply to the landlord ~20')).toBe(false)
    expect(looksLikeInstruction('reply to the landlord')).toBe(false)
    // A bare verb is a task: these went to the clerk, and Find could neither start nor add them.
    for (const task of ['make an app for twitch chat overlay', 'switch phone plans', 'change the oil', 'set up the new monitor', 'block the drain before painting', 'block 3 of the quilt', 'unblock the sink', 'i work on the boat', 'stop planning the party by mail', "don't plan the menu yet", 'no more sugar', 'daily standup notes', 'block out the garage', 'every day is leg day video', 'turn in the essay']) {
      expect(looksLikeInstruction(task), task).toBe(false)
    }
    for (const order of ['set my work hours to 9 to 5', 'change sessions to 45 minutes', 'make a shortcut alt+H for a 16 tomato task', 'every workday create PRO: REPORT {date}', 'automatically create a task every morning', 'take friday off', 'switch my work schedule to 8 to 4', 'block my work hours', 'block 9am to 6pm on weekdays', 'block off 8:30-4 monday to friday', 'i work 9 to 5', 'I work from 7am until 3:30pm on tuesdays', 'no more blocked hours', 'unblock my hours', "don't schedule anything while i'm at work", 'stop planning tasks during work']) {
      expect(looksLikeInstruction(order), order).toBe(true)
    }
  })

  it('is told the dates of the days ahead', () => {
    const says = instructContext(base(), now)
    expect(says).toContain('Today: Tue 2026-11-17, 14:00')
    expect(says).toContain('The days ahead: Wed 2026-11-18, Thu 2026-11-19, Fri 2026-11-20')
    expect(says).toContain('Tue 2026-12-01.')
  })

  it('blocks the hours of a job, with an undo that puts the old ones back', () => {
    const s = base()
    const legal = s.ledgers[0]
    const plan = resolveInstruction(parseInstruction(`{"kind":"ops","say":"work set","ops":[{"op":"work","days":[1,2,3,4,5],"start":"07:00","end":"16:00","ledgers":["${legal.code}"]}]}`)!, s, now, () => 'r1')
    expect(plan.kind).toBe('steps')
    expect(plan.steps[0]).toMatchObject({ scope: 'settings', says: 'Blocked Monday to Friday, 7 AM to 4 PM' })
    const after = apply(s, plan.steps[0].actions)
    expect(after.settings.calendar.work.hours[1]).toEqual([{ start: 420, end: 960 }])
    expect(after.settings.calendar.work.hours[0]).toEqual([])
    expect(after.settings.calendar.work.ledgerIds).toEqual([legal.id])
    const back = apply(after, plan.steps[0].undo)
    expect(back.settings.calendar.work).toEqual(s.settings.calendar.work)
    expect(back.settings.calendar.hours).toEqual(s.settings.calendar.hours)
    // What becomes of the tasks of the job, only where the line says it.
    const way = (tasks: unknown) => resolveInstruction({ kind: 'ops', ops: [{ op: 'work', days: [1], start: '09:00', end: '17:00', tasks, ledgers: [legal.code] }] }, s, now, () => 'r1').steps[0]
    expect(way('inside').says).toBe(`Blocked Mon, 9 AM to 5 PM; only tasks of ${legal.code} are planned in them`)
    expect(way('off').says).toBe(`Blocked Mon, 9 AM to 5 PM; ${legal.code} left off the plan`)
    expect(apply(s, way('off').actions).settings.calendar.work.tasks).toBe('off')
    expect(apply(s, way('whatever').actions).settings.calendar.work.tasks).toBe('around')
  })

  it('makes a daily recipe and a key recipe, and says when the key is already taken', () => {
    const s = base()
    const ids = ['r1', 'r2']
    const plan = resolveInstruction({ kind: 'ops', ops: [
      { op: 'recipe', name: 'REPORT every workday', when: { kind: 'daily', days: 'workdays', at: '06:00', holidays: false }, line: 'PRO: REPORT {date}', estimateMin: null, start: false },
      { op: 'recipe', name: 'REPORT on a key', when: { kind: 'key', key: 'alt+h' }, line: 'PRO: REPORT {date}', estimateMin: 400 },
    ] }, s, now, () => ids.shift()!)
    expect(plan.steps.map((x) => x.scope)).toEqual(['recipes', 'recipes'])
    expect(plan.steps[0].says).toBe('Every workday, not on holidays, at 6 AM: add "PRO: REPORT {date}"')
    expect(plan.steps[1].says).toContain('Alt+H is Hide the tomato on this computer now')
    expect(plan.steps[1].actions[0]).toMatchObject({ type: 'recipe/add', recipe: { id: 'r2', when: { kind: 'key', key: 'Alt+H' }, start: true, estimateMin: 400 } })
    const after = apply(s, plan.steps.flatMap((x) => x.actions))
    expect(after.recipes.map((r) => r.id)).toEqual(['r1', 'r2'])
    expect(apply(after, plan.steps.flatMap((x) => x.undo)).recipes).toEqual([])
  })

  it('is a task when the clerk says so, a calendar request goes on, and nonsense is refused', () => {
    const s = base()
    expect(resolveInstruction({ kind: 'task', ops: [] }, s, now, () => 'x').kind).toBe('task')
    const cal = resolveInstruction({ kind: 'ops', ops: [{ op: 'calendar', ask: 'block friday afternoon for dance' }] }, s, now, () => 'x')
    expect(cal).toMatchObject({ kind: 'steps', calendarAsk: 'block friday afternoon for dance', steps: [] })
    const bad = resolveInstruction({ kind: 'ops', ops: [{ op: 'work', days: [], start: '9', end: 'x' }, { op: 'launch' }] }, s, now, () => 'x')
    expect(bad).toMatchObject({ kind: 'none', refused: ['blocked hours I could not read'] })
  })

  it('no hours are blocked any more when the clerk hears so, and nothing is lost of what was', () => {
    let s = apply(base(), resolveInstruction({ kind: 'ops', ops: [{ op: 'work', days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }] }, base(), now, () => 'x').steps[0].actions)
    const plan = resolveInstruction({ kind: 'ops', ops: [{ op: 'work', days: [] }] }, s, now, () => 'x')
    expect(plan.steps.map((x) => x.says)).toEqual(['No hours blocked any more'])
    const was = s.settings.calendar.work
    s = apply(s, plan.steps[0].actions)
    expect(s.settings.calendar.work.hours.flat()).toEqual([])
    expect(apply(s, plan.steps[0].undo).settings.calendar.work).toEqual(was)
  })

  it('a Saturday worked is blocked by the usual hours and said with them, and undone it is free again', () => {
    let s = apply(base(), resolveInstruction({ kind: 'ops', ops: [{ op: 'work', days: [1, 2, 3, 4, 5], start: '09:00', end: '18:00' }] }, base(), now, () => 'x').steps[0].actions)
    const saturday = (off: boolean) => resolveInstruction({ kind: 'ops', ops: [{ op: 'dayOff', date: '2026-11-21', off }] }, s, now, () => 'x')
    const plan = saturday(false)
    expect(plan.steps[0].says).toBe('Blocked on Saturday, 9 AM to 6 PM')
    expect(plan.steps[0].undo).toEqual([{ type: 'calendar/work-day', day: '2026-11-21', off: true }])
    expect(saturday(true).steps[0]).toMatchObject({ says: 'A day off: nothing blocked on Saturday', undo: [{ off: true }] })
    // A day of the week's own goes back to its hours, and tomorrow is said so.
    expect(resolveInstruction({ kind: 'ops', ops: [{ op: 'dayOff', date: '2026-11-18', off: true }] }, s, now, () => 'x').steps[0]).toMatchObject({ says: 'A day off: nothing blocked tomorrow', undo: [{ off: false }] })
    s = base()
    s.settings.calendar.work.hours = Array.from({ length: 7 }, () => [])
    expect(saturday(false)).toMatchObject({ kind: 'none', refused: ['a work day on Saturday: no hours are blocked in your week yet'] })
  })

  it('is done, asked about or refused by its kind, as the permissions say', () => {
    const s = base()
    const plan = resolveInstruction({ kind: 'ops', ops: [{ op: 'dayOff', date: '2026-11-20', off: true }, { op: 'recipe', when: { kind: 'key', key: 'Alt+J' }, line: 'x' }] }, s, now, () => 'r')
    expect(permit(plan, { settings: 'auto', recipes: 'ask' }).steps.map((x) => x.status)).toEqual(['done', 'ask'])
    expect(permit(plan, { settings: 'never', recipes: 'auto' }).steps.map((x) => x.status)).toEqual(['never', 'done'])
  })

  it('reads keys as Electron writes them', () => {
    expect(normaliseKey('alt+h')).toBe('Alt+H')
    expect(normaliseKey('Option+Shift+7')).toBe('Alt+Shift+7')
    expect(normaliseKey('⌥H')).toBe('Alt+H')
    expect(normaliseKey('H')).toBeNull()
    expect(normaliseKey('Alt+F12')).toBeNull()
  })
})

describe('which way a line goes', () => {
  const HERE = { mac: true, app: true }
  /** An account with things of these names in it, so that a line about one of them is as likely as it gets. */
  const full = (): MayorlyState => {
    let s = base()
    for (const text of ['call the dentist', 'water the ferns', 'finish the tax report', 'clean the garage', 'book the ferry', 'fix the kitchen tap']) s = reduce(s, { type: 'entry/capture', text }, ctx).state
    s = reduce(s, { type: 'leisure/add', title: 'Chess puzzles' } as never, ctx).state
    s = reduce(s, { type: 'chore/add', title: 'Dishes' } as never, ctx).state
    return reduce(s, { type: 'calendar/event-add', title: 'Swimming lesson', start: now + 3600_000, end: now + 7200_000 }, ctx).state
  }
  /** Things to do, half of them as near to an order as a thing to do gets. */
  const TASKS = `turn off the water main
turn off the heating before the trip
turn off the oven light
turn on the porch light at dusk
turn off the computer at the office
turn off the phone for the exam
turn off the microphone in the hall
turn off the screen in the lobby
turn off the laptop
turn off the speakers in the garage
turn on the sprinklers
turn on the printer
turn off notifications on the work phone
turn off sounds in the kids game
switch off the pool pump
switch on the boiler
switch phone plans
switch banks
switch off the freezer to defrost it
enable two factor for the bank
disable the old router
disable the car alarm
mute the group chat
unmute the tv
set the alarm for 6
set the table
set the oven to 200
set the timer on the washing machine
set up the new monitor
set the thermostat to 20
set a budget for the trip
set the clocks back
make 45 cupcakes
make a dentist appointment
water the plants
make dinner for 6
make an app for twitch chat overlay
make the garden bigger
make the shelf 60 cm
make the table 120 long
make a list of guests
make the presentation 20 minutes
make the speech 5 minutes
make the hem 3
change the oil
change the sheets
change the tyres to winter ones
change the lock
change the bulb in the hall
change the cat litter
change the filter every 3 months
delete old photos
delete the old event photos
delete the task app from the ipad
delete the spam folder
delete the couch listing
delete the dentist contact
remove the stain from the rug
remove the old wallpaper
remove the task bar clock
rename the photos from the trip
rename the wifi
move the couch
move the couch to the wall
move the garage boxes to the attic
move the standing desk
move the car before 8
move the plants inside
move money to savings
reschedule the plumber
reschedule the dentist
postpone the delivery
push the update to the team
push the bike to the shop
put off the oil change
put the bins out
put the kids to bed
put the ferns outside
clear the driveway
clear the gutters
clear the event space
clear the garage shelf
finish the tax report
finish the report for the tax office
finish the chores before noon
finish the ferns
finish the task sheet for class
complete the entry form
complete the survey
complete the event registration
complete the chore chart
mark the trail
mark the exam papers
mark the exits for the event
tick off the packing list
check off the inventory
start the dishwasher
start the car once a week
start the essay
start the event planning
start a ledger for the club
pause the gym membership
pause the newspaper
resume the piano lessons
resume writing
focus 45
focus on the essay
break the news to dana
break down the boxes
take a break from sugar
rest the dough 30 min
skip the ads course
stop the paper delivery
stop by the bakery
what to buy for the party
how to fix the tap
how many chairs do we need
who is coming to dinner
when is the ferry
remind dana about the keys
remind me to call the dentist
add a shelf in the hall
add salt to the list
add dana to the group
start working out
stop working weekends
end the lease
end the sitting arrangement with dana
stand down the volunteers
start the flow test in the lab
go down the list of donors
plan the week with dana
plan the day trip
close the day camp books
open the settings of the camera
open an account at the bank
show dana the garden
tell the landlord about the leak
tell dana the time
undo the knots
redo the tiles
sort the tray in the kitchen
sort the mail
empty the trash
empty the dishwasher
play chess with dana
listen to the lecture
sound check at 5
sounds for the play
eye exam
eye drops 3 times a day
buy a timer
timer for the eggs
fix the sound on the tv
gaming chair research
tips for the waiter
reminder letter to the tenants
voice lessons
voice memo to dana
calendar for grandma
work on the garden
work shoes
hours of the library
schedule a haircut
schedule the boiler check
session with the coach
rule out the leak
hotkeys cheat sheet for the course
recipe for the soup
recipes to try
day off card for dana
holiday cards
weekly report
every day carry bag
daily standup notes
turn in the essay
turn the mattress
turn on the charm video edit
make my mum a card
make my bike 5 kg lighter
set my watch
set my watch to 24 hour time
change my address at the bank
change my password for the shop
delete my old account at the shop
delete my browser history
clear my throat clinic bill
clear my desk
move my dentist closer to home
move my savings
turn off the eye doctor reminder calls
switch the lamp off
turn the heating off
turn off the timer on the oven
turn off work email on friday
turn on the game console for the kids
set the break room table
make the break room 20 percent bigger
make my rest day 1 hour longer
change the long table for 2 short ones
make the tomato sauce
make tomatoes 3 ways
change the tomato plants
make blocks for the kids
put the voice recorder away
start the new task board
delete the task list from the wall
finish the couch
move the couch item by item
pause the recipe box subscription
rename the recipe folder
clear the ledger of last year with the bank
remove the event tent
complete the superset at the gym`.split('\n')
  it('a thing to do is one, as often as before', () => {
    const s = full()
    expect(TASKS.length).toBeGreaterThan(160)
    // Whatever was taken for an instruction before is all that is now; none of these is.
    expect(TASKS.filter((x) => looksLikeInstruction(x))).toEqual([])
    expect(TASKS.filter((x) => orderWay(x, s, HERE, true))).toEqual([])
    expect(TASKS.filter((x) => orderWay(x, s, { mac: false, app: false }, true))).toEqual([])
  })
  it('a setting said by its name needs nobody to read it', () => {
    const s = full()
    for (const [line, path, value] of [
      ['turn off the sounds', 'sound', false], ['turn sound off', 'sound', false], ['Turn on sound cues', 'sound', true], ['disable sounds', 'sound', false],
      ['make my blocks 45 minutes', 'focusMin', 45], ['set focus length to 50', 'focusMin', 50], ['make my focus blocks 45 min long', 'focusMin', 45], ['set my rests to 10 minutes', 'shortRestMin', 10], ['make the long rest 20 minutes', 'longRestMin', 20],
      ['turn on gaming mode', 'gaming', true], ['turn off eye breaks', 'eyes.on', false], ['turn off voice', 'voice.on', false], ['turn off reminders', 'reminders.on', false], ['set pet size to 120%', 'hudScale', 120], ['turn off us holidays off', 'calendar.work.usHolidays', false],
    ] as const) {
      for (const ai of [true, false]) expect([line, orderWay(line, s, HERE, ai)]).toEqual([line, { way: 'set', path, value }])
    }
    expect(orderWay('make my blocks 900 minutes', s, HERE, true)).toBeNull()
    // What this computer has not is no setting of it.
    expect(orderWay('turn off voice', s, { mac: false, app: false }, false)).toBeNull()
  })
  it('what the clerk knows goes to the clerk, and all else that is said to Mayorly the other way', () => {
    const s = full()
    for (const line of ['set my work hours to 9 to 5', 'take friday off', 'change sessions to 45 minutes', 'every workday create PRO: REPORT {date}', '! make a shortcut alt+H for a task']) expect([line, orderWay(line, s, HERE, true)]).toEqual([line, { way: 'clerk' }])
    for (const line of ['delete the dentist task', 'move the dentist task to friday', 'rename the garage task to clean the shed', 'mark the tax report task as done', 'put the kitchen tap task off until monday', 'remove the dishes chore', 'move the swimming event to 5 pm', 'delete the chess couch item', 'rename the dance ledger to moves', '! how many coins do i have', 'do: switch to the ferns']) expect([line, orderWay(line, s, HERE, true)]).toEqual([line, { way: 'tell' }])
    // By a name nothing here has, it is something to do.
    expect(orderWay('delete the plumber task', s, HERE, true)).toBeNull()
    // Nobody there to read it: a task, as ever.
    expect(['delete the dentist task', 'take friday off', '! how many coins do i have'].map((x) => orderWay(x, s, HERE, false))).toEqual([null, null, null])
  })
  it('sets it as the permissions say, with the way back', () => {
    const s = base()
    const way = orderWay('make my blocks 45 minutes', s, HERE, false) as { way: 'set'; path: string; value: number }
    const plan = resolveInstruction({ kind: 'ops', ops: [{ op: 'set', path: way.path, value: way.value }] }, s, now, () => 'x', HERE)
    expect(plan).toMatchObject({ kind: 'steps', steps: [{ scope: 'settings', says: 'Focus length: 45 min' }] })
    expect(permit(plan, { settings: 'never', recipes: 'auto' }).steps[0].status).toBe('never')
    const set = apply(s, plan.steps[0].actions)
    expect(set.settings.focusMin).toBe(45)
    expect(apply(set, plan.steps[0].undo).settings.focusMin).toBe(DEFAULT_SETTINGS.focusMin)
    expect(resolveInstruction({ kind: 'ops', ops: [{ op: 'set', path: 'constructor', value: true }, { op: 'set', path: 'focusMin', value: 'x' }] }, s, now, () => 'x').kind).toBe('none')
  })
  it('hands on what the clerk has no way to do, beside what it did', () => {
    const plan = resolveInstruction({ kind: 'ops', ops: [{ op: 'dayOff', date: '2026-11-20', off: true }, { op: 'other', ask: 'turn off the sounds' }] }, base(), now, () => 'x')
    expect([plan.kind, plan.steps.length, plan.rest]).toEqual(['steps', 1, 'turn off the sounds'])
    expect(resolveInstruction({ kind: 'ops', ops: [{ op: 'other', ask: 'delete the dentist task' }] }, base(), now, () => 'x')).toMatchObject({ kind: 'none', rest: 'delete the dentist task' })
  })
})

describe('a recipe', () => {
  it('makes its entry once a day, with the month and day, and the year only when the title is taken', () => {
    let s = base()
    s = reduce(s, { type: 'ledger/create', name: 'Professional', code: 'PRO', criterion: 'work' } as never, ctx).state
    s = reduce(s, { type: 'recipe/add', recipe: { id: 'cw', name: 'REPORT', when: { kind: 'daily', days: 'workdays', at: 360, holidays: false }, line: 'PRO: REPORT {date}', estimateMin: 480, start: false, enabled: true, createdAt: now } }, ctx).state
    s = reduce(s, { type: 'recipe/run', id: 'cw', day: '2026-11-17' }, ctx).state
    s = reduce(s, { type: 'recipe/run', id: 'cw', day: '2026-11-17' }, ctx).state
    const made = s.entries.filter((e) => e.id === 'recipe:cw:2026-11-17')
    expect(made).toHaveLength(1)
    expect(made[0]).toMatchObject({ title: 'REPORT 11/17', estimateMin: 480, ledgerId: s.ledgers.find((l) => l.code === 'PRO')!.id })
    // A year later the same month and day is taken: the year is added.
    s = reduce(s, { type: 'recipe/run', id: 'cw', day: '2027-11-17' }, ctx).state
    expect(s.entries.find((e) => e.id === 'recipe:cw:2027-11-17')?.title).toBe('REPORT 11/17/2027')
    // Deleted that day: it stays deleted.
    s = reduce(s, { type: 'entry/delete', id: 'recipe:cw:2026-11-17' }, ctx).state
    s = reduce(s, { type: 'recipe/run', id: 'cw', day: '2026-11-17' }, ctx).state
    expect(s.entries.some((e) => e.id === 'recipe:cw:2026-11-17')).toBe(false)
  })

  it('on a key, puts the entry on the desk', () => {
    let s = base()
    s = reduce(s, { type: 'recipe/add', recipe: { id: 'k', name: 'key', when: { kind: 'key', key: 'Alt+J' }, line: 'standup {date}', estimateMin: null, start: true, enabled: true, createdAt: now } }, ctx).state
    s = reduce(s, { type: 'recipe/run', id: 'k', day: '2026-11-17', start: true }, ctx).state
    expect(s.desk.block?.entryId).toBe('recipe:k:2026-11-17')
    expect(s.entries.find((e) => e.id === 'recipe:k:2026-11-17')?.title).toBe('standup 11/17')
  })

  it('runs on other days than every day, read by the words a person types', () => {
    const s = base()
    const ask = (when: unknown, more = {}) => resolveInstruction({ kind: 'ops', ops: [{ op: 'recipe', name: 'Ferns', when, line: 'Water the ferns', ...more }] }, s, now, () => 'r')
    const plan = ask({ kind: 'repeat', often: 'every friday', at: '08:00' }, { steps: ['Fill the can', ''], notes: ' The green one ' })
    expect(plan.steps[0].says).toBe('Every Friday at 8 AM: add "Water the ferns", with 1 step')
    const made = apply(s, plan.steps[0].actions).recipes[0]
    expect(made).toMatchObject({ when: { kind: 'repeat', repeat: { every: 'week', n: 1, days: [5] }, at: 480 }, notes: 'The green one', steps: ['Fill the can'], start: false })
    expect(ask({ kind: 'repeat', often: 'every month on the 1st' }).steps[0].says).toBe('Every month on the 1st at 6 AM: add "Water the ferns"')
    expect(ask({ kind: 'repeat', often: 'when it suits' }).refused).toEqual(['a recipe I could not read'])
  })

  it('refuses a recipe it could not run', () => {
    let s = base()
    s = reduce(s, { type: 'recipe/add', recipe: { id: 'b', name: '', when: { kind: 'key', key: 'H' }, line: 'x', estimateMin: null, start: true, enabled: true, createdAt: now } }, ctx).state
    s = reduce(s, { type: 'recipe/add', recipe: { id: 'c', name: '', when: { kind: 'daily', days: 'workdays', at: 360, holidays: false }, line: '   ', estimateMin: null, start: false, enabled: true, createdAt: now } }, ctx).state
    expect(s.recipes).toEqual([])
  })

  it('runs on workdays from the schedule, not on holidays unless kept', () => {
    const cal = { ...base().settings.calendar, work: { hours: [[], ...Array.from({ length: 5 }, () => [{ start: 420, end: 960 }]), []], tasks: 'around' as const, ledgerIds: [], usHolidays: true } }
    const thanksgiving = Date.parse('2026-11-26T18:00:00Z')
    const friday = Date.parse('2026-11-27T18:00:00Z')
    const saturday = Date.parse('2026-11-28T18:00:00Z')
    const when = { days: 'workdays' as const, holidays: false }
    expect(recipeRunsOn(cal, [], when, thanksgiving)).toBe(false)
    expect(recipeRunsOn(cal, [], when, friday)).toBe(true)
    expect(recipeRunsOn(cal, [], when, saturday)).toBe(false)
    expect(recipeRunsOn(cal, [{ day: '2026-11-27', off: true, at: 1 }], when, friday)).toBe(false)
    expect(recipeRunsOn(cal, [], { days: 'everyday', holidays: false }, saturday)).toBe(true)
  })
})


describe('a line with hours or days in it', () => {
  // Until 1 January 2027 each of these went to the clerk as an order about the blocked hours, and was no task.
  it.each([
    'block 2 to 4pm for the report', 'Block 2-4 for the essay', 'block off 9-10 for the dentist', 'Block from 1 to 3 tomorrow for the slides',
    'block off 12 to 1 for lunch', 'block 9 to 11 tomorrow for the dentist', 'block 10 to 11 for a call', 'block off 3-4pm for the school pickup',
    'block hours for the thesis', 'block the hours for the move', 'block my hours for moving house', 'block working hours for the presentation',
    'I work 9-5 on Saturday', 'I work 9 to 5 on the slides', "don't plan something on the 4th", "don't plan something expensive for dinner",
    "don't plan anything fancy for the party", "don't schedule anything with the plumber before the quote", 'never schedule work on the roof in rain',
    'never schedule work without checking the forecast', 'stop scheduling tasks by hand', 'stop scheduling tasks in a notebook',
    'no more working hours on my phone', 'unblock the drain',
  ])('%s is something to do', (line) => {
    expect(looksLikeInstruction(line)).toBe(false)
    expect(orderWay(line, base(), { mac: true, app: true }, true)).toBeNull()
  })

  it.each([
    'I work 9 to 5', 'I work 9 to 5 on weekdays', 'I work from 8am to 4pm on mondays', 'I work 9 to 6 every day', 'I work mon-fri 9-5', 'I work monday to friday 9 to 5',
    'block 9 to 5 on weekdays', 'block 10am to 6pm on weekdays', 'block off 7 to 3 monday to friday', 'block 9-5 mon-fri', 'block weekdays 9 to 5', 'block 8:30am to 4:30pm every weekday',
    'block 9 to 5 monday to friday for work', 'block my work hours', 'block my work hours 9 to 6 monday to friday', 'block office hours', 'unblock my work hours', 'no more blocked hours', 'no more working hours',
    "don't plan anything on Friday", "don't plan anything on the 4th", "don't plan anything next week", "don't plan things on saturday", "don't schedule me on sundays", "don't schedule anything before 7 am",
    'never schedule anything after 8 pm', "don't schedule anything between 12 and 2", 'never schedule me in the evenings', 'never plan anything on sundays', "don't schedule anything at work", "don't plan anything while I'm working",
    "don't plan anything in my work hours", 'stop planning my tasks during work', "stop planning stuff while i'm at work", "do not schedule anything while i'm at work",
  ])('%s is for Mayorly', (line) => {
    expect(looksLikeInstruction(line)).toBe(true)
    expect(orderWay(line, base(), { mac: true, app: true }, true)).toEqual({ way: 'clerk' })
  })

  it("is read with the apostrophe an iPhone's keyboard writes", () => {
    expect(looksLikeInstruction('Don\u2019t plan anything while I\u2019m at work')).toBe(true)
  })
})
