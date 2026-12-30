// The two desks share one clock of visible time. A late tick accounts for every whole tomato.
const work = 25_000
const rest = 5_000
export const initial = {
  mode: 'work' as 'work' | 'rest' | 'couch', left: work, coins: 0,
  active: 0, times: [0, 0], last: null as number | null,
}
export type Clock = typeof initial
type Action = 'tick' | 'hide' | 'swap' | 'sit' | 'start'

export function reduce(clock: Clock, action: Action, now: number): Clock {
  const elapsed = Math.max(0, now - (clock.last ?? now))
  let { mode, coins, left, active } = clock
  const times = [...clock.times]
  times[active] += elapsed
  if (action === 'swap') active = 1 - active

  left -= elapsed
  if (left <= 0 && mode === 'couch') {
    left += work
    mode = 'work'
  }
  if (left <= 0) {
    const cycles = Math.floor(-left / (work + rest))
    left += cycles * (work + rest)
    coins += cycles
    while (left <= 0) {
      if (mode === 'work') {
        coins++
        mode = 'rest'
        left += rest
      } else {
        mode = 'work'
        left += work
      }
    }
  }
  if (action === 'start') {
    mode = 'work'
    left = work
  } else if (action === 'sit' && coins && mode !== 'couch') {
    coins--
    mode = 'couch'
    left = work
  }
  return { mode, left, coins, active, times, last: action === 'hide' ? null : now }
}

export function digits(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
