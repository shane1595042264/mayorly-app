import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../db.js', () => import('../test/db.js'))

const { pool } = await import('../db.js')
const { app } = await import('../app.js')
const { BASE, makeUser, signedIn } = await import('../test/flow.js')
const { Client, StreamableHTTPClientTransport } = await import('@modelcontextprotocol/client')
const { accountCopy, emptyState, reduce } = await import('./core.js')
const { hold } = await import('../live.js')
const vault = await import('../../../src/shared/ai/vault')
const { issueToken } = await import('../auth.js')
import type { Action } from './core.js'
type MayorlyState = ReturnType<typeof emptyState>

// Changing what is there, through a real MCP client and the real endpoint. Each test starts from
// the same document: a Mac with a focus block running.

/**
 * Every action the app has, and how an agent reaches it. An action added to the reducer does not
 * compile here until somebody says which tool carries it, or why none does.
 */
const REACHED: Record<Action['type'], string | { not: string }> = {
  'entry/capture': 'mayorly_capture', 'entry/fill': { not: "the AI clerk's own answer; an agent says each thing itself" }, 'entry/unfill': 'mayorly_update_entry', 'entry/add': 'mayorly_create_entry', 'entry/update': 'mayorly_update_entry', 'entry/note': 'mayorly_update_entry',
  'entry/subtask-add': 'mayorly_update_entry', 'entry/subtask-toggle': 'mayorly_update_entry', 'entry/subtask-delete': 'mayorly_update_entry', 'entry/subtask-edit': 'mayorly_update_entry', 'entry/next': 'mayorly_update_entry',
  'entry/say': { not: 'other people read it: what is said to them is the person\'s own to write' }, 'entry/unsay': { not: 'the same' },
  'entry/subtask-move': { not: 'checklist gives the whole list, in its order' }, 'entry/subtask-promote': { not: 'mayorly_create_entry, and remove_checklist' }, 'entry/duplicate': { not: 'mayorly_create_entry with the same fields' },
  'entry/cue-add': 'mayorly_update_entry', 'entry/cue-delete': 'mayorly_update_entry', 'entry/cue-edit': { not: 'switch_rules rewrites the list' }, 'entry/watch': 'mayorly_update_entry', 'entry/move': 'mayorly_update_entry',
  'task/file-add': { not: 'its bytes are on the device it was added on; an agent reads its name' }, 'task/file-remove': { not: 'only somebody who can see it says what goes' }, 'task/file-rename': { not: 'only somebody who can see it says what it is' },
  'entry/batch': { not: 'an agent does it entry by entry' }, 'entry/import': { not: 'a file somebody has on their computer' },
  'entry/complete': 'mayorly_clear_entry', 'entry/delete': 'mayorly_delete_entry', 'entry/reopen': 'mayorly_restore_entry', 'entry/skip': 'mayorly_update_entry', 'entry/restore': 'mayorly_restore_entry', 'entry/toLeisure': 'mayorly_move_to_couch', 'entry/toChore': 'mayorly_chore', 'chore/toEntry': 'mayorly_chore', 'entry/toEvent': { not: 'the clerk reads a tray line as an event; mayorly_add_event adds one' },
  'entry/file': { not: "the clerk's own filing" }, 'entry/confirm': { not: 'setting the same ledger settles it' }, 'rule/explain': { not: 'an answer to the clerk; mayorly_house_rule says the rule' },
  'trash/drop': 'mayorly_empty_trash', 'trash/empty': 'mayorly_empty_trash',
  'rule/add': 'mayorly_house_rule', 'rule/update': 'mayorly_house_rule', 'rule/delete': 'mayorly_house_rule',
  'chore/add': 'mayorly_chore', 'chore/update': 'mayorly_chore', 'chore/remove': 'mayorly_chore', 'chore/restore': { not: 'an undo in Settings; an agent adds it again' }, 'chore/done': 'mayorly_chore',
  'chore/another': { not: 'answers the rest on the screen that shows it' }, 'chore/later': { not: 'answers the rest on the screen that shows it' },
  'recipe/add': 'mayorly_recipe', 'recipe/update': 'mayorly_recipe', 'recipe/remove': 'mayorly_recipe', 'recipe/run': 'mayorly_recipe',
  'calendar/event-add': 'mayorly_add_event', 'calendar/event-update': 'mayorly_update_event', 'calendar/event-delete': 'mayorly_delete_event', 'calendar/event-put': { not: 'an undo puts an event back as it was; an agent changes it' }, 'calendar/work-day': 'mayorly_set_work_day', 'calendar/pin': { not: 'mayorly_add_event with entry_id is a pin' },
  'calendar/feed-update': 'mayorly_outside_calendar', 'calendar/feed-remove': 'mayorly_outside_calendar', 'calendar/feed-add': { not: 'its secret address stays on the computer' }, 'calendar/external': { not: "a computer's reading of a feed" }, 'birthdays/read': { not: "a Mac's or iPhone's reading of its own Contacts" },
  'ledger/create': 'mayorly_create_ledger', 'ledger/update': 'mayorly_update_ledger', 'ledger/delete': 'mayorly_delete_ledger', 'ledger/merge': 'mayorly_delete_ledger',
  'section/add': 'mayorly_update_ledger', 'section/rename': 'mayorly_update_ledger', 'section/move': 'mayorly_update_ledger', 'section/remove': 'mayorly_update_ledger',
  'superset/save': 'mayorly_save_superset', 'superset/delete': 'mayorly_delete_superset',
  'leisure/add': { not: 'mayorly_capture with couch:' }, 'leisure/update': 'mayorly_update_couch_item', 'leisure/delete': 'mayorly_remove_couch_item', 'leisure/clear': 'mayorly_remove_couch_item', 'leisure/restore': 'mayorly_update_couch_item',
  'market/add': 'mayorly_market', 'market/update': 'mayorly_market', 'market/delete': 'mayorly_market', 'market/restore': 'mayorly_market', 'market/buy': 'mayorly_market', 'market/undo': 'mayorly_market',
  'desk/select': 'mayorly_start', 'desk/deploy': 'mayorly_start_mode', 'desk/swap': { not: 'mayorly_start' }, 'desk/switch': 'mayorly_control_desk', 'desk/skip': 'mayorly_control_desk', 'desk/skipRest': 'mayorly_control_desk', 'desk/rest': { not: 'undo by voice puts a rest back; an agent has skip for one' }, 'desk/standDown': 'mayorly_control_desk',
  'desk/pause': 'mayorly_pause', 'desk/resume': 'mayorly_resume', 'desk/tick': { not: 'the clock' }, 'desk/claim': { not: 'sent ahead of a desk action' }, 'desk/leave': { not: "the computer's own word that it closes or locks; run_when_closed is the setting" }, 'desk/back': { not: "the computer's own word that somebody is there again" }, 'voice/ear': { not: "the computer's own word that its voice listens, or heard a command" },
  'settings/update': 'mayorly_update_settings', 'settings/order': 'mayorly_update_settings',
  'settings/scope': { not: 'each device says for itself what it keeps to itself' },
  'schedule/replan': { not: 'the planner' }, 'schedule/apply': { not: "the clerk's proposals; the calendar tools do it directly" }, 'sync/replace': { not: 'sync' }, 'sync/merge': { not: 'sync' },
}

const MAC = 'mac-1'
const T0 = Date.UTC(2026, 11, 14, 15, 0) // Monday 09:00 in Chicago
let now = T0
const ctx = (device = MAC) => ({ now, newId: randomUUID, random: () => 0.5, device })

function macState(): MayorlyState {
  let s = emptyState()
  s.settings.calendar.tz = 'America/Chicago'
  const made = T0 - 86_400_000
  s.ledgers.push(
    { id: 'L-work', name: 'Work', code: 'WRK', criterion: 'The job', glyph: 'briefcase', handWritten: true, createdAt: made },
    { id: 'L-home', name: 'Home', code: 'HOM', criterion: 'The house', glyph: 'house', handWritten: true, createdAt: made },
  )
  for (const text of ['WRK: write the report ~50m', 'WRK: send the invoice', 'HOM: fix the sink', 'couch: Hades']) s = reduce(s, { type: 'entry/capture', text }, ctx()).state
  s.tokens.push({ id: 'gift', at: made, amount: 5, reason: 'harvest', tomatoes: 5, sittingId: 'old' })
  s = reduce(s, { type: 'desk/claim', name: 'MacBook' }, ctx()).state
  s = reduce(s, { type: 'desk/select', entryId: s.entries[0].id, ledgerId: 'L-work' }, ctx()).state
  now += 10 * 60_000
  return s
}

let user = ''
let access = ''
let client: InstanceType<typeof Client>
let mac: MayorlyState

const doc = async () => (await pool.query<{ revision: number; state: MayorlyState }>('SELECT revision, state FROM states WHERE user_id = $1', [user])).rows[0]
async function call(name: string, args: Record<string, unknown> = {}) {
  vi.setSystemTime(now)
  const r = await client.callTool({ name, arguments: args })
  return { error: r.isError === true, text: (r.content as { text: string }[])[0]?.text ?? '', data: (r.structuredContent ?? {}) as Record<string, any> }
}
/** A call that must work. */
async function ok(name: string, args: Record<string, unknown> = {}) {
  const r = await call(name, args)
  expect(r.error, `${name}: ${r.text}`).toBe(false)
  return r.data
}
const idOf = (title: string) => mac.entries.find((e) => e.title === title)!.id
const entry = async (title: string) => (await doc()).state.entries.find((e) => e.title === title)!
const onMac = async (from = mac) => reduce(from, { type: 'sync/replace', state: (await doc()).state }, ctx()).state

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(T0)
  user = await makeUser()
  access = (await signedIn(user)).access
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: async (url, init) => app.request(String(url), init), requestInit: { headers: { authorization: `Bearer ${access}` } } }))
})
beforeEach(async () => {
  now = T0
  mac = macState()
  await pool.query(`INSERT INTO states (user_id, revision, state, device) VALUES ($1, 1, $2, 'mac') ON CONFLICT (user_id) DO UPDATE SET revision = 1, state = EXCLUDED.state`, [user, JSON.stringify(mac)])
})
afterAll(async () => {
  await client?.close()
  vi.useRealTimers()
})

describe('what an agent can reach', () => {
  it('has a tool for every action the app has, or a reason', async () => {
    const { tools } = await client.listTools()
    const names = new Set(tools.map((t) => t.name))
    for (const to of Object.values(REACHED)) if (typeof to === 'string') expect(names.has(to), to).toBe(true)
    for (const t of tools) {
      expect(JSON.stringify(t), t.name).not.toContain('—')
      expect(t.annotations?.readOnlyHint, t.name).toBe(/^(mayorly_(get|list)_.*|search|fetch)$/.test(t.name))
    }
    for (const name of ['mayorly_delete_entry', 'mayorly_empty_trash', 'mayorly_delete_ledger', 'mayorly_delete_event', 'mayorly_remove_api_key']) expect(tools.find((t) => t.name === name)!.annotations!.destructiveHint, name).toBe(true)
  })
})

describe('a computer whose clock is off', () => {
  it('has its running block counted by that clock, in the lists, the couch and the record as on the desk, and after a write', async () => {
    for (const ahead of [6 * 60 * 60_000, -10 * 60_000]) {
      // Twenty minutes into Hades, by a clock that is hours ahead or minutes behind.
      const started = { ...ctx('pc-1'), now: T0 + ahead }
      const steps: Action[] = [{ type: 'desk/standDown' }, { type: 'desk/claim', name: 'PC' }, { type: 'desk/select', leisureId: mac.leisure[0].id }]
      const s = steps.reduce((x, a) => reduce(x, a, started).state, { ...mac, desk: { ...mac.desk, device: { id: 'pc-1', name: 'PC', at: 0 } }, words: [] } as MayorlyState)
      await pool.query('UPDATE states SET state = $2, revision = 1 WHERE user_id = $1', [user, JSON.stringify(s)])
      now = T0 + 20 * 60_000
      vi.setSystemTime(now)
      const held = hold(user, 'pc', { computer: 'pc-1', clock: now + ahead })!
      const on = (await ok('mayorly_get_desk')).elapsed_min
      const couch = (await ok('mayorly_list_couch')).items[0]
      const full = JSON.parse((await call('fetch', { id: `couch:${s.leisure[0].id}` })).text).metadata.details
      const record = await ok('mayorly_get_record', { days: 1 })
      const said = (await ok('mayorly_update_couch_item', { item_id: s.leisure[0].id, notes: 'Second run' })).item
      expect([on, couch.minutes, full.minutes, record.by_day[0].couch_min, said.minutes]).toEqual([20, 20, 20, 20, 20])
      held.end()
    }
  })
})

describe('entries', () => {
  it('edits a title, ledger, estimate, notes, checklist, due and place, and the running desk stays the Mac\'s', async () => {
    const before = await doc()
    const r = await ok('mayorly_update_entry', {
      entry_id: idOf('send the invoice'), title: 'Send the December invoice', ledger: 'home', estimate_min: 20, notes: 'To Pat.', due: '2026-12-15T17:00', position: 'first',
      checklist: [{ text: 'Total', done: true }, { text: 'Send' }], switch_rules: ['Pat calls'], up_next: true,
    })
    expect(r.entry).toMatchObject({ title: 'Send the December invoice', ledger: { code: 'HOM' }, estimate_min: 20, notes: 'To Pat.', due: '2026-12-15T17:00', position: 1, up_next: true, switch_rules: ['Pat calls'] })
    expect(r.summary).toBe('Updated "Send the December invoice". It is now in Home.')
    expect(r.entry.checklist).toMatchObject([{ text: 'Total', done: true }, { text: 'Send', done: false }])
    const after = await doc()
    expect(after.state.desk).toEqual(before.state.desk)
    expect(after.state.entries.find((e) => e.title === 'Send the December invoice')!.due).toBe(Date.UTC(2026, 11, 15, 23, 0))
    // The plan already has it, and the Mac takes it all.
    expect(after.state.calendar.blocks.length).toBeGreaterThan(0)
    const m = await onMac()
    expect(m.desk.status).toBe('running')
    expect(m.entries.find((e) => e.title === 'Send the December invoice')!.notes).toBe('To Pat.')
  })

  it('makes many in one write, says of each what became of it, and makes none twice', async () => {
    const before = await doc()
    const entries = [
      { title: 'Water the ferns', ledger: 'home', due: '2026-12-15', tags: ['garden'], checklist: [{ text: 'Fill the can' }] },
      { title: 'fix the SINK', ledger: 'HOM' },
      { title: 'Fix the sink', ledger: 'HOM', due: '2026-12-15' },
      { title: 'Book the dentist', ledger: 'Teeth' },
      { title: 'Buy soap', ledger: 'home', due: 'soon' },
      { title: 'water the ferns', ledger: 'HOM', due: '2026-12-15T09:00' },
      { title: 'Water the ferns', ledger: 'WRK', due: '2026-12-15' },
    ]
    const r = await ok('mayorly_create_entries', { entries })
    expect(r).toMatchObject({ made: 3, already_there: 2, refused: 2, summary: 'Filed 3 of 7. 2 were there already. 2 could not be filed: each says why.' })
    expect(r.entries.map((e: any) => e.made)).toEqual([true, false, true, false, false, false, true])
    expect(r.entries[1].already).toBe(idOf('fix the sink'))
    expect(r.entries[5].already).toBe(r.entries[0].id)
    expect(r.entries[3].why).toContain('Teeth')
    expect(r.entries[4]).toMatchObject({ title: 'Buy soap', why: expect.stringContaining('not a time') })
    const after = await doc()
    // One revision, the desk where it was, and nothing left of those that were refused.
    expect([after.revision, after.state.entries.length]).toEqual([before.revision + 1, before.state.entries.length + 3])
    expect(after.state.desk).toEqual(before.state.desk)
    expect(after.state.entries.slice(-3).map((e) => [e.title, e.ledgerId])).toEqual([['Water the ferns', 'L-home'], ['Fix the sink', 'L-home'], ['Water the ferns', 'L-work']])
    expect(after.state.entries.find((e) => e.id === r.entries[0].id)).toMatchObject({ tags: ['garden'], subtasks: [{ text: 'Fill the can' }] })
    // Sent again after an answer that was lost, it adds nothing.
    expect(await ok('mayorly_create_entries', { entries })).toMatchObject({ made: 0, already_there: 5, refused: 2 })
    expect((await doc()).revision).toBe(after.revision)
    // One that was cleared is over: the same thing can be to do again.
    await ok('mayorly_clear_entry', { entry_id: r.entries[0].id })
    expect(await ok('mayorly_create_entries', { entries: [entries[0]] })).toMatchObject({ made: 1 })
    expect((await call('mayorly_create_entries', { entries: Array.from({ length: 101 }, (_, i) => ({ title: `line ${i}` })) })).error).toBe(true)
  })

  it('tags a task, has it wait for another one, and gives a ledger its hours a week', async () => {
    const entry_id = idOf('fix the sink')
    const r = await ok('mayorly_update_entry', { entry_id, add_tags: ['Phone'], waiting_for: 'send the invoice', next_step: 'The left tap' })
    expect(r.entry).toMatchObject({ tags: ['phone'], next_step: 'The left tap' })
    expect((await doc()).state.entries.find((e) => e.id === entry_id)!.wait?.on).toBe(idOf('send the invoice'))
    const back = await ok('mayorly_update_entry', { entry_id, waiting_for: null, tags: [], next_step: '' })
    expect(back.entry.tags ?? []).toEqual([])
    expect((await doc()).state.entries.find((e) => e.id === entry_id)!.wait ?? null).toBeNull()
  })

  it('makes a reminder an alarm, and has a task ring at a place by a name it knows, never by where that is', async () => {
    const entry_id = idOf('fix the sink')
    const refused = async (args: Record<string, unknown>) => (await call('mayorly_update_entry', { entry_id, ...args })).text
    expect(await refused({ alarm: true })).toContain('An alarm needs a time')
    const r = await ok('mayorly_update_entry', { entry_id, remind_at: '2026-12-15T07:00', alarm: true })
    expect(r.entry).toMatchObject({ remind_at: '2026-12-15T07:00', alarm: true, place: null })
    expect(await refused({ place: 'Home' })).toContain('picked on the iPhone')
    // On the phone one was picked.
    const was = await doc()
    const picked = reduce(was.state, { type: 'entry/update', id: idOf('send the invoice'), patch: { place: { name: 'Home', lat: 10.25, lng: -40.75, radius: 300, on: 'arrive' } } }, ctx()).state
    await pool.query('UPDATE states SET state = $2, revision = $3 WHERE user_id = $1', [user, JSON.stringify(picked), was.revision + 1])
    const there = await ok('mayorly_update_entry', { entry_id, place: 'leaving home' })
    expect(there.entry.place).toBe('leaving Home')
    expect((await doc()).state.entries.find((e) => e.id === entry_id)!.place).toEqual({ name: 'Home', lat: 10.25, lng: -40.75, radius: 300, on: 'leave' })
    for (const said of [there, await ok('mayorly_list_entries', {}), await ok('mayorly_get_plan', {}), await ok('fetch', { id: entry_id })]) expect(JSON.stringify(said)).not.toMatch(/40\.75|10\.25|radius/)
    expect((await ok('mayorly_update_entry', { entry_id, place: null, remind_at: null })).entry).toMatchObject({ place: null, alarm: false })
  })

  it('adds to notes and a checklist without losing them, and says back notes it wrote over', async () => {
    const entry_id = idOf('fix the sink')
    await ok('mayorly_update_entry', { entry_id, notes: 'Needs a washer.', add_checklist: ['Buy a washer', 'Turn off the water'] })
    const r = await ok('mayorly_update_entry', { entry_id, append_notes: '12 mm.', check: ['buy a washer'], remove_checklist: ['Turn off the water'] })
    expect(r.entry.notes).toBe('Needs a washer.\n12 mm.')
    expect(r.entry.checklist).toMatchObject([{ text: 'Buy a washer', done: true }])
    // Rewriting the list keeps a tick; rewriting the notes answers with the old ones.
    const again = await ok('mayorly_update_entry', { entry_id, notes: 'New.', checklist: [{ text: 'Fit it' }, { text: 'Buy a washer' }] })
    expect(again.previous_notes).toBe('Needs a washer.\n12 mm.')
    expect(again.entry.checklist.map((x: any) => x.done)).toEqual([false, true])
    const full = await ok('fetch', { id: `entry:${entry_id}` })
    expect(full.metadata.details.notes).toBe('New.')
    const cleared = await ok('mayorly_update_entry', { entry_id, notes: '', estimate_min: null })
    expect(cleared.entry).toMatchObject({ notes: '', estimate_min: null })
  })

  it('gives a checklist whole again without losing which item is which, so a tick made meanwhile lands on it', async () => {
    const entry_id = idOf('fix the sink')
    await ok('mayorly_update_entry', { entry_id, checklist: [{ text: 'Buy a washer' }, { text: 'Turn off the water' }, { text: 'Fit it' }] })
    const ids = (await entry('fix the sink')).subtasks!.map((x) => x.id)
    // On the Mac, which has that list, the water is turned off; the agent, before it hears, adds one and corrects another.
    const base = await onMac()
    const ticked = reduce(base, { type: 'entry/subtask-toggle', id: entry_id, subId: ids[1] }, ctx()).state
    const r = await ok('mayorly_update_entry', { entry_id, checklist: [{ text: 'Buy a Washer' }, { text: 'Turn off the water' }, { text: ' ' }, { text: 'Fit it' }, { text: 'Test it' }] })
    expect(r.entry.checklist).toMatchObject([{ id: ids[0], text: 'Buy a Washer' }, { id: ids[1] }, { id: ids[2] }, { text: 'Test it', done: false }])
    const merged = reduce(ticked, { type: 'sync/merge', state: (await doc()).state, syncedAt: now, base }, ctx()).state
    expect(merged.entries.find((e) => e.id === entry_id)!.subtasks!.map((x) => [x.text, x.done])).toEqual([['Buy a Washer', false], ['Turn off the water', true], ['Fit it', false], ['Test it', false]])
    // One put in the middle is made with those after it, in the order given; each keeps its tick.
    await ok('mayorly_update_entry', { entry_id, check: ['Fit it'] })
    const again = await ok('mayorly_update_entry', { entry_id, checklist: [{ text: 'Buy a washer' }, { text: 'Find the valve' }, { text: 'Fit it' }] })
    expect(again.entry.checklist.map((x: any) => [x.text, x.done])).toEqual([['Buy a washer', false], ['Find the valve', false], ['Fit it', true]])
    expect(again.entry.checklist[0].id).toBe(ids[0])
  })

  it('refuses what it cannot do, and then changes nothing', async () => {
    const entry_id = idOf('fix the sink')
    for (const [args, says] of [
      [{ entry_id: 'nobody', title: 'x' }, 'No entry'], [{ entry_id }, 'Nothing to change'], [{ entry_id, ledger: 'nope', title: 'y' }, 'No ledger'], [{ entry_id, due: 'tomorrow' }, 'not a time'],
      [{ entry_id, due: '2026-02-30' }, 'not a time'], [{ entry_id, due: '2026-12-15', not_before: '2026-12-16' }, 'after due'], [{ entry_id, check: ['nothing'] }, 'checklist'], [{ entry_id, notes: 'x'.repeat(9999), append_notes: 'yy' }, '10000'],
    ] as const) {
      const r = await call('mayorly_update_entry', args)
      expect(r.error).toBe(true)
      expect(r.text).toContain(says)
    }
    expect((await doc()).revision).toBe(1)
  })

  it('moving the entry on the desk moves the desk with it, on the Mac too, and tells the desk nothing', async () => {
    await ok('mayorly_update_entry', { entry_id: idOf('write the report'), ledger: 'HOM', title: 'Write it' })
    const after = await doc()
    expect(after.state.desk.block).toMatchObject({ ledgerId: 'L-home', label: 'Home' })
    expect([after.state.desk.device, after.state.words]).toEqual([mac.desk.device, mac.words])
    // The Mac has been on it all along, through a block or two, and its clock counts.
    const on = reduce(mac, { type: 'desk/tick' }, { ...ctx(), now: now + 60_000 }).state
    const m = reduce(on, { type: 'sync/merge', state: after.state, syncedAt: T0, computer: true }, { ...ctx(), now: now + 60_000 }).state
    expect(m.desk).toMatchObject({ status: 'running', heldAt: null, block: { ledgerId: 'L-home', label: 'Home' } })
    expect(m.segments).toEqual(on.segments)
  })

  it('a couch item renamed as it is played, and a ledger as its time runs, are the same desk', async () => {
    const [at, item_id] = [mac, mac.leisure[0].id]
    for (const [on, tool, args, label] of [
      [{ type: 'desk/select', leisureId: item_id }, 'mayorly_update_couch_item', { item_id, title: 'Hades II' }, 'Hades II'],
      [{ type: 'desk/select', ledgerId: 'L-home', entryId: null }, 'mayorly_update_ledger', { ledger: 'HOM', name: 'House' }, 'House'],
    ] as const) {
      mac = [{ type: 'desk/claim', name: 'MacBook' } as Action, on as Action].reduce((s, a) => reduce(s, a, ctx()).state, at)
      await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(mac)])
      await ok(tool, args)
      const after = (await doc()).state
      expect(after.desk).toEqual({ ...mac.desk, block: { ...mac.desk.block, label } })
      expect(after.words).toEqual(mac.words)
    }
  })

  it('creates with details, deletes to the trash, restores, clears and opens again', async () => {
    const made = await ok('mayorly_create_entry', { title: 'Plan: the trip', ledger: 'HOM', estimate_min: 45, notes: 'Spring', checklist: [{ text: 'Dates' }], due: '2026-12-20' })
    // A colon in a title is a title here, not a ledger prefix; a day alone is due at its end.
    expect(made.entry).toMatchObject({ title: 'Plan: the trip', ledger: { code: 'HOM' }, due: '2026-12-20T23:59' })
    const entry_id = made.entry.id
    await ok('mayorly_delete_entry', { entry_id })
    expect((await ok('mayorly_list_history', { show: 'trash' })).entries).toMatchObject([{ id: entry_id, title: 'Plan: the trip' }])
    expect((await ok('mayorly_restore_entry', { entry_id })).entry).toMatchObject({ state: 'open', notes: 'Spring' })
    await ok('mayorly_clear_entry', { entry_id })
    expect((await ok('mayorly_list_history')).entries[0].id).toBe(entry_id)
    expect((await ok('mayorly_restore_entry', { entry_id })).summary).toContain('open again')
    await ok('mayorly_delete_entry', { entry_id })
    expect((await call('mayorly_empty_trash')).error).toBe(true)
    expect((await ok('mayorly_empty_trash', { entry_id })).removed).toBe(1)
    expect((await doc()).state.trash).toHaveLength(0)
    const started = await ok('mayorly_create_entry', { title: 'Right now', start: true })
    expect(started.desk).toMatchObject({ status: 'running', task: { title: 'Right now' } })
  })

  it('turns an entry into a couch item, and counts the time', async () => {
    expect((await ok('mayorly_move_to_couch', { entry_id: idOf('fix the sink') })).summary).toBe('"fix the sink" is now on the couch list and out of the flow.')
    expect((await doc()).state.leisure.some((x) => x.title === 'fix the sink')).toBe(true)
    expect(await ok('mayorly_get_record', { days: 2 })).toMatchObject({ by_day: [{ day: '2026-12-14', focus_min: 10 }], by_ledger: [{ ledger: 'Work', focus_min: 10 }] })
    // An interval over midnight is split between its days.
    mac.segments.push({ ...mac.segments[0], id: 'late', start: Date.UTC(2026, 11, 13, 5, 30), end: Date.UTC(2026, 11, 13, 6, 45) })
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(mac)])
    expect((await ok('mayorly_get_record', { days: 3 })).by_day).toEqual([{ day: '2026-12-12', focus_min: 30, couch_min: 0 }, { day: '2026-12-13', focus_min: 45, couch_min: 0 }, { day: '2026-12-14', focus_min: 10, couch_min: 0 }])
  })
})

describe('ledgers', () => {
  it('makes, edits, merges and deletes one', async () => {
    const r = await ok('mayorly_create_ledger', { name: 'Dance', criterion: 'Practice and battles', icon: 'music notes', color: 'teal', work: true })
    expect(r.ledger).toMatchObject({ name: 'Dance', icon: 'music-notes', color: 'teal', work: true, pays_coins: true })
    const code = r.ledger.code
    expect((await ok('mayorly_update_ledger', { ledger: code, name: 'Dancing', code: 'DNX', criterion: 'All of it', pays_coins: false, work: false })).ledger).toMatchObject({ name: 'Dancing', code: 'DNX', criterion: 'All of it', pays_coins: false, work: false })
    expect((await call('mayorly_update_ledger', { ledger: 'DNX', code: 'WRK' })).text).toContain("Work's")
    expect((await call('mayorly_update_ledger', { ledger: 'DNX', icon: 'a purple cat' })).text).toContain('briefcase')
    await ok('mayorly_create_entry', { title: 'Drill', ledger: 'DNX' })
    await ok('mayorly_delete_ledger', { ledger: 'DNX', merge_into: 'Home' })
    expect((await entry('Drill')).ledgerId).toBe('L-home')
    await ok('mayorly_delete_ledger', { ledger: 'HOM' })
    const s = (await doc()).state
    expect(s.ledgers.map((l) => l.code)).toEqual(['WRK'])
    expect(s.entries.find((e) => e.title === 'Drill')!.ledgerId).toBeNull()
    expect(s.houseRules).toHaveLength(0)
  })
})

describe('sections and priorities', () => {
  const headings = async () => (await ok('mayorly_list_ledgers')).ledgers.find((l: { code: string }) => l.code === 'HOM').sections as string[]
  it('makes headings, puts them in order, renames one and takes one off, and what stands under them keeps its place', async () => {
    expect(await headings()).toEqual([])
    expect((await ok('mayorly_update_ledger', { ledger: 'home', add_sections: ['Kitchen', 'Garden'] })).ledger.sections).toEqual(['Kitchen', 'Garden'])
    const sink = idOf('fix the sink')
    expect((await ok('mayorly_update_entry', { entry_id: sink, section: 'kitchen', priority: 1 })).entry).toMatchObject({ section: 'Kitchen', priority: 1, ledger: { code: 'HOM' } })
    const under = async () => (await ok('mayorly_list_entries', { ledger: 'HOM' })).by_ledger[0].entries.map((e: { title: string; section?: string; priority?: number }) => [e.title, e.section ?? null, e.priority ?? null])
    expect(await under()).toEqual([['fix the sink', 'Kitchen', 1]])
    // The whole list: another order, one called otherwise, a new one between them.
    const r = await ok('mayorly_update_ledger', { ledger: 'HOM', sections: ['Garden', 'Attic', { from: 'Kitchen', to: 'Kitchen and bath' }] })
    expect([r.ledger.sections, await headings()]).toEqual([['Garden', 'Attic', 'Kitchen and bath'], ['Garden', 'Attic', 'Kitchen and bath']])
    expect(await under()).toEqual([['fix the sink', 'Kitchen and bath', 1]])
    expect((await call('fetch', { id: `entry:${sink}` })).text).toContain('Section: Kitchen and bath')
    const off = await ok('mayorly_update_ledger', { ledger: 'HOM', sections: ['Garden'] })
    expect(off.summary).toBe('Updated Home (HOM). 1 open entry that stood in a section it no longer has stays in it, without one.')
    expect(await under()).toEqual([['fix the sink', null, 1]])
    expect((await ok('mayorly_update_ledger', { ledger: 'HOM', remove_sections: ['garden'] })).ledger.sections).toEqual([])
    // The desk is the Mac's still, and the Mac has it all.
    expect((await onMac()).desk.status).toBe('running')
  })
  it('refuses a section that is not there, two of one name and a priority that is none, and changes nothing', async () => {
    await ok('mayorly_update_ledger', { ledger: 'HOM', sections: ['Kitchen'] })
    const before = await doc()
    for (const [name, args, says] of [
      ['mayorly_update_entry', { entry_id: idOf('fix the sink'), section: 'Shed' }, 'Home has no section called "Shed". It has: Kitchen. mayorly_update_ledger with add_sections makes one.'],
      ['mayorly_update_entry', { entry_id: idOf('send the invoice'), section: 'Kitchen' }, 'Work has no section called "Kitchen".'],
      ['mayorly_update_entry', { entry_id: idOf('fix the sink'), ledger: 'tray', section: 'Kitchen' }, 'The tray has no sections.'],
      ['mayorly_update_entry', { entry_id: idOf('fix the sink'), priority: 4 }, 'priority'],
      ['mayorly_update_ledger', { ledger: 'HOM', sections: ['Kitchen', 'KITCHEN'] }, 'two sections called'],
      ['mayorly_update_ledger', { ledger: 'HOM', sections: [{ from: 'Shed', to: 'Garden' }] }, 'no section called "Shed"'],
      ['mayorly_update_ledger', { ledger: 'HOM', add_sections: Array.from({ length: 20 }, (_, i) => `Shelf ${i + 1}`) }, '20 sections at most'],
    ] as const) {
      const r = await call(name, args)
      expect([r.error, r.text.includes(says), r.text], `${name} ${JSON.stringify(args)}`).toEqual([true, true, r.text])
    }
    expect((await doc()).revision).toBe(before.revision)
  })
  it('makes entries with both, moves one to a ledger that has a section of that name, and lists by priority', async () => {
    await ok('mayorly_update_ledger', { ledger: 'HOM', sections: ['Letters', 'Garden'] })
    await ok('mayorly_update_ledger', { ledger: 'WRK', sections: ['Letters'] })
    const made = await ok('mayorly_create_entry', { title: 'Order the ferns', ledger: 'HOM', section: 'Garden', priority: 2 })
    expect([made.summary, made.entry.section, made.entry.priority]).toEqual(['Filed "Order the ferns" to Home, Garden.', 'Garden', 2])
    const many = await ok('mayorly_create_entries', { entries: [{ title: 'Write to the landlord', ledger: 'HOM', section: 'Letters', priority: 1 }, { title: 'Rake the leaves', ledger: 'HOM', section: 'Yard' }] })
    expect(JSON.stringify(many)).toMatch(/Home has no section called/)
    const id = (await entry('Write to the landlord')).id
    expect((await ok('mayorly_update_entry', { entry_id: id, ledger: 'WRK' })).entry).toMatchObject({ ledger: { code: 'WRK' }, section: 'Letters', priority: 1 })
    expect((await ok('mayorly_update_entry', { entry_id: made.entry.id, ledger: 'WRK' })).entry).toMatchObject({ ledger: { code: 'WRK' }, section: null, priority: 2 })
    const first = await ok('mayorly_list_entries', { priority: 1 })
    expect([first.total, first.by_ledger[0].entries[0].title]).toEqual([1, 'Write to the landlord'])
    expect((await ok('mayorly_update_entry', { entry_id: id, priority: null, section: null })).entry).toMatchObject({ section: null, priority: null })
    // A captured line says both as it does in the app.
    await ok('mayorly_capture', { text: 'home/garden: sweep the path p3' })
    expect(await entry('sweep the path')).toMatchObject({ ledgerId: 'L-home', level: 3, sectionId: (await doc()).state.ledgers.find((l) => l.id === 'L-home')!.sections![1].id })
    expect((await ok('mayorly_create_ledger', { name: 'Allotment', criterion: 'The plot', sections: ['Beds', 'Paths'] })).ledger.sections).toEqual(['Beds', 'Paths'])
  })
})

describe('the desk', () => {
  it('skips, skips the rest, switches back, runs a superset and stands down', async () => {
    expect((await ok('mayorly_control_desk', { action: 'skip' })).desk.block).toBe('rest')
    expect((await ok('mayorly_control_desk', { action: 'skip_rest' })).desk).toMatchObject({ block: 'focus', task: { title: 'write the report' } })
    expect((await call('mayorly_control_desk', { action: 'skip_rest' })).error).toBe(true)
    await ok('mayorly_start', { task_id: idOf('send the invoice') })
    expect((await ok('mayorly_control_desk', { action: 'switch_back' })).desk.task.title).toBe('write the report')
    const ss = await ok('mayorly_save_superset', { name: 'Morning', slots: [{ ledger: 'WRK', minutes: 25 }, { entry_id: idOf('fix the sink'), minutes: 10 }], rounds: 2 })
    expect(ss.superset).toMatchObject({ rounds: 2, slots: [{ ledger: 'WRK', minutes: 25 }, { title: 'fix the sink', minutes: 10 }] })
    expect((await ok('mayorly_save_superset', { superset: 'morning', rounds: 4 })).superset).toMatchObject({ name: 'Morning', rounds: 4, slots: [{}, {}] })
    expect((await ok('mayorly_start_mode', { mode: 'superset', superset: 'Morning' })).desk.mode).toBe('superset')
    expect((await onMac()).desk.status).toBe('running')
    await ok('mayorly_delete_superset', { superset: 'Morning' })
    expect((await ok('mayorly_list_supersets')).supersets).toHaveLength(0)
    expect((await ok('mayorly_start_mode', { mode: 'blitz' })).desk.mode).toBe('blitz')
    expect((await ok('mayorly_start_mode', { mode: 'ledger', ledger: 'home' })).desk.ledger.code).toBe('HOM')
  })
})

describe('the couch and the market', () => {
  it('edits and removes a couch item', async () => {
    const item_id = mac.leisure[0].id
    expect((await ok('mayorly_update_couch_item', { item_id, title: 'Hades II', notes: 'Chapter 3', add_switch_rules: ['A run ends'] })).item).toMatchObject({ title: 'Hades II', notes: 'Chapter 3', switch_rules: ['A run ends'] })
    await ok('mayorly_remove_couch_item', { item_id, finished: true })
    expect((await ok('mayorly_list_couch')).items).toHaveLength(0)
    // One finished by mistake is back with its notes and its rules, renamed in the same breath if asked.
    const back = await ok('mayorly_update_couch_item', { item_id, put_back: true, title: 'Hades 2' })
    expect(back).toMatchObject({ summary: '"Hades 2" is back on the couch list.', item: { title: 'Hades 2', notes: 'Chapter 3', switch_rules: ['A run ends'] } })
    expect((await ok('mayorly_list_couch')).items).toMatchObject([{ title: 'Hades 2' }])
    expect((await ok('mayorly_update_couch_item', { item_id, put_back: true })).summary).toBe('Updated "Hades 2" on the couch list.')
  })

  it('sells, buys and undoes, never on credit', async () => {
    const { item } = await ok('mayorly_market', { action: 'add', title: 'A night off', price: 4 })
    const bought = await ok('mayorly_market', { action: 'buy', item_id: item })
    expect(bought.coins).toBe(1)
    expect((await call('mayorly_market', { action: 'buy', item_id: item })).text).toContain('there are 1')
    expect((await ok('mayorly_market', { action: 'undo_purchase' })).coins).toBe(5)
    await ok('mayorly_market', { action: 'update', item_id: item, price: 2 })
    await ok('mayorly_market', { action: 'remove', item_id: item })
    await ok('mayorly_market', { action: 'restore', item_id: item })
    expect((await ok('mayorly_list_market')).items).toMatchObject([{ title: 'A night off', price: 2, bought: 0 }])
  })
})

describe('the calendar', () => {
  it('adds, moves, renames and deletes an event, in the person\'s zone, and a rename survives a merge', async () => {
    const { event } = await ok('mayorly_add_event', { title: 'Dentist', start: '2026-12-15T15:00', minutes: 45 })
    expect((await doc()).state.calendar.events[0]).toMatchObject({ start: Date.UTC(2026, 11, 15, 21, 0), end: Date.UTC(2026, 11, 15, 21, 45), origin: 'user' })
    const m = await onMac()
    expect((await ok('mayorly_update_event', { event_id: event.event_id, start: '2026-12-15T16:00' })).event).toMatchObject({ start: '2026-12-15T16:00', end: '2026-12-15T16:45' })
    await ok('mayorly_update_event', { event_id: event.event_id, title: 'Dentist, Dr Kim', note: 'Bring the card' })
    const merged = reduce(reduce(m, { type: 'entry/capture', text: 'buy milk' }, ctx()).state, { type: 'sync/merge', state: (await doc()).state, syncedAt: now }, ctx()).state
    expect(merged.calendar.events[0]).toMatchObject({ title: 'Dentist, Dr Kim', note: 'Bring the card' })
    const plan = await ok('mayorly_get_plan', { date: '2026-12-14', days: 3 })
    expect(plan.items.find((x: any) => x.event_id === event.event_id).title).toBe('Dentist, Dr Kim')
    expect((await ok('mayorly_delete_event', { event_id: event.event_id })).deleted.title).toBe('Dentist, Dr Kim')
    expect((await call('mayorly_add_event', { title: 'x', start: '2026-12-15T15:00', end: '2026-12-15T14:00' })).error).toBe(true)
  })

  it('comes back by itself, kept once, one of them or all changed', async () => {
    const { event, summary } = await ok('mayorly_add_event', { title: 'Standup', start: '2026-12-15T09:30', minutes: 15, repeat: 'every weekday' })
    expect(event).toMatchObject({ repeats: 'weekdays', start: '2026-12-15T09:30' })
    expect(summary).toContain('weekdays, first')
    expect((await doc()).state.calendar.events).toHaveLength(1)
    const days = async () => (await ok('mayorly_get_plan', { date: '2026-12-15', days: 7 })).items.filter((x: any) => /^Standup/.test(x.title))
    const was = await days()
    expect(was).toHaveLength(5)
    // One alone, by the id its day has.
    const one = await ok('mayorly_update_event', { event_id: was[1].event_id, start: '2026-12-16T11:00' })
    expect(one.summary).toContain('this one alone')
    expect((await days()).filter((x: any) => /11:00/.test(x.start)).map((x: any) => x.event_id)).toEqual([was[1].event_id])
    // It and the later ones, then the end of it all.
    const later = await ok('mayorly_update_event', { event_id: was[3].event_id, title: 'Standup, short', which: 'later' })
    expect(later.event).toMatchObject({ title: 'Standup, short', repeats: 'weekdays' })
    expect((await days()).map((x: any) => x.title)).toEqual(['Standup', 'Standup', 'Standup', 'Standup, short', 'Standup, short'])
    expect((await ok('mayorly_update_event', { event_id: later.event.event_id, until: '2026-12-18' })).event.repeats).toContain('until')
    expect((await days()).map((x: any) => x.title)).toEqual(['Standup', 'Standup', 'Standup', 'Standup, short'])
    expect((await ok('mayorly_delete_event', { event_id: was[0].event_id })).summary).toContain('this one alone')
    expect(await days()).toHaveLength(3)
    for (const bad of [
      { event_id: was[1].event_id, repeat: 'every day', which: 'one' }, { event_id: was[1].event_id, repeat: 'now and then' }, { event_id: was[1].event_id, until: 'soon' },
    ]) expect((await call('mayorly_update_event', bad)).error, JSON.stringify(bad)).toBe(true)
    expect((await call('mayorly_add_event', { entry_id: idOf('fix the sink'), start: '2026-12-16T10:00', minutes: 30, repeat: 'every day' })).error).toBe(true)
  })

  it('pins work on an entry, and takes a day off', async () => {
    const r = await ok('mayorly_add_event', { entry_id: idOf('fix the sink'), start: '2026-12-16T10:00', minutes: 30 })
    expect(r.event).toMatchObject({ title: 'fix the sink', entry_id: idOf('fix the sink') })
    await ok('mayorly_set_work_day', { date: '2026-12-24', off: true })
    expect((await doc()).state.calendar.workMarks).toMatchObject([{ day: '2026-12-24', off: true }])
  })

  it('renames and stops an outside calendar', async () => {
    mac.calendar.feeds.push({ id: 'g', label: 'Google', titles: true, createdAt: T0, lastFetchedAt: null, error: null })
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(mac)])
    expect((await ok('mayorly_get_settings')).outside_calendars).toMatchObject([{ id: 'g', label: 'Google' }])
    await ok('mayorly_outside_calendar', { calendar_id: 'g', label: 'Job', keep_titles: false })
    expect((await doc()).state.calendar.feeds[0]).toMatchObject({ label: 'Job', titles: false })
    await ok('mayorly_outside_calendar', { calendar_id: 'g', remove: true })
    expect((await doc()).state.calendar.feeds).toHaveLength(0)
  })
})

describe('the clerk\'s rules', () => {
  it('keeps house rules and recipes', async () => {
    const { rule } = await ok('mayorly_house_rule', { action: 'add', text: 'The car is Home.' })
    await ok('mayorly_house_rule', { action: 'update', rule_id: rule.id, text: 'The car and the bike are Home.' })
    const { recipe } = await ok('mayorly_recipe', { action: 'add', line: 'WRK: stand-up {date}', daily: { days: 'workdays', at: '09:30' } })
    expect((await ok('mayorly_recipe', { action: 'update', recipe_id: recipe.id, daily: { days: 'everyday', at: '08:00' }, estimate_min: 15 })).recipe).toMatchObject({ line: 'WRK: stand-up {date}', estimate_min: 15, daily: { days: 'everyday', at: '08:00' } })
    expect((await ok('mayorly_recipe', { action: 'run', recipe_id: recipe.id })).entry).toMatchObject({ title: 'stand-up 12/14', ledger: { code: 'WRK' } })
    expect((await ok('mayorly_list_rules'))).toMatchObject({ house_rules: [{ text: 'The car and the bike are Home.' }], recipes: [{ enabled: true }] })
    await ok('mayorly_recipe', { action: 'delete', recipe_id: recipe.id })
    await ok('mayorly_house_rule', { action: 'delete', rule_id: rule.id })
    expect((await call('mayorly_recipe', { action: 'add', line: 'x', key: 'W' })).error).toBe(true)
  })
})

describe('a recipe', () => {
  it('runs on other days, with notes and a checklist', async () => {
    const { recipe } = await ok('mayorly_recipe', { action: 'add', line: 'Water the ferns', repeat: 'every friday', at: '08:00', steps: ['Fill the can', 'Turn the pots'], notes: 'The green one' })
    expect(recipe).toMatchObject({ repeat: 'every Friday', at: '08:00', steps: ['Fill the can', 'Turn the pots'], notes: 'The green one' })
    expect((await ok('mayorly_recipe', { action: 'update', recipe_id: recipe.id, at: '09:15' })).recipe).toMatchObject({ id: recipe.id, repeat: 'every Friday', at: '09:15' })
    expect((await ok('mayorly_recipe', { action: 'update', recipe_id: recipe.id, repeat: 'every month on the 1st at 7am' })).recipe).toMatchObject({ at: '07:00' })
    await ok('mayorly_recipe', { action: 'run', recipe_id: recipe.id })
    const made = (await doc()).state.entries.find((e: any) => e.title === 'Water the ferns')!
    expect(made.subtasks).toHaveLength(2)
    expect((await call('mayorly_recipe', { action: 'add', line: 'x', repeat: 'now and then' })).error).toBe(true)
    expect((await call('mayorly_recipe', { action: 'add', line: 'x', repeat: 'every day', key: 'Alt+W' })).error).toBe(true)
  })
})

describe('chores', () => {
  it('are read, added several at once, reworded, done and taken off', async () => {
    expect((await ok('mayorly_list_chores'))).toMatchObject({ chores: [], asked_now: null, settings: { on: true, pick: 'order' } })
    const r = await ok('mayorly_chore', { action: 'add', title: 'Dishes', titles: ['Water  the plants', 'dishes'] })
    expect(r.added.map((c: any) => c.title)).toEqual(['Dishes', 'Water the plants'])
    expect(r.summary).toContain('Already there: "dishes"')
    const [dishes, plants] = r.added
    expect((await ok('mayorly_chore', { action: 'update', chore_id: plants.id, title: 'Water the ferns' })).summary).toBe('The chore is now "Water the ferns".')
    // Another's name is refused, and said, rather than answered as if it had worked.
    expect(await call('mayorly_chore', { action: 'update', chore_id: plants.id, title: 'DISHES' })).toMatchObject({ error: true })
    expect((await ok('mayorly_list_chores')).chores.map((c: any) => c.title)).toEqual(['Dishes', 'Water the ferns'])
    expect((await ok('mayorly_chore', { action: 'done', chore_id: dishes.id })).chore.last_done).toBeTruthy()
    expect((await ok('mayorly_chore', { action: 'not_done', chore_id: dishes.id })).chore.last_done).toBeNull()
    await ok('mayorly_chore', { action: 'delete', chore_id: dishes.id })
    const list = await ok('mayorly_list_chores')
    expect(list.chores.map((c: any) => c.title)).toEqual(['Water the ferns'])
    // The desk is not touched, so no computer is made the active one.
    expect((await doc()).state.desk).toEqual(JSON.parse(JSON.stringify(mac.desk)))
    for (const bad of [{ action: 'add' }, { action: 'add', titles: ['   '] }, { action: 'done' }, { action: 'done', chore_id: dishes.id }, { action: 'update', chore_id: plants.id }]) expect((await call('mayorly_chore', bad)).error, JSON.stringify(bad)).toBe(true)
  })

  it('repeat on their days, in words, and are put off to another day', async () => {
    const { added: [bath, lamp] } = await ok('mayorly_chore', { action: 'add', title: 'Clean the bathroom every Sunday', titles: ['Fix the lamp'] })
    expect([bath, lamp]).toMatchObject([{ title: 'Clean the bathroom', repeat: 'every sunday' }, { title: 'Fix the lamp', repeat: 'one time', on_the_list: true }])
    const r = await ok('mayorly_chore', { action: 'update', chore_id: bath.id, repeat: 'every 3 days' })
    expect(r).toMatchObject({ summary: 'The chore is now "Clean the bathroom", every 3 days.', chore: { on_the_list: true } })
    const done = await ok('mayorly_chore', { action: 'done', chore_id: bath.id })
    expect(done.chore).toMatchObject({ on_the_list: false, repeat: 'every 3 days' })
    expect(done.summary).toMatch(/^"Clean the bathroom" is done, next on /)
    expect((await ok('mayorly_chore', { action: 'update', chore_id: lamp.id, day: '2031-02-03' })).chore).toMatchObject({ on_the_list: false, comes_up: '2031-02-03' })
    expect((await ok('mayorly_list_chores')).summary).toMatch(/^2 chores, 0 on the list now\./)
    expect((await ok('mayorly_chore', { action: 'done', chore_id: lamp.id })).summary).toBe('"Fix the lamp" is done and off the list.')
    expect((await ok('mayorly_list_chores')).chores).toHaveLength(1)
    expect((await ok('mayorly_chore', { action: 'not_done', chore_id: lamp.id })).chore.title).toBe('Fix the lamp')
    for (const bad of [{ repeat: 'whenever' }, { day: 'soon' }]) expect((await call('mayorly_chore', { action: 'update', chore_id: lamp.id, ...bad })).error, JSON.stringify(bad)).toBe(true)
  })

  it('come out of the tasks and go back to them, and add up only where that is said', async () => {
    const id = idOf('fix the sink')
    const r = await ok('mayorly_chore', { action: 'from_task', entry_id: id, repeat: 'every week' })
    expect(r).toMatchObject({ summary: '"fix the sink" is a chore now, every Monday, and no longer a task.', chore: { missed_ones_add_up: false, on_the_list: true } })
    expect((await doc()).state.entries.some((e: any) => e.id === id)).toBe(false)
    expect((await ok('mayorly_chore', { action: 'update', chore_id: r.chore.id, adds_up: true })).chore).toMatchObject({ missed_ones_add_up: true, repeat: 'every monday' })
    const back = await ok('mayorly_chore', { action: 'to_task', chore_id: r.chore.id, ledger: 'WRK' })
    expect(back.entry).toMatchObject({ title: 'fix the sink' })
    expect((await ok('mayorly_list_chores')).chores).toEqual([])
    const { added: [once] } = await ok('mayorly_chore', { action: 'add', title: 'Fix the lamp' })
    for (const bad of [{ action: 'update', chore_id: once.id, adds_up: true }, { action: 'from_task', entry_id: 'nobody' }, { action: 'to_task', chore_id: once.id, ledger: 'No such' }]) expect((await call('mayorly_chore', bad)).error, JSON.stringify(bad)).toBe(true)
  })

  it('are captured by name, as in the app, with how often in the words', async () => {
    expect((await ok('mayorly_capture', { text: 'chore: descale the kettle every month on the 1st' })).filed).toMatchObject({ kind: 'chore', title: 'descale the kettle' })
    expect((await ok('mayorly_list_chores')).chores).toMatchObject([{ title: 'descale the kettle', repeat: 'every month on the 1st', missed_ones_add_up: false }])
  })

  it('answers the rest that asked for one, from the chat', async () => {
    await ok('mayorly_chore', { action: 'add', title: 'Dishes' })
    await ok('mayorly_start', { task_id: idOf('send the invoice') })
    await ok('mayorly_control_desk', { action: 'skip' })
    const asked = await ok('mayorly_list_chores')
    expect(asked.asked_now).toEqual({ title: 'Dishes', done: false })
    const before = (await doc()).state.desk
    await ok('mayorly_chore', { action: 'done', chore_id: asked.chores[0].id })
    expect((await ok('mayorly_list_chores')).asked_now).toEqual({ title: 'Dishes', done: true })
    expect((await doc()).state.desk).toEqual(before)
    const list = await ok('mayorly_chore', { action: 'add', titles: Array.from({ length: 50 }, (_, i) => `One ${i}`) })
    expect(list.added).toHaveLength(50)
    // The dishes are done for good and take no place.
    const more = await ok('mayorly_chore', { action: 'add', title: 'Two', titles: Array.from({ length: 50 }, (_, i) => `Two ${i}`) })
    expect(more.added).toHaveLength(50)
    expect(more.summary).toContain('No room for 1 more')
    expect((await call('mayorly_chore', { action: 'add', title: 'One too many' })).error).toBe(true)
  })

  it('go by the device whose rest it is: it may ask for one where the account does not', async () => {
    const c = mac.settings.chores
    const steps: Action[] = [
      { type: 'chore/add', title: 'Dishes' }, { type: 'settings/update', patch: { chores: { ...c, on: false } } },
      { type: 'settings/scope', key: 'chores', scope: 'device' }, { type: 'settings/update', patch: { chores: { ...c, on: true } } }, { type: 'desk/skip' },
    ]
    mac = steps.reduce((s, a) => reduce(s, a, ctx()).state, mac)
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(accountCopy(mac))])
    const list = await ok('mayorly_list_chores')
    expect(list).toMatchObject({ asked_now: { title: 'Dishes', done: false }, settings: { on: false } })
    expect(list.summary).toBe('1 chore. Each rest asks for one, in turn, and once it is done for the next. MacBook, which runs the desk, has that for itself.')
  })
})

describe('settings', () => {
  it('changes the account\'s, group by group, in the form it reads them', async () => {
    const r = await ok('mayorly_update_settings', { timer: { focus_min: 30 }, calendar: { work_hours: { monday: ['09:00-12:00', '13:00-17:00'] }, work_ledgers: ['WRK'], session_max: 90 }, clerk: { may_start_ledgers: false, instructions_recipes: 'auto' } })
    expect(r.calendar).toMatchObject({ work_hours: { monday: ['09:00-12:00', '13:00-17:00'], tuesday: [] }, work_ledgers: ['WRK'], session_max: 90, time_zone: 'America/Chicago' })
    const s = (await doc()).state.settings
    expect(s).toMatchObject({ focusMin: 30, shortRestMin: 5, clerk: { createLedgers: false, consolidate: true, allow: { settings: 'ask', recipes: 'auto' } } })
    expect(s.calendar.hours[2]).toEqual([{ start: 540, end: 1020 }])
    // What it answers is what it takes back.
    const view = await ok('mayorly_get_settings')
    await ok('mayorly_update_settings', { timer: view.timer, chores: view.chores, calendar: view.calendar, clerk: view.clerk, computer: view.computer })
    expect((await doc()).state.settings).toEqual(s)
    expect((await ok('mayorly_update_settings', { chores: { pick: 'choose', keep_asking: false } })).chores).toEqual({ on: true, pick: 'choose', keep_asking: false })
    for (const bad of [{ calendar: { time_zone: 'Mars/Base' } }, { calendar: { your_hours: { monday: ['17:00-09:00'] } } }, { calendar: { session_min: 120, session_max: 60 } }, { timer: { focus_min: 0 } }, { computer: { hotkeys: { capture: 'N' } } }, {}]) expect((await call('mayorly_update_settings', bad)).error, JSON.stringify(bad)).toBe(true)
  })

  it('asks the active computer to change its own, which it does once', async () => {
    const r = await ok('mayorly_update_settings', { computer: { sound: false, auto_switch: { streamAd: false }, hotkeys: { capture: 'Alt+Shift+N' }, alarms: { work: 'bell' }, immersive_ground: 0.2 } })
    expect(r.asked_of).toBe('MacBook')
    const m = await onMac()
    expect(m.settings).toMatchObject({ sound: false, autoSwitch: { streamAd: false, streamDeath: true }, alarms: { work: { tone: 'bell' }, rest: { tone: 'classic' } }, immersive: { ground: 0.2 } })
    expect(m.settings.hotkeys).toMatchObject({ capture: 'Alt+Shift+N', deck: 'Alt+M' })
    const pc = reduce(emptyState(), { type: 'sync/replace', state: (await doc()).state }, ctx('pc-1')).state
    expect(pc.settings.sound).toBe(true)
    // The browser's triggers off for an hour, counted from when it was asked.
    await ok('mayorly_update_settings', { computer: { browser_triggers: { off_for_min: 60 } } })
    const until = Object.values((await onMac()).settings.webOff)
    expect(new Set(until).size).toBe(1)
    expect(Math.abs(until[0] - now - 60 * 60_000)).toBeLessThan(60_000)
  })

  it('turns the eye break on with its force mode, which is nothing without it', async () => {
    await ok('mayorly_update_settings', { computer: { eye_break: { force: true } } })
    expect((await onMac()).settings.eyes).toMatchObject({ on: true, force: true })
    await ok('mayorly_update_settings', { computer: { eye_break: { on: false, force: true } } })
    expect((await onMac()).settings.eyes).toMatchObject({ on: false, force: true })
  })

  it('says which are the same on every device, which the desk\'s device keeps to itself, and what a change reaches', async () => {
    // The Mac made Sound cues everyone's, off, and keeps to itself whether rests start on their own.
    const own = !mac.settings.autoStartRest
    const steps: Action[] = [{ type: 'settings/scope', key: 'sound', scope: 'universal' }, { type: 'settings/update', patch: { sound: false } }, { type: 'settings/scope', key: 'autoStartRest', scope: 'device' }, { type: 'settings/update', patch: { autoStartRest: own } }]
    mac = steps.reduce((s, a) => reduce(s, a, ctx()).state, mac)
    // Sent since by a PC that keeps its own sound: the account's is the one that stands.
    const sent = accountCopy(mac)
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify({ ...sent, settings: { ...sent.settings, sound: true } })])
    expect(await ok('mayorly_get_settings')).toMatchObject({ computer: { sound: false }, same_on_every_device: ['sound'], timer: { auto_start_rest: !own }, kept_to_itself: { device: 'MacBook', timer: { auto_start_rest: own } } })

    const r = await ok('mayorly_update_settings', { timer: { focus_min: 40, auto_start_rest: !own }, computer: { sound: true, tips: { on: false } } })
    expect(r.summary).toContain('MacBook keeps auto_start_rest to itself')
    expect(r.summary).toContain('changed for all of them at their next sync, but for one that keeps its own: sound.')
    const m = await onMac()
    expect(m.settings).toMatchObject({ focusMin: 40, autoStartRest: own, sound: true, tips: { on: false } })
    // It is so on the PC too, from the account and not by way of the Mac, but for the tips, which are the Mac's alone.
    for (const state of [(await doc()).state, accountCopy(m)]) {
      const pc = reduce(emptyState(), { type: 'sync/replace', state }, ctx('pc-1')).state
      expect(pc.settings).toMatchObject({ focusMin: 40, autoStartRest: !own, sound: true, tips: { on: true } })
    }
    // Only what is the same everywhere: nobody in particular is asked.
    expect(await ok('mayorly_update_settings', { computer: { sound: false } })).toMatchObject({ asked_of: 'every device', summary: expect.not.stringContaining('Asked') })
    expect((await doc()).state.common).toEqual({ sound: false })
  })

  it('asks the active computer alone for what it keeps to itself, though the others share it', async () => {
    const steps: Action[] = [{ type: 'settings/scope', key: 'sound', scope: 'universal' }, { type: 'settings/scope', key: 'trayTimer', scope: 'universal' }, { type: 'settings/scope', key: 'sound', scope: 'device' }]
    mac = steps.reduce((s, a) => reduce(s, a, ctx()).state, mac)
    await pool.query('UPDATE states SET state = $2 WHERE user_id = $1', [user, JSON.stringify(accountCopy(mac))])
    expect((await ok('mayorly_get_settings')).kept_to_itself).toEqual({ device: 'MacBook', computer_settings: ['sound'] })
    const tray = !mac.settings.trayTimer
    const r = await ok('mayorly_update_settings', { computer: { sound: false, menu_bar_timer: tray } })
    expect(r.asked_of).toBe('MacBook')
    expect(r.summary).toMatch(/^Asked MacBook to change its own settings;.*for one that keeps its own: menu_bar_timer\.$/)
    expect((await onMac()).settings).toMatchObject({ sound: false, trayTimer: tray })
    expect(reduce(emptyState(), { type: 'sync/replace', state: (await doc()).state }, ctx('pc-1')).state.settings).toMatchObject({ sound: true, trayTimer: tray })
    // Asked of all, it is for all.
    await ok('mayorly_update_settings', { computer: { sound: false }, apply_computer_to: 'every_computer' })
    expect((await doc()).state.common).toMatchObject({ sound: false })
  })
})

describe('API keys', () => {
  // Made up for this test, in the form of an Anthropic key.
  const KEY = `sk-ant-api03-${'t'.repeat(40)}9xYz`

  it('adds one a device can open, never shows it whole, and removes it everywhere', async () => {
    expect((await ok('mayorly_list_api_keys')).keys).toEqual([])
    const added = await call('mayorly_add_api_key', { api_key: KEY })
    expect(added.error, added.text).toBe(false)
    expect(added.text).not.toContain(KEY)
    expect(added.data.key).toMatchObject({ provider: 'Anthropic Claude', ends_with: '9xYz' })
    await ok('mayorly_add_api_key', { api_key: KEY })
    expect((await ok('mayorly_list_api_keys')).keys).toHaveLength(1)
    // Nothing in the database holds it in the open.
    expect(JSON.stringify((await pool.query('SELECT * FROM vault_items')).rows)).not.toContain(KEY)

    // A device signs in, takes the vault's key from the server, and opens what is there.
    const { rows } = await pool.query<{ token_version: number }>('SELECT token_version FROM users WHERE id = $1', [user])
    const headers = { authorization: `Bearer ${await issueToken(user, rows[0].token_version)}` }
    const get = async (path: string) => (await app.request(`${BASE}${path}`, { headers })).json() as Promise<any>
    const { keys } = await get('/vault/escrow')
    const k = { enc: vault.fromBase64(keys.enc), id: vault.fromBase64(keys.id) }
    const v = await get('/vault')
    expect(await vault.checks(k, v.vault.check)).toBe(true)
    const here = (await vault.incoming(k, [], v.items)).add
    expect(here).toMatchObject([{ provider: 'anthropic', key: KEY }])

    now += 60_000
    await ok('mayorly_remove_api_key', { key_id: added.data.key.id })
    expect((await ok('mayorly_list_api_keys')).keys).toEqual([])
    expect((await vault.incoming(k, here, (await get('/vault')).items)).drop).toMatchObject([{ key: KEY }])
    // Added again after a removal, it lives again.
    now += 60_000
    await ok('mayorly_add_api_key', { api_key: KEY })
    expect((await ok('mayorly_list_api_keys')).keys).toHaveLength(1)
    expect((await call('mayorly_add_api_key', { api_key: 'not a key' })).error).toBe(true)
  })

  it('leaves a vault alone that only a passphrase opens', async () => {
    await pool.query('DELETE FROM vault_escrow WHERE user_id = $1', [user])
    const r = await call('mayorly_add_api_key', { api_key: `sk-ant-api03-${'u'.repeat(44)}` })
    expect(r.error).toBe(true)
    expect(r.text).toContain('passphrase')
  })
})
