import { randomUUID } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
vi.mock('./db.js', () => import('./test/db.js'))
const { app } = await import('./app.js')
const { pool } = await import('./db.js')
const { issueToken, revokeAll } = await import('./auth.js')
const { makeUser } = await import('./test/flow.js')
const { emptyState, reduce } = await import('./connector/core.js')
const { hold } = await import('./live.js')
const { smallView } = await import('./small.js')
const { shownOf } = await import('../../src/phone/course')
const { deviceOf } = await import('./sessions.js')
type State = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]
async function world(device = 'phone-desk') {
  const user = await makeUser(), token = await issueToken(user, 0), now = Date.now()
  let state = emptyState()
  const step = (a: Action, at = now) => { state = reduce(state, a, { now: at, device, newId: randomUUID, random: () => 0.5 }).state }
  step({ type: 'settings/update', patch: { calendar: { ...state.settings.calendar, tz: 'America/New_York' }, autoStartRest: true, autoStartFocus: true } })
  step({ type: 'desk/claim', name: 'Kitchen' })
  for (const text of ['Water the ferns', 'Sweep']) step({ type: 'entry/capture', text })
  const save = () => pool.query('INSERT INTO states (user_id, revision, state) VALUES ($1, 1, $2) ON CONFLICT (user_id) DO UPDATE SET state = $2', [user, JSON.stringify(state)])
  await save()
  const request = (body?: object) => app.request('/small', { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json', 'X-Mayorly-Device': 'watchos;Kitchen%20watch', 'x-real-ip': `test-${user}` }, ...(body ? { body: JSON.stringify(body) } : {}) })
  const press = async (action: string, more = {}) => {
    const r = await request({ id: randomUUID(), do: action, ...more }); expect(r.status).toBe(200)
    return r.json() as Promise<ReturnType<typeof smallView> & { said: string }>
  }
  const read = async () => (await pool.query<{ state: State }>('SELECT state FROM states WHERE user_id = $1', [user])).rows[0].state
  return { user, token, now, step, save, request, press, read, state: () => state }
}
describe('small devices', () => {
  it('reads the owner, flow and lock screen course without writing', async () => {
    const w = await world(); w.step({ type: 'desk/select', entryId: w.state().entries[0].id }); await w.save()
    const before = await w.read(), view = await (await w.request()).json() as ReturnType<typeof smallView>
    expect(view.zone).toBe('America/New_York')
    expect(view.desk).toMatchObject({ state: 'running', title: 'Water the ferns', device: 'Kitchen' })
    expect(view.tasks).toHaveLength(2)
    expect(view.blocks.map((b: { title: string }) => b.title)).toEqual(shownOf(before, view.made, 'phone-desk')!.show.blocks!.map((b) => b.title))
    expect(await w.read()).toEqual(before)
    expect(deviceOf('watchos;Kitchen%20watch')).toEqual({ name: 'Kitchen watch', system: 'watchos' })
    expect(deviceOf('visionos;Headset').system).toBe('visionos')
  })
  it('starts, pauses, resumes, skips a rest and clears what was shown as the owner', async () => {
    const w = await world(), first = w.state().entries[0].id
    expect((await w.press('start', { task: first })).desk.state).toBe('running')
    expect((await w.press('pause')).desk.state).toBe('paused')
    expect((await w.press('resume')).desk.state).toBe('running')
    expect((await w.read()).desk.device?.id).toBe('phone-desk')
    w.step({ type: 'desk/select', entryId: first }); w.step({ type: 'desk/skip' }); await w.save()
    expect((await w.press('skip')).desk.kind).toBe('focus')
    expect((await w.press('done', { of: first })).tasks.some((t) => t.id === first)).toBe(false)
  })
  it('clears a named task, adds a line once across other presses, and declines undo', async () => {
    const w = await world(), id = w.state().entries[1].id
    await w.press('done', { task: id }); expect((await w.read()).entries.find((e) => e.id === id)?.doneAt).not.toBeNull()
    const p = { id: randomUUID(), do: 'add', line: 'Wash the pots' }
    const [a, b] = await Promise.all([w.request(p), w.request(p)]), answer = await a.json()
    expect(await b.json()).toEqual(answer)
    await w.press('add', { line: 'Another' }); expect(await (await w.request(p)).json()).toEqual(answer)
    expect((await w.read()).entries.filter((e) => e.title === 'Wash the pots')).toHaveLength(1)
    expect((await w.press('undo')).said).toBe('Undo is available in the main app.')
  })
  it('does not clear a different desk or accept an absent guard', async () => {
    const w = await world(), [a, b] = w.state().entries
    await w.press('start', { task: b.id })
    for (const more of [{ of: a.id }, {}]) {
      expect((await w.press('done', more)).said).toBe('The desk has changed.')
      expect((await w.read()).entries.every((e) => e.doneAt === null)).toBe(true)
    }
  })
  it('keeps a sleeping computer as owner without counting its absence', async () => {
    const device = `mac-${randomUUID()}`, w = await world(device), ago = w.now - 60 * 60_000
    w.step({ type: 'desk/select', entryId: w.state().entries[0].id }, ago)
    vi.useFakeTimers(); vi.setSystemTime(ago + 60_000)
    hold(w.user, 'mac', { computer: device, clock: ago + 60_000 })!.end()
    vi.useRealTimers(); await w.save(); await w.press('pause')
    const state = await w.read()
    expect(state.desk.device?.id).toBe(device); expect(state.desk.status).toBe('paused'); expect(state.tokens).toHaveLength(0)
  })
  it('refuses signed-out sessions, invalid presses and bodies over 4 KB', async () => {
    const w = await world()
    expect((await w.request({ do: 'start', id: 'no' })).status).toBe(400)
    expect((await w.request({ do: ['start'], id: randomUUID() })).status).toBe(400)
    expect((await w.request({ do: 'add', id: randomUUID(), line: 'x'.repeat(5000) })).status).toBe(413)
    await revokeAll(w.user)
    expect((await w.request()).status).toBe(401)
    expect((await w.request({ do: 'pause', id: randomUUID() })).status).toBe(401)
  })
  it('lets an iPhone session make a one-time link code', async () => {
    const w = await world()
    const made = await app.request('/auth/link', { method: 'POST', headers: { authorization: `Bearer ${w.token}`, 'X-Mayorly-Device': 'ios;iPhone' } })
    expect(made.status).toBe(200)
    const { code } = await made.json() as { code: string }
    const claim = () => app.request('/auth/link/claim', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code }) })
    expect((await claim()).status).toBe(200); expect((await claim()).status).toBe(400)
  })
  it('bounds the flow and says dates in the account zone', async () => {
    const w = await world()
    for (let i = 0; i < 35; i++) w.step({ type: 'entry/capture', text: `Task ${i}` })
    w.step({ type: 'entry/update', id: w.state().entries[0].id, patch: { due: Date.UTC(2030, 0, 2, 2), level: 1 } })
    await w.save()
    const view = await (await w.request()).json() as ReturnType<typeof smallView>
    expect(view.tasks).toHaveLength(30)
    expect(view.tasks[0]).toMatchObject({ due: 'Tue, Jan 1', priority: 1 })
    expect((await w.press('start')).desk.state).toBe('running')
  })

  it('limits both account and address calls', async () => {
    const w = await world()
    for (let i = 0; i < 120; i++) expect((await w.request()).status).toBe(200)
    expect((await w.request()).status).toBe(429)
    // Address limits apply before authentication, so random invalid tokens cannot evade them.
    const headers = { 'x-real-ip': `address-${randomUUID()}` }
    for (let i = 0; i < 240; i++) expect((await app.request('/small', { headers })).status).toBe(401)
    expect((await app.request('/small', { headers })).status).toBe(429)
  })

  it('keeps the same answer after cleaning text the database cannot store', async () => {
    const w = await world(), press = { id: randomUUID(), do: 'add', line: 'Bad\u0000 text' }
    const first = await w.request(press)
    expect(first.status).toBe(200)
    expect(await (await w.request(press)).json()).toEqual(await first.json())
  })

  it('shows and clears the chore a rest asks for without clearing the task behind it', async () => {
    const w = await world()
    w.step({ type: 'chore/add', title: 'Dishes' })
    w.step({ type: 'desk/select', entryId: w.state().entries[0].id })
    w.step({ type: 'desk/skip' })
    await w.save()
    const view = await (await w.request()).json() as ReturnType<typeof smallView>
    expect(view.chore?.title).toBe('Dishes')
    expect(view.desk.of).toBe(view.chore!.id)
    expect((await w.press('done', { of: view.chore!.id })).chore).toBeNull()
    expect((await w.read()).entries.every((e) => e.doneAt === null)).toBe(true)
  })

})
