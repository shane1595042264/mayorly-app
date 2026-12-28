import { describe, expect, it } from 'vitest'
import type { SyncStatus } from './sync-client'
import { fullWords, petOfSync, saidOf, syncTrouble } from './synctrouble'

const NOW = Date.UTC(2026, 11, 28, 15)
const DAY = 86_400_000
const st = (p: Partial<SyncStatus>): SyncStatus => ({ phase: 'error', at: null, revision: 3, ...p })
const when = (at: number) => `T-${Math.round((NOW - at) / 3_600_000)}`

describe('what stands between this computer and the account', () => {
  it('is nothing while it works, while one try failed, and while nobody is signed in', () => {
    for (const s of [st({ phase: 'idle', at: NOW }), st({ phase: 'syncing' }), st({ message: 'fetch failed' }), st({ phase: 'off' })]) expect(syncTrouble(s, when)).toBeNull()
  })

  it('is said with why, since when and what becomes of what is done here', () => {
    expect(syncTrouble(st({ message: 'fetch failed', failingSince: NOW - 3 * 3_600_000 }), when)).toEqual({
      kind: 'failing', since: NOW - 3 * 3_600_000, again: true, title: 'Nothing gets through to your account',
      text: 'The server does not answer. Since T-3. What you do here is kept, and goes there as soon as it can.',
    })
    expect(syncTrouble(st({ message: 'pull 503', failingSince: NOW }), when)!.text).toMatch(/^The server answered with an error \(503\)\. Since/)
    expect(syncTrouble(st({ message: 'This account is 33 MB.', refusedSince: NOW - DAY }), when)).toMatchObject({ kind: 'refused', text: 'This account is 33 MB. Since T-24.', again: true })
    // To try again helps neither of these.
    expect([syncTrouble(st({ newer: true, failingSince: NOW }), when), syncTrouble(st({ phase: 'off', endedAt: NOW, message: 'Signed out.' }), when)]).toMatchObject([{ kind: 'newer', again: false }, { kind: 'ended', again: false, text: 'Signed out.' }])
  })

  it('is told by the pet once it has been a day, by a name that stays the same', () => {
    const failing = st({ message: 'no answer', failingSince: NOW - 23 * 3_600_000 })
    expect(petOfSync(failing, NOW)).toBeNull()
    expect(petOfSync(failing, NOW + 2 * 3_600_000)).toEqual({ key: `failing:${failing.failingSince}`, text: 'Nothing has reached your account for a day. The server does not answer. What you do here is kept' })
    expect(petOfSync(st({ message: 'Too large.', refusedSince: NOW - 2 * DAY }), NOW)).toEqual({ key: `refused:${NOW - 2 * DAY}`, text: 'Too large.' })
    expect(petOfSync(st({ phase: 'off', message: 'Signed out.', endedAt: NOW }), NOW)!.key).toBe(`ended:${NOW}`)
    expect(petOfSync(st({ phase: 'idle' }), NOW)).toBeNull()
  })

  it('leaves a sentence of the loop as it is', () => {
    expect([saidOf('Signed out. Sign in again.'), saidOf('push 500'), saidOf('Failed to fetch'), saidOf(undefined)]).toEqual(['Signed out. Sign in again.', 'The server answered with an error (500).', 'The server does not answer.', 'The server does not answer.'])
  })
})

describe('how full the account is', () => {
  const at = (part: number) => fullWords(st({ phase: 'idle', bytes: 32_000_000 * part, limit: 32_000_000 }))
  it('is a warning from 70 percent on, with what can be done', () => {
    expect([at(0.5), at(0.69), fullWords(st({ bytes: 5 }))]).toEqual([null, null, null])
    expect(at(0.7)).toMatch(/^That is 70 percent of what an account holds\. .*Emptying the trash.*Export/)
    expect(at(1.1)).toMatch(/^That is more than an account holds/)
  })
})
