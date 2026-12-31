import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyState, reduce, type Action, type Ctx, type MayorlyState } from '../core/index'
import { firstLine, OFFERS, withHours } from '../shared/welcome'

let state: MayorlyState = emptyState()
let session: string | null = null
let n = 0
const ctx: Ctx = { now: Date.UTC(2026, 11, 28, 15), newId: () => `id${++n}`, random: () => 0.5, device: 'phone-test' }
const act = (a: Action) => void (state = reduce(state, a, ctx).state)
vi.mock('./account', () => ({ sessionToken: () => session }))
vi.mock('./store', () => ({ act: (a: Action) => act(a), current: () => state }))

const kept = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) })
const { endWelcome, openWelcome, pickOffer, pickOwn, toStep, welcomeDue } = await import('./welcome')

beforeEach(() => {
  state = emptyState()
  session = null
  kept.clear()
})

describe('the welcome on the phone', () => {
  it('is for somebody with nothing here, once', () => {
    expect(welcomeDue(state)).toBe('parts')
    openWelcome()
    endWelcome()
    expect(welcomeDue(state)).toBeNull()
  })
  it('waits for nobody who is signed in: their account is on its way', () => {
    session = 'made up'
    expect(welcomeDue(state)).toBeNull()
  })
  it('makes the ledgers as the last screen comes, and the hours of the job find theirs', () => {
    openWelcome()
    pickOffer('Work', true)
    pickOffer('Home', true)
    pickOffer('Study', true)
    pickOffer('Study', false)
    pickOwn({ name: 'Garden', belongs: 'Beds and ferns.' }, true)
    toStep('hours')
    expect(state.ledgers).toHaveLength(0)
    // Closed here, it begins again where the ledgers are picked.
    expect(welcomeDue(state)).toBe('parts')
    act({ type: 'settings/update', patch: { calendar: withHours(state, 'job')! } })
    toStep('first')
    expect(state.ledgers.map((l) => l.name)).toEqual(['Work', 'Home', 'Garden'])
    expect(state.settings.calendar.work.ledgerIds).toEqual([state.ledgers[0].id])
    expect(firstLine(state.ledgers)).toBe('work: send the invoice ~20')
    toStep('hours')
    toStep('first')
    expect(state.ledgers).toHaveLength(3)
  })
  it('starts a ledger called Work for a job by day that nothing was picked for, where its tasks are planned in its hours', () => {
    openWelcome()
    pickOffer('Home', true)
    toStep('hours')
    const job = withHours(state, 'job')!
    act({ type: 'settings/update', patch: { calendar: { ...job, work: { ...job.work, tasks: 'inside' } } } })
    expect(state.settings.calendar.work.ledgerIds).toEqual([])
    toStep('first')
    expect(state.ledgers.map((l) => l.name)).toEqual(['Work', 'Home'])
    expect(state.settings.calendar.work.ledgerIds).toEqual([state.ledgers[0].id])
  })
  it('makes no second Home where an account just brought one', () => {
    openWelcome()
    pickOffer('Home', true)
    toStep('hours')
    act({ type: 'ledger/create', name: 'Home', criterion: OFFERS[1].belongs, glyph: 'house' })
    toStep('first')
    expect(state.ledgers.map((l) => l.name)).toEqual(['Home'])
  })
  it('left on the first screen, makes nothing of what was only tapped', () => {
    openWelcome()
    pickOffer('Home', true)
    endWelcome()
    expect(state.ledgers).toHaveLength(0)
  })
})
