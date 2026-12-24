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

it('is there again after a restart, four microphones of it, the newest', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'room-')), 'voice-room.json')
  const trouble = vi.fn()
  const one = rooms(file, trouble)
  expect(one.load('MacBook Pro Microphone')).toBeNull()
  for (const [i, mic] of ['a', 'b', 'c', 'd', 'e'].entries()) {
    vi.advanceTimersByTime(1000)
    one.save(mic, learned(i + 1))
  }
  const two = rooms(file, trouble)
  expect(two.load('a')).toBeNull()
  expect(two.load('e')).toEqual({ room: learned(5).room, left: { same: new Float64Array(12).fill(-5), all: new Float64Array(12).fill(-20.12), windows: 90 } })
  expect(two.load('b')!.room[1]).toBeCloseTo(2 * Math.sin(1))
  expect(readFileSync(file, 'utf8').length).toBeLessThan(60_000)
  expect(trouble).not.toHaveBeenCalled()
})

it('a file nobody can read, or half of one, is a room it does not know', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'room-')), 'voice-room.json')
  for (const text of ['', '{', '{"a":{}}', '{"a":{"at":1,"room":"AAAA","same":[],"all":[],"windows":3}}', `{"a":{"at":1,"room":"AAAA","same":${JSON.stringify(Array(12).fill(0))},"all":${JSON.stringify(Array(12).fill(0))},"windows":3}}`]) {
    writeFileSync(file, text)
    expect(rooms(file, () => {}).load('a')).toBeNull()
  }
  const trouble = vi.fn()
  rooms(join(file, 'nowhere', 'x.json'), trouble).save('a', learned(1))
  expect(trouble).toHaveBeenCalledOnce()
})
