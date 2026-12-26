import { describe, expect, it } from 'vitest'
import { RUN, WAYS, carryStep, lookAt, wayOf, type Carry } from '../../../shared/pet'
import { drawnPlay, frameAt, petPlays, type PetNow, type PetState } from './petMoves'

const now = (p: Partial<PetNow>): PetNow => ({ gaming: false, held: false, tone: 'live', ...p })
const show = (p: Partial<PetNow>, ...drawn: PetState[]) => drawnPlay(petPlays(now(p)), (s) => drawn.includes(s))
const way = (name: (typeof WAYS)[number]) => WAYS.indexOf(name)

describe('what the tomato shows', () => {
  it('is the plain tomato with nothing drawn, whatever goes on', () => {
    expect(show({ held: true, run: 2, moment: 'cheer', thinking: true, look: 1 })).toBeNull()
  })

  it('reads gaming first, then carried, then a moment, thinking, the pointer, and the desk last', () => {
    const all: PetState[] = ['gaming', 'held', 'run.right', 'cheer', 'think', 'look', 'work']
    const everything = { gaming: true, held: true, run: 2, moment: 'cheer', thinking: true, look: 1 } as const
    expect(show(everything, ...all)?.state).toBe('gaming')
    expect(show({ ...everything, gaming: false }, ...all)?.state).toBe('run.right')
    expect(show({ ...everything, gaming: false, run: null }, ...all)?.state).toBe('held')
    expect(show({ ...everything, gaming: false, held: false }, ...all)?.state).toBe('cheer')
    expect(show({ thinking: true, look: 1 }, ...all)?.state).toBe('think')
    expect(show({ look: 1 }, ...all)).toEqual({ state: 'look', after: 'still', frame: 1 })
    expect(show({}, ...all)).toEqual({ state: 'work', after: 'loop' })
  })

  it('has a newer strip win over the drawing it takes the place of, and fall back to it until drawn', () => {
    expect(show({}, 'work', 'work.loop')?.state).toBe('work.loop')
    expect(show({ tone: 'rest' }, 'rest')).toEqual({ state: 'rest', after: 'still' })
    expect(show({ tone: 'ready' }, 'hold')?.state).toBe('hold')
    expect(show({ tone: 'ready' }, 'hold', 'hold.loop')?.state).toBe('hold.loop')
    expect(show({ tone: 'ready' }, 'hold', 'hold.loop', 'ready')?.state).toBe('ready')
    expect(show({ gaming: true }, 'gaming', 'work')?.state).toBe('gaming')
  })

  it('runs the way it is carried, sideways where only that is drawn, and is held where nothing is', () => {
    expect(show({ held: true, run: way('up') }, 'run.right', 'run.left', 'run.up')?.state).toBe('run.up')
    expect(show({ held: true, run: way('up'), side: 'left' }, 'run.right', 'run.left')?.state).toBe('run.left')
    expect(show({ held: true, run: way('left'), side: 'left' }, 'run.right', 'held')?.state).toBe('held')
    // Nothing of being carried is drawn: what it was doing, standing still.
    expect(show({ held: true, run: way('left') }, 'work')).toEqual({ state: 'work', after: 'loop', frame: 0 })
  })
})

describe('the frames', () => {
  const ms = [100, 200, 300]
  it('play three times, each as long as it says', () => {
    expect(frameAt(ms, 'still', 0)).toEqual({ frame: 0, left: 100 })
    expect(frameAt(ms, 'still', 150)).toEqual({ frame: 1, left: 150 })
    expect(frameAt(ms, 'still', 600 + 599)).toEqual({ frame: 2, left: 1 })
  })
  it('then stand still for good, so nothing runs while nothing moves', () => {
    expect(frameAt(ms, 'still', 1800)).toEqual({ frame: 0, left: null })
    expect(frameAt([1000], 'loop', 5)).toEqual({ frame: 0, left: null })
  })
  it('or go on six times slower, or at their own pace, or are over', () => {
    expect(frameAt(ms, 'slow', 1800)).toEqual({ frame: 0, left: 600 })
    expect(frameAt(ms, 'slow', 1800 + 900)).toEqual({ frame: 1, left: 900 })
    expect(frameAt(ms, 'loop', 1800 + 150)).toEqual({ frame: 1, left: 150 })
    expect(frameAt(ms, 'end', 1799).frame).toBe(2)
    expect(frameAt(ms, 'end', 1800)).toEqual({ frame: null, left: null })
  })
})

describe('the ways', () => {
  it('go clockwise from straight up', () => {
    const steps: [number, number][] = [[0, -9], [9, -9], [9, 0], [9, 9], [0, 9], [-9, 9], [-9, 0], [-9, -9]]
    expect(steps.map(([x, y]) => wayOf(x, y))).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  })
  it('stand until it is clearly another, across the top as well', () => {
    const at = (deg: number, was: number | null) => wayOf(Math.sin((deg * Math.PI) / 180), -Math.cos((deg * Math.PI) / 180), was)
    expect(at(25, null)).toBe(1)
    expect(at(25, 0)).toBe(0)
    expect(at(35, 0)).toBe(1)
    expect(at(-25, 0)).toBe(0)
    expect(at(-35, 0)).toBe(7)
    expect(at(200, 4)).toBe(4)
    expect(at(-20, 7)).toBe(7)
  })
  it('of a tomato being carried are told a step at a time', () => {
    let c: Carry | null = carryStep(null, { x: 100, y: 100 })
    expect(c.way).toBeNull()
    expect(carryStep(c, { x: 100 + RUN.stepPx - 1, y: 100 })).toBe(c)
    c = carryStep(c, { x: 100 + RUN.stepPx, y: 100 })
    expect(WAYS[c.way!]).toBe('right')
    c = carryStep(c, { x: 60, y: 100 })
    expect(WAYS[c.way!]).toBe('left')
  })
  it('it looks are toward the pointer, near it, never at one on the tomato itself', () => {
    const a = { x: 500, y: 500 } // its bottom centre: its middle is 24 higher
    expect(lookAt({ x: 600, y: 476 }, a, 1)).toBe(way('right'))
    expect(lookAt({ x: 400, y: 376 }, a, 1)).toBe(way('up_left'))
    expect(lookAt({ x: 505, y: 480 }, a, 1)).toBeNull()
    expect(lookAt({ x: 900, y: 476 }, a, 1)).toBeNull()
  })
})
