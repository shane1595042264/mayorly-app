import { expect, it } from 'vitest'
import { digits, initial, reduce } from './clock'

const start = reduce(initial, 'tick', 120)

it('pays at 25 seconds, rests for five, and accounts for late ticks', () => {
  const tick = (elapsed: number) => reduce(start, 'tick', 120 + elapsed)
  expect(tick(24_999)).toMatchObject({ mode: 'work', left: 1, coins: 0 })
  expect(tick(25_000)).toMatchObject({ mode: 'rest', left: 5000, coins: 1 })
  expect(tick(30_000)).toMatchObject({ mode: 'work', left: 25_000, coins: 1 })
  expect(tick(86_123)).toMatchObject({ mode: 'rest', left: 3877, coins: 3 })
  expect(reduce(tick(26_000), 'tick', 86_243)).toEqual(tick(86_123))
  expect(digits(5)).toBe('00:05')
  expect(digits(3604)).toBe('60:04')
})

it('no credit, no double charge and no pay on the couch', () => {
  expect(reduce(start, 'sit', 120)).toEqual(start)
  const seated = reduce(start, 'sit', 55_120)
  expect(seated).toMatchObject({ mode: 'couch', coins: 1, left: 25_000 })
  expect(reduce(seated, 'sit', 55_620)).toMatchObject({ coins: 1, left: 24_500 })
  expect(reduce(seated, 'tick', 80_120)).toMatchObject({ mode: 'work', coins: 1, left: 25_000 })
  expect(reduce(seated, 'tick', 105_120)).toMatchObject({ mode: 'rest', coins: 2 })
  expect(reduce(seated, 'start', 60_120)).toMatchObject({ mode: 'work', coins: 1, left: 25_000 })
})

it('banks each task to the instant of Q and both clocks skip hidden time', () => {
  const away = reduce(reduce(start, 'swap', 7220), 'hide', 8250)
  const back = reduce(away, 'tick', 108_250)
  expect(back).toMatchObject({ times: [7100, 1030], coins: 0, left: 16_870 })
  const next = reduce(reduce(back, 'swap', 110_250), 'tick', 111_000)
  expect(next).toMatchObject({ active: 0, times: [7850, 3030], left: 14_120 })
})
