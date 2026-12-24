import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { ROOM } from './echo'
import { rooms } from './rooms'

// What is known of a room, kept with its microphone.

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
const learned = (x: number) => ({ room: Float32Array.from({ length: ROOM }, (_, i) => Math.sin(i) * x), left: { same: new Float64Array(12).fill(-x), all: new Float64Array(12).fill(-20.123), windows: 90 } })

it('is there again after a restart, by microphone and speakers, eight of them, the newest', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'room-')), 'voice-room.json')
  const trouble = vi.fn()
  const one = rooms(file, trouble)
  expect(one.load('MacBook Pro Microphone', 'MacBook Pro Speakers')).toBeNull()
  for (const [i, mic] of ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].entries()) {
    vi.advanceTimersByTime(1000)
    one.save(mic, 'x', learned(i + 1))
  }
  const two = rooms(file, trouble)
  expect(two.load('a', 'x')).toBeNull()
  expect(two.load('e', 'x')).toEqual({ room: learned(5).room, left: { same: new Float64Array(12).fill(-5), all: new Float64Array(12).fill(-20.12), windows: 90 } })
  expect(two.load('b', 'x')!.room[1]).toBeCloseTo(2 * Math.sin(1))
  expect(readFileSync(file, 'utf8').length).toBeLessThan(100_000)
  expect(trouble).not.toHaveBeenCalled()
})

it('other speakers are another room; what was kept before by the microphone alone still counts for any, until they are known', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'room-')), 'voice-room.json')
  const one = rooms(file, () => {})
  // Where the system has no name for its speakers it is as it was kept before.
  one.save('mic', '', learned(1))
  expect(one.load('mic', 'speakers')!.left.same[0]).toBe(-1)
  one.save('mic', 'speakers', learned(2))
  expect(['speakers', 'headphones', ''].map((out) => one.load('mic', out)!.left.same[0])).toEqual([-2, -1, -1])
  expect(one.load('another', 'speakers')).toBeNull()
})

it('a file nobody can read, or half of one, is a room it does not know', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'room-')), 'voice-room.json')
  for (const text of ['', '{', '{"a":{}}', '{"a":{"at":1,"room":"AAAA","same":[],"all":[],"windows":3}}', `{"a":{"at":1,"room":"AAAA","same":${JSON.stringify(Array(12).fill(0))},"all":${JSON.stringify(Array(12).fill(0))},"windows":3}}`]) {
    writeFileSync(file, text)
    expect(rooms(file, () => {}).load('a', '')).toBeNull()
  }
  const trouble = vi.fn()
  rooms(join(file, 'nowhere', 'x.json'), trouble).save('a', '', learned(1))
  expect(trouble).toHaveBeenCalledOnce()
})
