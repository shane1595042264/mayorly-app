import { expect, it } from 'vitest'
import { emptyState, LEDGER_CAP } from '../../core/index'
import { blankRow, planOf, read } from './index'
import { APPS, signIns, together } from './apps'
import { signInUrl, ticket } from './claim'
import { things } from './local/things'
import { plist } from './local/plist'
import { ticktick } from './local/ticktick'
import { microsoft } from './local/microsoft'
import { obsidian } from './local/obsidian'

const here = { today: '2026-12-28', tz: 'UTC' }
const json = (data: unknown) => read(JSON.stringify(data), 'tasks.json', here).rows

it('lists all ways once and prepares a private claim verifier', async () => {
  expect(new Set(APPS.map((a) => a.id)).size).toBe(21)
  expect(signIns).toEqual(['todoist', 'ticktick', 'microsoft', 'google'])
  expect(APPS.every((a) => a.id === 'anydo' || a.file?.page.startsWith('https://') && a.file.steps.length)).toBe(true)
  expect(together(['Things', 'Reminders'])).toBe('Things and Reminders')
  const t = await ticket()
  expect(t.verifier).not.toBe(t.challenge)
  expect(t.challenge).toHaveLength(43)
  for (const back of [12345, 'app', 'page'] as const) {
    expect(signInUrl('https://api.test', 'todoist', t.challenge, back)).toBe('https://api.test/movein/todoist/start?c=' + t.challenge + '&back=' + back)
  }
})

it('reads a binary plist and rejects broken references', () => {
  // A dictionary with one entry, fu = 16.
  const body = Uint8Array.from([98,112,108,105,115,116,48,48, 0xd1,1,2, 0x52,102,117, 0x10,16, 8,11,14, ...new Array(32).fill(0)])
  body[25] = body[26] = 1
  body[34] = 3
  body[50] = 16
  expect(plist(body)).toEqual({ fu: 16 })
  body[10] = 0
  expect(plist(body)).toEqual({})
})

it('resolves a Things heading and inherits a template only once', () => {
  const start = (2026 << 16) + (12 << 12) + (30 << 7)
  const rule = '<plist><dict><key>fu</key><integer>256</integer><key>of</key><array><dict><key>wd</key><integer>3</integer></dict></array><key>ed</key><date>4001-01-01</date></dict></plist>'
  const template = { uuid: 'r', title: 'Water', rt1_recurrenceRule: rule, rt1_nextInstanceStartDate: start }
  const t = { uuid: 't', title: 'Water the plants', heading: 'h', startDate: start, reminderTime: 9 << 26, rt1_repeatingTemplate: 'r' }
  const got = things({ TMTask: [template, t, { uuid: 'h', title: 'Beds', type: 2, project: 'p' }, { uuid: 'p', type: 1, title: 'Garden', area: 'a' }, { title: 'Skip', status: 2 }],
    TMArea: [{ uuid: 'a', title: 'Home' }], TMTag: [{ uuid: 'g', title: 'green' }], TMTaskTag: [{ tasks: 't', tags: 'g' }],
    TMChecklistItem: [{ task: 't', title: 'Ferns', status: 3 }] }, here)
  expect(got.rows).toMatchObject([{ group: 'Garden', area: 'Home', section: 'Beds', tags: ['green'], checklist: [{ done: true }], remindAt: { day: '2026-12-30', min: 540 }, repeat: { as: { days: [3] } } }])
  expect(things({ TMTask: [template] }, here).rows[0].notBefore?.day).toBe('2026-12-30')
  expect(things({}, here).problem).toBeTruthy()
})

it('uses an area as a ledger only when the shelf is short', () => {
  const rows = Array.from({ length: LEDGER_CAP + 1 }, (_, i) => ({ ...blankRow('Water ' + i), group: 'Garden ' + i, area: 'Home' }))
  expect(planOf(emptyState(), { kind: 'things', rows }, {}, 0).groups.map((g) => g.name)).toEqual(['Home'])
  expect(planOf(emptyState(), { kind: 'things', rows: rows.slice(0, 2) }, {}, 0).groups).toHaveLength(2)
})

it('reads desktop TickTick steps, alarms, tags and repeats', () => {
  const got = ticktick({ TaskModel: [{ id: 't', title: 'Water', startDate: '2026-12-30 12:00:00', repeatFlag: 'RRULE:FREQ=DAILY', priority: 5, tag: '["home"]' },
    { title: 'Ignore', kind: 'NOTE' }, { title: 'Ignore', status: -1 }], TaskReminderModel: [{ taskserverid: 't', trigger: 'TRIGGER:-PT30M' }],
    TaskDetailItemModel: [{ TaskServerId: 't', title: 'Plants', status: 2 }] }, here)
  expect(got.rows).toMatchObject([{ priority: 'high', tags: ['home'], remindAt: { min: 690 }, repeat: { as: { every: 'day' } }, checklist: [{ text: 'Plants', done: true }] }])
})

it('reads To Do HTML, steps and completion without disabled alarms', () => {
  const got = microsoft({ tasks: [{ local_id: 1, task_folder_local_id: 2, subject: 'Water', body_content: '<p>Ferns &amp; lilies</p>', is_reminder_on: 0, reminder_datetime: '2026-12-29', completed: 1, recurrence_type: 'daily' }],
    task_folders: [{ local_id: 2, name: 'Home' }], steps: [{ task_local_id: 1, subject: 'Ferns' }, { task_local_id: 1, deleted: true }] }, here)
  expect(got.rows).toMatchObject([{ group: 'Home', notes: 'Ferns & lilies', done: true, repeat: { as: { every: 'day' } }, checklist: [{ text: 'Ferns' }] }])
  expect(got.rows[0].remindAt).toBeFalsy()
})

it('reads Obsidian Tasks and Dataview without turning prose into tasks', () => {
  const got = obsidian('My vault', 'Home/Plants.md', 'A note\n- [ ] Water #green 📅 2026-12-30 ⏫ 🔁 every week\n  - [x] Ferns\n- [-] Pot [priority:: low] [created:: 2026-12-28]\n- [x] Send [completion:: 2026-12-29] [due:: 2026-12-30]', here)
  expect(got.rows).toMatchObject([{ title: 'Water', group: 'Home', section: 'Plants', due: { day: '2026-12-30' }, priority: 'high', tags: ['green'], checklist: [{ done: true }], link: 'obsidian://open?vault=My%20vault&file=Home%2FPlants.md' },
    { title: 'Pot', done: true, priority: 'low', createdAt: { day: '2026-12-28' } }, { doneAt: { day: '2026-12-29' }, due: { day: '2026-12-30' } }])
})

it('reads all four handoffs, including nested projects, Markdown and task comments', () => {
  expect(json({ from: 'todoist', projects: [{ id: 1, name: 'Home' }, { id: 2, parent_id: 1, name: 'Garden' }], sections: [{ id: 3, name: 'Beds' }],
    items: [{ id: 4, project_id: 2, section_id: 3, content: '**Water**', priority: 4, duration: { amount: 30, unit: 'minute' }, due: { date: '2026-12-30', is_recurring: true, string: 'every day' } }, { parent_id: 4, content: 'Ferns' }],
    notes: [{ item_id: 4, content: 'Morning' }] })).toMatchObject([{ title: 'Water', notes: 'Morning', priority: 'high', group: 'Home', section: 'Garden / Beds', checklist: [{ text: 'Ferns' }], estimateMin: 30, repeat: { as: { every: 'day' } } }])
  expect(json({ from: 'google', lists: [{ title: 'Home', items: [{ title: 'Water' }] }] })[0].group).toBe('Home')
  expect(json({ from: 'ticktick', projects: [{ project: { id: '1', name: 'Work' }, tasks: [{ title: 'Send the invoice', items: [{ title: 'Check' }] }] }] })[0].checklist[0].text).toBe('Check')
  expect(json({ from: 'microsoft', lists: [{ id: 1, displayName: 'Home', tasks: [{ title: 'Water', checklistItems: [{ displayName: 'Ferns' }] }] }] })[0].group).toBe('Home')
})

it('keeps the bounds and completion condition of rules that cannot run forever', () => {
  const start = (2026 << 16) + (12 << 12) + (30 << 7)
  const got = things({ TMTask: [
    { title: 'Water', rt1_nextInstanceStartDate: start, rt1_recurrenceRule: { fu: 16, fa: 3, tp: 1 } },
    { title: 'Send', rt1_nextInstanceStartDate: start, rt1_recurrenceRule: { fu: 8, of: [{ dy: -1 }], ed: '2027-01-31' } },
  ] }, here)
  expect(got.rows[0].repeat).toMatchObject({ words: expect.stringContaining('after completion'), as: null })
  expect(got.rows[1].repeat).toMatchObject({ words: expect.stringContaining('until 2027-01-31'), as: null })
})

it('anchors root tasks to the vault and ignores fenced examples', () => {
  const got = obsidian('Home', 'List.md', '~~~\n- [ ] Sample\n~~~\n- [ ] Water [start:: 2026-12-30] [repeat:: every day] 🔽', here)
  expect(got.rows).toMatchObject([{ title: 'Water', group: 'Home', notBefore: { day: '2026-12-30' }, repeat: { as: { every: 'day' } }, priority: 'low' }])
})

it('offers a local TickTick read only for Windows and Linux', () => {
  expect(APPS.find((a) => a.id === 'ticktick')).toMatchObject({ here: ['win32', 'linux'], signIn: 'ticktick' })
})

it('keeps Things Someday apart from actual tags', () => {
  const got = things({ TMTask: [{ uuid: 'a', title: 'Water the plants', start: 2 }] }, here)
  expect(got.rows[0]).toMatchObject({ someday: true, tags: [] })
})

it.each(['first', 'second', 'third', 'fourth', 'last'])('keeps the %s Monday of the month and accepts mixed case completion', (index) => {
  const task = { title: 'Water the plants', status: 'CoMpleTed', recurrence: { pattern: { type: 'relativeMonthly', index, daysOfWeek: ['monday'] } } }
  expect(json({ from: 'microsoft', lists: [{ id: 'one', tasks: [task] }] })[0]).toMatchObject({
    repeat: { words: 'every month on the ' + index + ' Monday', as: null }, done: true,
  })
})
