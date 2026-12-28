import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { madeUp } from './pace.fixture'

vi.mock('electron', () => ({ powerMonitor: {}, systemPreferences: {} }))
const { makePace, STILL_MS } = await import('./pace')

const HOUR = 3_600_000
beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-28T22:00:00') }))
afterEach(() => vi.useRealTimers())

function computer(more = {}) {
  const c = madeUp(more)
  return { ...c, pace: makePace(() => c.system) }
}

describe('a look by the clock', () => {
  it('stands still behind a locked screen all night, and is made the moment somebody is back', () => {
    const { pace, tell } = computer()
    let looks = 0
    pace.poll(() => looks++, () => (pace.away() ? null : 3000))
    vi.advanceTimersByTime(30_000)
    expect(looks).toBe(11)
    tell('lock-screen')
    vi.advanceTimersByTime(8 * HOUR)
    expect(looks).toBe(11)
    tell('unlock-screen')
    expect(looks).toBe(12)
    vi.advanceTimersByTime(3000)
    expect(looks).toBe(13)
  })

  it('stands still for as long as anything of it is true: a lid opened on a locked screen is still nobody', () => {
    const { pace, tell } = computer()
    let looks = 0
    pace.poll(() => looks++, () => (pace.away() ? null : 1000))
    tell('lock-screen')
    tell('suspend')
    tell('dark')
    tell('resume')
    tell('light')
    vi.advanceTimersByTime(60_000)
    expect([pace.away(), looks]).toEqual([true, 1])
    tell('unlock-screen')
    expect([pace.away(), looks]).toEqual([false, 2])
  })

  it('takes another pace where nothing was touched for long, sooner on a battery, and its own again at the next look', () => {
    const { pace, is, tell } = computer()
    let looks = 0
    pace.poll(() => looks++, () => (pace.still() ? 15_000 : 3000))
    is.idle = STILL_MS.battery
    vi.advanceTimersByTime(30_000)
    expect(looks).toBe(11)
    is.battery = true
    tell('on-battery')
    vi.advanceTimersByTime(30_000)
    expect(looks).toBe(13)
    is.idle = 0
    vi.advanceTimersByTime(15_000 + 30_000)
    expect(looks).toBe(24)
  })

  it('is over once it is stopped, also from inside, and is not made by a screen that locks', () => {
    const { pace, tell } = computer()
    let looks = 0
    const stop = pace.poll(() => {
      if (++looks === 3) stop()
    }, () => 1000)
    tell('lock-screen')
    expect(looks).toBe(1)
    vi.advanceTimersByTime(60_000)
    tell('unlock-screen')
    expect(looks).toBe(3)
  })
})

describe('who is there', () => {
  it('is known at a start behind a locked screen, unless somebody unlocked it meanwhile', async () => {
    const locked = computer({ locked: async () => true })
    expect(locked.pace.away()).toBe(false)
    await vi.advanceTimersByTimeAsync(0)
    expect(locked.pace.away()).toBe(true)
    const met = computer({ locked: async () => true })
    met.pace.away()
    met.tell('unlock-screen')
    await vi.advanceTimersByTimeAsync(0)
    expect(met.pace.away()).toBe(false)
  })

  it('is told by the keys where the system said nothing of an unlock, though not by those that locked it', () => {
    const { pace, tell, is } = computer()
    pace.away()
    is.active = true
    tell('lock-screen')
    vi.advanceTimersByTime(60_000)
    expect(pace.away()).toBe(true)
    is.active = false
    vi.advanceTimersByTime(HOUR)
    expect(pace.away()).toBe(true)
    is.active = true
    vi.advanceTimersByTime(15_000)
    expect(pace.away()).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('what runs only while somebody is there', () => {
  it('is ended as they go and begun as they are back, and not for a moment away where it takes long to begin', () => {
    const { pace, tell } = computer()
    const did: string[] = []
    const end = pace.whileHere(() => did.push('begin'), () => did.push('end'))
    const slow: string[] = []
    pace.whileHere(() => slow.push('begin'), () => slow.push('end'), 60_000)
    tell('lock-screen')
    tell('suspend')
    vi.advanceTimersByTime(30_000)
    tell('resume')
    tell('unlock-screen')
    expect([did, slow]).toEqual([['begin', 'end', 'begin'], ['begin']])
    tell('lock-screen')
    vi.advanceTimersByTime(60_000)
    expect(slow).toEqual(['begin', 'end'])
    tell('unlock-screen')
    expect(slow).toEqual(['begin', 'end', 'begin'])
    end()
    tell('lock-screen')
    tell('unlock-screen')
    expect(did).toEqual(['begin', 'end', 'begin', 'end', 'begin', 'end'])
  })

  it('does not begin twice when the plug is pulled', () => {
    const { pace, tell } = computer()
    let begun = 0
    pace.whileHere(() => begun++, () => {})
    tell('on-battery')
    tell('on-ac')
    expect(begun).toBe(1)
  })
})
