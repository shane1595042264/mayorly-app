import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type Ctx, type MayorlyState } from '../../../core/index'
import { withHours } from '../../../shared/welcome'

let state: MayorlyState = emptyState()
let n = 0
const ctx: Ctx = { now: Date.UTC(2026, 11, 28, 15), newId: () => `id${++n}`, random: () => 0.5, device: 'mac' }
const act = (a: Action) => void (state = reduce(state, a, ctx).state)
// What a page sends is not in its state at once: the shell answers a moment later.
let sent: Action[] = []
const arrive = () => sent.splice(0).forEach(act)
vi.mock('../store', () => ({ dispatch: (a: Action) => void sent.push(a), current: () => state }))
vi.mock('../bridge', () => ({ bridge: { signIn: async () => {} } }))
vi.mock('./glyphs', () => ({ localGlyph: () => 'plant' }))

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
const load = async () => (vi.resetModules(), await import('./welcome'))

beforeEach(() => {
  state = emptyState()
  sent = []
  kept.clear()
})

describe('the welcome on a computer', () => {
  it('makes the ledgers as its last step comes, once, and none that a sign-in brought meanwhile', async () => {
    const w = await load()
    w.openWelcome()
    w.toStep('ledgers')
    w.pick({ offers: ['Home', 'Study'] })
    w.toStep('hours')
    w.toStep('here')
    expect(sent).toEqual([])
    // Signed in here, and the account has a Home of its own.
    act({ type: 'ledger/create', name: 'home', criterion: 'the house', glyph: 'house' })
    w.toStep('keys')
    w.makePicked()
    // The first line, and the end, before the shell has answered.
    w.coach({ at: 'write', had: new Set() })
    w.endWelcome()
    arrive()
    expect(state.ledgers.map((l) => l.name)).toEqual(['home', 'Study'])
    expect(w.welcomeDue(state)).toBeNull()
  })

  it('goes on with what was picked after Mayorly was closed in the middle of it', async () => {
    const before = await load()
    before.openWelcome()
    before.toStep('ledgers')
    before.pick({ offers: ['Home'] })
    before.toStep('here')
    const w = await load()
    expect([w.welcomeDue(state), w.welcomeNow().picked.offers]).toEqual(['here', ['Home']])
    // Whoever has the tasks of the job planned in its hours, as it was for all until 2026-12-31.
    const job = withHours(state, 'job')!
    act({ type: 'settings/update', patch: { calendar: { ...job, work: { ...job.work, tasks: 'inside' } } } })
    w.openWelcome('here')
    // Left there: what was gone on from is meant, and the job has a ledger to be done in.
    w.endWelcome()
    arrive()
    expect(state.ledgers.map((l) => l.name)).toEqual(['Work', 'Home'])
    expect(state.settings.calendar.work.ledgerIds).toEqual([state.ledgers[0].id])
    expect((await load()).welcomeNow().picked.offers).toEqual([])
  })

  it('left where they are picked, makes nothing of what was only pressed', async () => {
    const w = await load()
    w.openWelcome()
    w.toStep('ledgers')
    w.pick({ offers: ['Home'] })
    w.endWelcome()
    expect(sent).toEqual([])
    w.openWelcome()
    expect(w.welcomeNow().picked.offers).toEqual([])
  })
})
