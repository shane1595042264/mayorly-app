import { afterEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'

const token = vi.hoisted(() => ({ is: 'made-up' as string | null }))
const toasts = vi.hoisted(() => [] as string[])
vi.mock('./account', () => ({ sessionToken: () => token.is }))
vi.mock('./platform', () => ({ web: false, API_URL: 'https://api.test', native: true }))
vi.mock('./store', () => ({ current: () => ({ ledgers: [] }) }))
vi.mock('./toast', () => ({ showToast: (text: string) => toasts.push(text) }))

import { askShares, startGuests } from './share'

afterEach(() => { vi.unstubAllGlobals(); token.is = 'made-up' })

describe('sharing a ledger from the phone', () => {
  it('asks with the phone’s own session, and says in a sentence what came in the way', async () => {
    const asked: [string, string | undefined, string | undefined, unknown][] = []
    let answer = () => Response.json({ shares: [{ ledgerId: 'l', url: 'https://x.test/list#t', edit: true, notes: false }] })
    vi.stubGlobal('fetch', async (url: string, o: RequestInit) => { asked.push([url, o.method, o.body as string | undefined, (o.headers as Record<string, string>).Authorization]); return answer() })
    expect(await askShares({ do: 'set', ledgerId: 'l', edit: true, notes: false })).toMatchObject({ shares: [{ ledgerId: 'l' }] })
    expect(asked).toEqual([['https://api.test/shares/l', 'PUT', '{"edit":true,"notes":false}', 'Bearer made-up']])
    answer = () => new Response('', { status: 401 })
    expect(await askShares({ do: 'list' })).toEqual({ error: 'The sign-in has ended. Sign in again.' })
    answer = () => { throw new TypeError('offline') }
    expect(await askShares({ do: 'list' })).toEqual({ error: 'Mayorly could not be reached. Try again with a connection.' })
    token.is = null
    expect(await askShares({ do: 'list' })).toEqual({ error: 'This phone is signed out.' })
  })
  it('says what a guest added as it arrives, and nothing of what is added or put back here', () => {
    let n = 0
    const step = (s: MayorlyState, ...as: Action[]) => as.reduce((x, a) => reduce(x, a, { now: Date.now(), newId: () => `n${++n}`, random: () => 0.5, device: 'phone-1' }).state, s)
    const home = step(emptyState(), { type: 'ledger/create', name: 'Groceries', criterion: 'x' } as Action)
    const id = home.ledgers[0].id
    const subs: ((s: MayorlyState) => void)[] = []
    const engine = { state: home, on: (f: (s: MayorlyState) => void) => { subs.push(f); return () => {} } }
    const to = (s: MayorlyState) => { engine.state = s; subs.forEach((f) => f(s)) }
    startGuests(engine as never)
    to(step(engine.state, { type: 'entry/add', title: 'Eggs', ledgerId: id, estimateMin: null }))
    expect(toasts).toEqual([])
    to(step(engine.state, { type: 'entry/add', title: 'Milk', ledgerId: id, estimateMin: null, id: 'share-a', by: 'Sam' }))
    expect(toasts).toEqual(['Sam added Milk to Groceries'])
    to(step(engine.state, { type: 'entry/delete', id: 'share-a' }))
    to(step(engine.state, { type: 'entry/restore', id: 'share-a' }))
    expect(toasts).toHaveLength(1)
  })
})
