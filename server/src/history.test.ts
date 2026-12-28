import { randomUUID } from 'node:crypto'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./db.js', () => import('./test/db.js'))

const { app } = await import('./app.js')
const { issueToken } = await import('./auth.js')
const { balance, emptyState, reduce } = await import('./connector/core.js')
const { pool } = await import('./db.js')
const { accountsOf, copiesOf, dayOf, KEPT, putBack, PUT_BACK_BY } = await import('./history.js')
const { BASE, makeUser } = await import('./test/flow.js')
const { writeNext } = await import('./write.js')
const { history } = await import('../scripts/history.js')
const { SyncClient } = await import('../../src/shared/sync-client')
type MayorlyState = ReturnType<typeof emptyState>
type Action = Parameters<typeof reduce>[1]

const push = async (user: string, baseRevision: number, state: unknown) =>
  app.request(`${BASE}/sync/state`, { method: 'PUT', headers: { Authorization: `Bearer ${await issueToken(user, 0)}` }, body: JSON.stringify({ baseRevision, state, device: 'mac-1' }) })
/** The account was last written this many days ago. */
const age = (user: string, days: number) => pool.query(`UPDATE states SET updated_at = now() - make_interval(days => $2) WHERE user_id = $1`, [user, days])
const doc = (title: string) => ({ schema: 3, entries: [{ title }] })
const now = async (user: string) => (await pool.query<{ revision: number; state: any; device: string }>('SELECT revision, state, device FROM states WHERE user_id = $1', [user])).rows[0]
const ago = (days: number) => dayOf(new Date(Date.now() - days * 86_400_000))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('what an account was on the days before', () => {
  it('is kept once a day: what the day left, as the first write of the next one comes', async () => {
    const user = await makeUser()
    await push(user, 0, doc('dishes'))
    await push(user, 1, doc('dishes and ferns'))
    expect(await copiesOf(pool, user)).toEqual([])
    await age(user, 3)
    expect((await push(user, 2, doc('dentist'))).status).toBe(200)
    await push(user, 3, doc('dentist at nine'))
    const copies = await copiesOf(pool, user)
    expect(copies).toMatchObject([{ revision: 2, day: ago(3), why: 'day', device: 'mac-1', bytes: JSON.stringify(doc('dishes and ferns')).length }])
    expect(copies[0].packed).toBeGreaterThan(0)
  })

  it('is kept too when the first write is an agent\'s, and not when that is refused', async () => {
    const user = await makeUser()
    await push(user, 0, doc('dishes'))
    await age(user, 1)
    await expect(writeNext(user, 'connector:Claude', () => { throw new Error('no such entry') })).rejects.toThrow()
    await writeNext(user, 'connector:Claude', () => ({ doc: null, result: 0 }))
    // A push from a revision that is not the last any more changes no day either.
    expect((await push(user, 0, doc('old'))).status).toBe(409)
    expect(await copiesOf(pool, user)).toEqual([])
    await writeNext(user, 'connector:Claude', () => ({ doc: doc('ferns'), result: 0 }))
    expect(await copiesOf(pool, user)).toMatchObject([{ revision: 1, day: ago(1) }])
  })

  it('goes back thirty copies and no further, each account\'s own', async () => {
    const [user, other] = [await makeUser(), await makeUser()]
    await push(other, 0, doc('theirs'))
    await age(other, 1)
    await push(other, 1, doc('theirs again'))
    for (let i = 0; i < KEPT + 5; i++) {
      await push(user, i, doc(`day ${i}`))
      await age(user, 1)
    }
    const copies = await copiesOf(pool, user)
    expect(copies).toHaveLength(KEPT)
    expect([copies[0].revision, copies.at(-1)!.revision]).toEqual([KEPT + 4, 5])
    expect(await copiesOf(pool, other)).toHaveLength(1)
  })

  it('goes with the account', async () => {
    const user = await makeUser()
    await push(user, 0, doc('dishes'))
    await age(user, 1)
    await push(user, 1, doc('ferns'))
    expect(await copiesOf(pool, user)).toHaveLength(1)
    await app.request(`${BASE}/account`, { method: 'DELETE', headers: { Authorization: `Bearer ${await issueToken(user, 0)}` } })
    expect((await pool.query('SELECT 1 FROM state_history WHERE user_id = $1', [user])).rows).toEqual([])
  })
})

describe('putting one back', () => {
  it('is a new revision, and what was there is kept', async () => {
    const user = await makeUser()
    await push(user, 0, doc('洗碗 and 🪴'))
    await age(user, 2)
    await push(user, 1, doc('nothing left'))
    expect(await putBack(pool, user, 1)).toEqual({ revision: 3 })
    expect(await now(user)).toEqual({ revision: 3, state: doc('洗碗 and 🪴'), device: PUT_BACK_BY })
    const copies = await copiesOf(pool, user)
    expect(copies.map((c) => [c.revision, c.why])).toEqual([[2, 'before-restore'], [1, 'day']])
    // And that can be put back in turn.
    expect(await putBack(pool, user, 2)).toEqual({ revision: 4 })
    expect((await now(user)).state).toEqual(doc('nothing left'))
  })

  it('does nothing for a day there is no copy of, or of another account', async () => {
    const [user, other] = [await makeUser(), await makeUser()]
    await push(other, 0, doc('theirs'))
    await age(other, 1)
    await push(other, 1, doc('theirs again'))
    await push(user, 0, doc('mine'))
    expect(await putBack(pool, user, 1)).toBeNull()
    expect(await putBack(pool, user, 9)).toBeNull()
    expect(await now(user)).toMatchObject({ revision: 1, state: doc('mine') })
  })

  it('finds the account by its id or its address', async () => {
    const user = await makeUser('Fern.Keeper@example.com')
    await push(user, 0, doc('ferns'))
    expect(await accountsOf(pool, 'fern.keeper@example.com')).toMatchObject([{ id: user, revision: 1 }])
    expect(await accountsOf(pool, user)).toMatchObject([{ id: user, bytes: JSON.stringify(doc('ferns')).length }])
    expect(await accountsOf(pool, 'nobody@example.com')).toEqual([])
  })

  it('is asked for by name, and says nothing of what is in an account', async () => {
    const said: string[] = []
    const run = async (...args: string[]) => {
      said.length = 0
      return [await history(args, pool, (line) => said.push(line)), said.join('\n')] as const
    }
    const user = await makeUser('dish.washer@example.com')
    await push(user, 0, doc('call the dentist'))
    await age(user, 1)
    expect((await run('dish.washer@example.com'))[1]).toContain('No copies yet')
    await push(user, 1, doc('ferns'))
    const [code, list] = await run('Dish.Washer@example.com')
    expect([code, list]).toEqual([0, expect.stringMatching(new RegExp(`^Account ${user}\nNow: revision 2, 1 kB, written .* UTC\n  ${ago(1)}  revision 1, 1 kB \\(1 kB packed\\), written .* UTC$`))])
    expect(await run(user, '--put-back', '7')).toEqual([1, 'There is no copy of revision 7.'])
    expect((await run(user, '--put-back', '1'))[1]).toContain('as revision 3')
    const [, after] = await run(user)
    expect(after).toContain('kept before another was put back')
    expect(after + list).not.toMatch(/dentist|ferns|example/)
    expect((await run('nobody@example.com'))[0]).toBe(1)
    for (const args of [[], [user, '--put-back'], [user, '--put-back', 'x'], [user, 'delete'], ['--put-back', '1'], [user, '--put-back', '1', '2']]) expect((await run(...args))[0]).toBe(2)
    // Two that signed up with one address, by Google and by Apple before their mails were joined: neither is guessed.
    await pool.query(`INSERT INTO users (google_id, email) VALUES ('g-other', 'dish.washer@example.com')`)
    const [both, which] = await run('dish.washer@example.com')
    expect([both, which.split('\n').length]).toEqual([1, 3])
  })

  it('reaches the devices, which keep the time they have, and a task cleared since is open again with its coins still to earn', async () => {
    const user = await makeUser()
    const token = await issueToken(user, 0)
    const device = (id: string) => {
      const subs = new Set<(s: MayorlyState) => void>()
      const d = {
        state: emptyState(),
        deviceId: id,
        at: Date.now() - 40 * 3_600_000,
        dispatch(...actions: Action[]) {
          for (const a of actions) d.state = reduce(d.state, a, { now: d.at, newId: randomUUID, random: () => 0.5, device: id }).state
          for (const f of subs) f(d.state)
        },
        act: (a: Action) => d.dispatch({ type: 'desk/claim', name: id }, a),
        snapshot() {},
        on: (f: (s: MayorlyState) => void) => (subs.add(f), () => void subs.delete(f)),
      }
      const sync = new SyncClient(d, BASE, { hash: (t) => t, loadMark: () => null, saveMark: () => {}, newDevice: () => `${id}-sync` }, () => {})
      return Object.assign(d, { sync })
    }
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => app.request(url, init))
    const [mac, phone] = [device('mac-1'), device('phone-1')]
    const inStep = async (d: typeof mac) => {
      d.sync.poke()
      // It may have something to say in turn: the time it knows of and the copy did not.
      await vi.waitFor(async () => expect(d.sync.current()).toMatchObject({ phase: 'idle', revision: (await now(user)).revision }), { timeout: 5_000 })
    }
    try {
      mac.act({ type: 'ledger/create', name: 'Home', criterion: 'The house' } as Action)
      mac.act({ type: 'entry/capture', text: 'water the ferns' })
      mac.act({ type: 'entry/capture', text: 'call the dentist' })
      mac.sync.setSession(token)
      await vi.waitFor(async () => expect((await now(user))?.revision).toBe(1), { timeout: 3_000 })
      await age(user, 1)
      // The next day an hour goes by on the desk, and then everything on the list is lost, on every device.
      mac.at += 24 * 3_600_000
      mac.act({ type: 'desk/select', entryId: mac.state.entries[0].id })
      for (let i = 0; i < 70; i++) {
        mac.at += 60_000
        mac.dispatch({ type: 'desk/tick' })
      }
      mac.act({ type: 'desk/standDown' } as Action)
      const cleared = mac.state.entries[0].title
      mac.act({ type: 'entry/complete', id: mac.state.entries[0].id })
      const coins = balance(mac.state)
      expect(coins).toBeGreaterThan(0)
      const spent = (s: MayorlyState) => s.segments.filter((x) => x.kind === 'focus').reduce((n, x) => n + (x.end! - x.start), 0)
      const time = spent(mac.state)
      expect(time).toBeGreaterThan(40 * 60_000)
      for (const e of [...mac.state.entries]) mac.act({ type: 'entry/delete', id: e.id } as Action)
      mac.act({ type: 'trash/empty' } as Action)
      await mac.sync.flush()
      phone.sync.setSession(token)
      await inStep(mac)
      await inStep(phone)
      expect([mac.state.entries, phone.state.entries]).toEqual([[], []])

      expect(await putBack(pool, user, 1)).not.toBeNull()
      for (const d of [mac, phone, mac, phone]) await inStep(d)
      for (const d of [mac, phone]) {
        expect(d.state.entries.map((e) => e.title).sort()).toEqual(['call the dentist', 'water the ferns'])
        // Its harvest went back with it: cleared again, it pays as it did.
        expect([spent(d.state), balance(d.state), d.state.entries.find((e) => e.title === cleared)!.tomatoes]).toEqual([time, 0, coins])
      }
      // They come to rest: nobody goes on writing.
      const { revision } = await now(user)
      for (const d of [mac, phone]) await inStep(d)
      expect((await now(user)).revision).toBe(revision)
    } finally {
      for (const d of [mac, phone]) d.sync.setSession(null)
    }
  })
})
