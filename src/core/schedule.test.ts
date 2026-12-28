import { describe, expect, it } from 'vitest'
import { clip, normalize, plan, subtract, type PlanInput, type PlanTask } from './schedule'

// The planner against a fixed week: Monday 2026-01-05 09:00 UTC is "now", work hours nine
// to five every day for ten days unless a test says otherwise. All in UTC so no zone math.

const MIN = 60_000
const H = 60 * MIN
const DAY = 24 * H
const NOW = Date.UTC(2026, 0, 5, 9, 0)
const at = (dayOffset: number, hour: number, minute = 0) => Date.UTC(2026, 0, 5 + dayOffset, hour, minute)
const windows = (days = 10, from = 9, to = 17) => Array.from({ length: days }, (_, d) => ({ start: at(d, from), end: at(d, to) }))

function task(id: string, needMin: number, extra: Partial<PlanTask> = {}): PlanTask {
  return { id, needMin, due: null, notBefore: null, rush: false, order: 0, splittable: true, minChunkMin: null, maxChunkMin: null, group: null, ...extra }
}
function input(tasks: PlanTask[], extra: Partial<PlanInput> = {}): PlanInput {
  return { now: NOW, horizonEnd: NOW + 10 * DAY, windows: windows(), busy: [], tasks, previous: [], minChunkMin: 25, gridMin: 5, breakMin: 0, spill: true, ...extra }
}
const span = (p: { start: number; end: number }) => [p.start, p.end]
// What a piece holds: its whole minutes rounded up to the grid, as the need is. Only the chunk in
// progress, cut at now, is ever off the grid, so it is the only piece this rounds.
const holds = (p: { start: number; end: number }) => Math.ceil(Math.ceil((p.end - p.start) / MIN) / 5) * 5

describe('interval algebra', () => {
  it('normalizes, subtracts and clips half-open intervals', () => {
    expect(normalize([{ start: 5, end: 3 }, { start: 10, end: 20 }, { start: 0, end: 10 }, { start: 25, end: 30 }])).toEqual([{ start: 0, end: 20 }, { start: 25, end: 30 }])
    expect(subtract([{ start: 0, end: 100 }], [{ start: 20, end: 30 }, { start: 90, end: 200 }])).toEqual([{ start: 0, end: 20 }, { start: 30, end: 90 }])
    expect(clip([{ start: 0, end: 100 }], 50, 70)).toEqual([{ start: 50, end: 70 }])
  })
})

describe('the planner', () => {
  it('rotate mode takes one task from each ledger in turn, rush first, each ledger earliest due first', () => {
    const tasks = [
      task('l1', 60, { group: 'legal', order: 0 }),
      task('l2', 60, { group: 'legal', order: 1, due: at(0, 12) }),
      task('d1', 60, { group: 'dance', order: 2 }),
      task('c1', 60, { group: 'career', order: 3 }),
      task('d2', 60, { group: 'dance', order: 4, rush: true }),
    ]
    const r = plan(input(tasks, { mode: 'rotate' }))
    expect(r.placements.map((p) => p.taskId)).toEqual(['d2', 'l2', 'd1', 'c1', 'l1'])
    const done = plan(input(tasks, { mode: 'done' }))
    expect(done.placements.map((p) => p.taskId)).toEqual(['d2', 'l2', 'l1', 'd1', 'c1'])
  })

  it('a level comes after the due and before the order, in both modes, and below up next', () => {
    const tasks = [
      task('h1', 60, { group: 'home', order: 0 }),
      task('h2', 60, { group: 'home', order: 1, level: 3 }),
      task('w1', 60, { group: 'work', order: 2, level: 2 }),
      task('w2', 60, { group: 'work', order: 3, level: 1 }),
      task('h3', 60, { group: 'home', order: 4, due: at(1, 17) }),
      task('w3', 60, { group: 'work', order: 5, rush: true }),
      task('w4', 60, { group: 'work', order: 6, due: at(1, 17), level: 1 }),
    ]
    const order = (mode: 'done' | 'rotate') => {
      const r = plan(input(tasks, { mode }))
      // Made twice, it is one plan.
      expect(plan(input(tasks, { mode, previous: r.placements })).placements).toEqual(r.placements)
      return r.placements.map((p) => p.taskId)
    }
    expect(order('done')).toEqual(['w3', 'w4', 'h3', 'w2', 'w1', 'h2', 'h1'])
    expect(order('rotate')).toEqual(['w3', 'w4', 'h3', 'w2', 'h2', 'w1', 'h1'])
  })

  it('rotate never releases an earlier deadline to rescue a later one', () => {
    const tasks = [
      task('b1', 60, { group: 'B', due: at(0, 10) }),
      task('b2', 60, { group: 'B', due: at(0, 11) }),
      task('a1', 120, { group: 'A', due: at(0, 12) }),
    ]
    const previous = [
      { taskId: 'b1', start: at(0, 9), end: at(0, 10), late: false },
      { taskId: 'b2', start: at(0, 10), end: at(0, 11), late: false },
    ]
    const r = plan(input(tasks, { mode: 'rotate', previous }))
    expect(r.placements.find((p) => p.taskId === 'b2')).toEqual(previous[1])
    expect(r.overflow).toEqual([{ taskId: 'a1', kind: 'past-due', minutes: 60 }])
  })

  it('places one task at the first free moment', () => {
    const r = plan(input([task('a', 90)]))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 10, 30)]])
    expect(r.overflow).toEqual([])
  })

  it('splits around a meeting, unless the task may not be split', () => {
    const busy = [{ start: at(0, 10), end: at(0, 11) }]
    const r = plan(input([task('a', 120)], { busy }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 10)], [at(0, 11), at(0, 12)]])
    const whole = plan(input([task('a', 120, { splittable: false })], { busy }))
    expect(whole.placements.map(span)).toEqual([[at(0, 11), at(0, 13)]])
  })

  it('places a need shorter than the smallest chunk whole', () => {
    const r = plan(input([task('a', 15), task('b', 5, { order: 1 })]))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)], [at(0, 9, 15), at(0, 9, 20)]])
    expect(r.overflow).toEqual([])
  })

  it('never leaves a tail shorter than one chunk', () => {
    const busy = [{ start: at(0, 9, 45), end: at(0, 10) }]
    const r = plan(input([task('a', 60)], { busy }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 35)], [at(0, 10), at(0, 10, 25)]])
  })

  it('an earlier due beats the flow order; rush beats a due; then order, then id', () => {
    const r = plan(input([task('a', 60, { order: 0 }), task('b', 60, { order: 1, due: at(0, 12) }), task('c', 60, { order: 2, rush: true })]))
    expect(r.placements.map((p) => p.taskId)).toEqual(['c', 'b', 'a'])
    const tie = plan(input([task('y', 30, { order: 1 }), task('x', 30, { order: 1 })]))
    expect(tie.placements.map((p) => p.taskId)).toEqual(['x', 'y'])
  })

  it('respects not-before', () => {
    const r = plan(input([task('a', 60, { notBefore: at(0, 14) })]))
    expect(r.placements.map(span)).toEqual([[at(0, 14), at(0, 15)]])
  })

  it('skips days with no hours and caps chunks', () => {
    const r = plan(input([task('a', 180, { maxChunkMin: 60 })], { windows: [{ start: at(0, 9), end: at(0, 10) }, { start: at(2, 9), end: at(2, 17) }] }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 10)], [at(2, 9), at(2, 10)], [at(2, 10), at(2, 11)]])
  })

  it('pads a break after every placed chunk', () => {
    const r = plan(input([task('a', 60, { order: 0 }), task('b', 60, { order: 1 })], { breakMin: 10 }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 10)], [at(0, 10, 10), at(0, 11, 10)]])
  })

  it('spills past a due and says by how much, or stops and says there was no room', () => {
    const late = plan(input([task('a', 120, { due: at(0, 10) })]))
    expect(late.placements.map(span)).toEqual([[at(0, 9), at(0, 11)]])
    expect(late.placements[0].late).toBe(true)
    expect(late.overflow).toEqual([{ taskId: 'a', kind: 'past-due', minutes: 60 }])
    const strict = plan(input([task('a', 120, { due: at(0, 10) })], { spill: false }))
    expect(strict.placements.map(span)).toEqual([[at(0, 9), at(0, 10)]])
    expect(strict.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 60 }])
  })

  it('does not throw on a task that cannot fit the horizon, and reports the shortfall', () => {
    const r = plan(input([task('a', 30_000)]))
    expect(r.overflow[0]).toMatchObject({ taskId: 'a', kind: 'no-room' })
    expect(r.overflow[0].minutes).toBe(30_000 - 10 * 8 * 60)
  })

  it('is stable: the same input again changes nothing, a shuffled input changes nothing', () => {
    const tasks = [task('a', 90, { order: 0 }), task('b', 45, { order: 1, due: at(1, 12) }), task('c', 200, { order: 2 })]
    const first = plan(input(tasks))
    const again = plan(input(tasks, { previous: first.placements }))
    expect(again).toEqual(first)
    const shuffled = plan(input([tasks[2], tasks[0], tasks[1]]))
    expect(shuffled).toEqual(first)
  })

  it('a new busy interval moves only the chunk it lands on', () => {
    const tasks = [task('a', 60, { order: 0 }), task('b', 60, { order: 1 }), task('c', 60, { order: 2 })]
    const first = plan(input(tasks))
    const meeting = { start: at(0, 10, 15), end: at(0, 10, 45) }
    const next = plan(input(tasks, { previous: first.placements, busy: [meeting] }))
    const a = next.placements.filter((p) => p.taskId === 'a').map(span)
    const c = next.placements.filter((p) => p.taskId === 'c').map(span)
    expect(a).toEqual([[at(0, 9), at(0, 10)]])
    expect(c).toEqual([[at(0, 11), at(0, 12)]])
    expect(next.placements.filter((p) => p.taskId === 'b').map(span)).toEqual([[at(0, 12), at(0, 13)]])
  })

  it('a chunk in progress stays, from now to its end', () => {
    const previous = [{ taskId: 'a', start: at(0, 8, 30), end: at(0, 9, 30), late: false }]
    // Worked as planned, half of it done: it keeps its end.
    expect(plan(input([task('a', 30)], { previous })).placements.map(span)).toEqual([[at(0, 9), at(0, 9, 30)]])
    // Nobody worked it: it stays from now and takes back what the clock ate, as one piece rather
    // than a second one back to back with it.
    expect(plan(input([task('a', 60)], { previous })).placements.map(span)).toEqual([[at(0, 9), at(0, 10)]])
  })

  it('lets go of a kept piece the clock has worn below one chunk, and places the task whole', () => {
    // A 30 minute task planned at 8:40; at 9:00 only 10 minutes of it are left in progress.
    const previous = [{ taskId: 'a', start: at(0, 8, 40), end: at(0, 9, 10), late: false }]
    const r = plan(input([task('a', 30)], { previous }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 30)]])
  })

  it('a minute-by-minute replan of tasks nobody starts never leaves scraps, and places a missed block again once it is over', () => {
    let previous: ReturnType<typeof plan>['placements'] = []
    const tasks = [task('a', 30), task('b', 30, { order: 1 }), task('c', 30, { order: 2 })]
    for (let m = 0; m <= 120; m++) {
      const now = NOW + m * MIN
      const r = plan(input(tasks, { now, previous, windows: windows(10, 9, 17).map((w) => ({ ...w, start: Math.max(w.start, NOW) })) }))
      const label = `at minute ${m}`
      // The block at now keeps its end as the clock eats into it, with the next one right after it;
      // every block ahead holds a whole task and stays where it was. Once a block nobody started is
      // over, its task is placed again, after the others.
      expect(r.placements.some((p) => p.start <= now && now < p.end), label).toBe(true)
      for (const t of tasks) expect(r.placements.filter((p) => p.taskId === t.id), label).toHaveLength(1)
      for (const p of r.placements) if (p.start > now) expect(p.end - p.start, label).toBe(30 * MIN)
      for (const p of previous) if (p.start > now) expect(r.placements, label).toContainEqual(p)
      previous = r.placements
    }
  })

  it('stickiness yields to a deadline it would make late', () => {
    const previous = [{ taskId: 'y', start: at(0, 9), end: at(0, 12), late: false }]
    const tasks = [task('x', 180, { order: 0, due: at(0, 12) }), task('y', 180, { order: 1 })]
    const r = plan(input(tasks, { previous }))
    expect(r.placements.filter((p) => p.taskId === 'x').map(span)).toEqual([[at(0, 9), at(0, 12)]])
    expect(r.overflow).toEqual([])
    // The control: with room for both, the kept chunk stays.
    const roomy = plan(input([task('x', 60, { order: 0, due: at(0, 14) }), task('y', 180, { order: 1 })], { previous }))
    expect(roomy.placements.filter((p) => p.taskId === 'y').map(span)).toEqual([[at(0, 9), at(0, 12)]])
  })

  it('never places over busy time or outside the windows (seeded sweep)', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    for (let round = 0; round < 40; round++) {
      const busy = Array.from({ length: 6 }, () => {
        const s = at(Math.floor(rnd() * 5), 9 + Math.floor(rnd() * 7), Math.floor(rnd() * 12) * 5)
        return { start: s, end: s + (1 + Math.floor(rnd() * 6)) * 15 * MIN }
      })
      const tasks = Array.from({ length: 5 }, (_, i) => task(`t${i}`, 25 + Math.floor(rnd() * 20) * 10, { order: i, due: rnd() < 0.4 ? at(1 + Math.floor(rnd() * 4), 17) : null, splittable: rnd() < 0.8 }))
      const r = plan(input(tasks, { busy, breakMin: 5 }))
      const free = subtract(normalize(windows()), normalize(busy))
      for (const p of r.placements) {
        expect(free.some((f) => f.start <= p.start && p.end <= f.end)).toBe(true)
        for (const q of r.placements) if (q !== p) expect(p.end <= q.start || q.end <= p.start).toBe(true)
      }
    }
  })
})

describe('the planner at narrow session lengths', () => {
  // The calendar's sessionMin and sessionMax arrive as input.minChunkMin and each task's own
  // shortest and longest piece, as replanned() in the reducer passes them.
  const sessions = (min: number, max: number) => ({ minChunkMin: min, maxChunkMin: max })
  const lengths = (ps: { start: number; end: number }[]) => ps.map((p) => (p.end - p.start) / MIN)
  // One gap of free time a day from nine, as long as each number says.
  const days = (...ends: number[]) => ends.map((m, d) => ({ start: at(d, 9), end: at(d, 9, m) }))

  it('cuts the longest pieces that leave a remainder it can still cut, and the last one short only when no cut fits', () => {
    const cases: [need: number, min: number, max: number, pieces: number[]][] = [
      [20, 15, 15, [15, 5]],
      [45, 15, 20, [15, 15, 15]],
      [45, 15, 15, [15, 15, 15]],
      [70, 30, 30, [30, 30, 10]],
      [50, 20, 25, [25, 25]],
    ]
    for (const [need, min, max, pieces] of cases) {
      const r = plan(input([task('a', need, sessions(min, max))], { minChunkMin: min }))
      expect(lengths(r.placements), `${need} at ${min} to ${max}`).toEqual(pieces)
      expect(r.overflow, `${need} at ${min} to ${max}`).toEqual([])
    }
    const r = plan(input([task('a', 20, sessions(15, 15))], { minChunkMin: 15 }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)], [at(0, 9, 15), at(0, 9, 20)]])
  })

  it('a gap too small for any piece still overflows no-room', () => {
    const tens = [0, 1, 2].map((d) => ({ start: at(d, 9), end: at(d, 9, 10) }))
    const r = plan(input([task('a', 20, sessions(15, 15)), task('b', 45, { ...sessions(15, 20), order: 1 })], { minChunkMin: 15, windows: tens }))
    expect(r.placements).toEqual([])
    expect(r.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 20 }, { taskId: 'b', kind: 'no-room', minutes: 45 }])
  })

  it('waits for a gap that holds a piece leaving a remainder it can cut, as the default lengths always have', () => {
    // 50 at 20 to 25 is 25 and 25. A gap of 20 would leave 30, which no pieces of 20 to 25 make,
    // so the task skips it for the next gaps of 25 rather than ending in a scrap.
    const r = plan(input([task('a', 50, sessions(20, 25))], { minChunkMin: 20, windows: days(20, 25, 25) }))
    expect(r.placements.map(span)).toEqual([[at(1, 9), at(1, 9, 25)], [at(2, 9), at(2, 9, 25)]])
    // With no such gap in reach the task is cut as before the rule, which places a piece of 20
    // where the rule would place nothing; 50 at 30 to 120 in gaps of 45 is still no-room, as it always was.
    const twenties = plan(input([task('a', 50, sessions(20, 25))], { minChunkMin: 20, windows: days(20, 20, 20) }))
    expect(twenties.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 20)]])
    expect(twenties.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 30 }])
    expect(plan(input([task('a', 50, sessions(30, 120))], { minChunkMin: 30, windows: days(45, 45, 45) })).overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 50 }])
  })

  it('spreads a task across gaps with every piece in range but its last', () => {
    // Gaps of 35 minutes hold one piece of exactly 30 each: 70 is 30, 30 and the 10 left.
    const thirties = plan(input([task('a', 70, sessions(30, 30))], { minChunkMin: 30, busy: [{ start: at(0, 9, 35), end: at(0, 10) }, { start: at(0, 10, 35), end: at(0, 11) }] }))
    expect(thirties.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 30)], [at(0, 10), at(0, 10, 30)], [at(0, 11), at(0, 11, 10)]])
    // Gaps of 20 minutes at 15 to 20: a piece of 20 would leave 25, so each gap takes 15.
    const fifteens = plan(input([task('a', 45, sessions(15, 20))], { minChunkMin: 15, busy: [{ start: at(0, 9, 20), end: at(0, 10) }, { start: at(0, 10, 20), end: at(0, 11) }] }))
    expect(fifteens.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)], [at(0, 10), at(0, 10, 15)], [at(0, 11), at(0, 11, 15)]])
    for (const [r, min, max] of [[thirties, 30, 30], [fifteens, 15, 20]] as const) {
      const pieces = lengths(r.placements)
      for (const n of pieces.slice(0, -1)) expect(n >= min && n <= max).toBe(true)
      expect(pieces[pieces.length - 1]).toBeLessThanOrEqual(max)
      expect(r.overflow).toEqual([])
    }
  })

  it('a due without spill still cuts at the due', () => {
    const due = at(0, 9, 30)
    const strict = plan(input([task('a', 45, { ...sessions(15, 20), due })], { minChunkMin: 15, spill: false }))
    expect(strict.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)], [at(0, 9, 15), at(0, 9, 30)]])
    expect(strict.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 15 }])
    const spilled = plan(input([task('a', 45, { ...sessions(15, 20), due })], { minChunkMin: 15 }))
    expect(spilled.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)], [at(0, 9, 15), at(0, 9, 30)], [at(0, 9, 30), at(0, 9, 45)]])
    expect(spilled.placements.map((p) => p.late)).toEqual([false, false, true])
    expect(spilled.overflow).toEqual([{ taskId: 'a', kind: 'past-due', minutes: 15 }])
    // No cut fits 20 at exactly 15: the piece before the due is still cut, and the 5 left stays off.
    const odd = plan(input([task('a', 20, { ...sessions(15, 15), due: at(0, 9, 15) })], { minChunkMin: 15, spill: false }))
    expect(odd.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)]])
    expect(odd.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 5 }])
  })

  it('is stable: replanning from its own placements, or with the tasks shuffled, changes nothing', () => {
    const tasks = [
      task('a', 25, { ...sessions(15, 20), order: 0 }),
      task('b', 45, { ...sessions(15, 20), order: 1, due: at(1, 12) }),
      task('c', 50, { ...sessions(20, 25), order: 2 }),
      task('d', 20, { ...sessions(15, 15), order: 3 }),
    ]
    const busy = [{ start: at(0, 9, 40), end: at(0, 10) }, { start: at(0, 11, 10), end: at(0, 11, 30) }]
    const first = plan(input(tasks, { minChunkMin: 15, busy }))
    expect(first.overflow).toEqual([])
    expect(plan(input(tasks, { minChunkMin: 15, busy, previous: first.placements }))).toEqual(first)
    expect(plan(input([tasks[3], tasks[1], tasks[0], tasks[2]], { minChunkMin: 15, busy }))).toEqual(first)
  })

  it('never grows a kept piece past the longest, and a plan made before the rule settles into it', () => {
    // 25 at 15 to 20 is 20 and 5. Kept, the 20 stays 20; it used to grow to 25 to hold the rest.
    const kept = plan(input([task('a', 25, sessions(15, 20))], { minChunkMin: 15, previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 9, 20), late: false }] }))
    expect(kept.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 20)], [at(0, 9, 20), at(0, 9, 25)]])
    // The old plan for 45 at 15 to 20 was 20 with 25 left off; the 20 becomes 15 and the rest follows.
    const old = plan(input([task('a', 45, sessions(15, 20))], { minChunkMin: 15, previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 9, 20), late: false }] }))
    expect(old.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 15)], [at(0, 9, 15), at(0, 9, 30)], [at(0, 9, 30), at(0, 9, 45)]])
    // A piece planned longer than the longest is cut down to it.
    const long = plan(input([task('a', 45, sessions(15, 20))], { minChunkMin: 15, previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 9, 45), late: false }] }))
    expect(lengths(long.placements)).toEqual([15, 15, 15])
  })

  it('a minute-by-minute replan of tasks nobody starts keeps them on the calendar, no piece past the longest', () => {
    let previous: ReturnType<typeof plan>['placements'] = []
    const tasks = [task('a', 50, sessions(20, 25)), task('b', 35, { ...sessions(20, 25), order: 1 }), task('c', 70, { ...sessions(20, 25), order: 2 })]
    for (let m = 0; m <= 180; m++) {
      const now = NOW + m * MIN
      const r = plan(input(tasks, { now, previous, minChunkMin: 20, windows: windows(10, 9, 17).map((w) => ({ ...w, start: Math.max(w.start, NOW) })) }))
      previous = r.placements
      expect(r.overflow).toEqual([])
      for (const t of tasks) {
        const mine = r.placements.filter((p) => p.taskId === t.id)
        for (const n of lengths(mine)) expect(n).toBeLessThanOrEqual(25)
        // Counted to the grid, as the need is, at most one piece ahead is the short piece. The
        // calendar holds all of every task but the one at now, whose block keeps its end as the clock
        // eats into it and holds the rest once it is over.
        expect(mine.filter((p) => p.start > now && holds(p) < 20).length).toBeLessThanOrEqual(1)
        const total = mine.reduce((n, p) => n + holds(p), 0)
        if (mine.some((p) => p.start <= now && now < p.end)) expect(total).toBeLessThanOrEqual(t.needMin)
        else expect(total).toBe(t.needMin)
      }
    }
  })

  it('never cuts a piece past the longest, and leaves at most one short of the shortest (seeded sweep)', () => {
    let seed = 11
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
    const ranges = [[15, 15], [15, 20], [20, 25], [30, 30], [25, 40], [30, 120]]
    for (let round = 0; round < 60; round++) {
      const [min, max] = ranges[round % ranges.length]
      const busy = Array.from({ length: 6 }, () => {
        const s = at(Math.floor(rnd() * 3), 9 + Math.floor(rnd() * 7), Math.floor(rnd() * 12) * 5)
        return { start: s, end: s + (1 + Math.floor(rnd() * 6)) * 10 * MIN }
      })
      const tasks = Array.from({ length: 4 }, (_, i) => task(`t${i}`, 5 * (1 + Math.floor(rnd() * 30)), { order: i, ...sessions(min, max), due: rnd() < 0.4 ? at(Math.floor(rnd() * 3), 12 + Math.floor(rnd() * 5)) : null }))
      const extra = { busy, minChunkMin: min, spill: rnd() < 0.5, windows: windows(3) }
      const r = plan(input(tasks, extra))
      for (const t of tasks) {
        const pieces = lengths(r.placements.filter((p) => p.taskId === t.id))
        for (const n of pieces) expect(n).toBeLessThanOrEqual(max)
        expect(pieces.filter((n) => n < min).length).toBeLessThanOrEqual(1)
        const off = r.overflow.filter((o) => o.taskId === t.id && o.kind === 'no-room').reduce((n, o) => n + o.minutes, 0)
        expect(pieces.reduce((n, x) => n + x, 0) + off).toBe(t.needMin)
      }
      const again = plan(input(tasks, { ...extra, previous: r.placements }))
      expect(again.placements).toEqual(r.placements)
      expect(again.overflow.filter((o) => o.kind === 'no-room')).toEqual(r.overflow.filter((o) => o.kind === 'no-room'))
      // With room to spare and nothing in the way, no task is left off the calendar.
      expect(plan(input(tasks.map((t) => ({ ...t, due: null })), { minChunkMin: min, windows: windows(3) })).overflow).toEqual([])
    }
  })

  it('with a close due and no spill, places before it what the cut from before the rule did', () => {
    // 40 at 15 to 20 due at 9:15: a piece of 15 leaves 25, which no pieces of 15 to 20 make, so
    // the rule alone placed nothing; the cut from before places the 15 and the rest is no-room.
    const cases: [need: number, min: number, max: number, dueAt: number, placed: number][] = [
      [40, 15, 20, 15, 15],
      [50, 20, 25, 20, 20],
      [45, 15, 20, 20, 20],
      [60, 20, 25, 25, 25],
      [50, 30, 120, 45, 0],
    ]
    for (const [need, min, max, dueAt, placed] of cases) {
      const label = `${need} at ${min} to ${max} due at 9:${dueAt}`
      const r = plan(input([task('a', need, { ...sessions(min, max), due: at(0, 9, dueAt) })], { minChunkMin: min, spill: false }))
      expect(r.placements.map(span), label).toEqual(placed ? [[at(0, 9), at(0, 9, placed)]] : [])
      expect(r.overflow, label).toEqual([{ taskId: 'a', kind: 'no-room', minutes: need - placed }])
    }
  })

  it('in gaps too small for the pieces the rule wants, places what the cut from before the rule did', () => {
    // 70 at 25 to 35 is 35 and 35. In gaps of 30 a piece of 30 leaves 40 and one of 25 leaves 45,
    // which no pieces of 25 to 35 make, so the rule alone left the task off the calendar.
    const daily = (m: number) => days(...Array<number>(10).fill(m))
    const cases: [need: number, min: number, max: number, gaps: ReturnType<typeof days>, placed: number[]][] = [
      [70, 25, 35, daily(30), [30]],
      [100, 35, 50, daily(45), [45]],
      [50, 20, 25, daily(20), [20]],
      [120, 25, 30, days(20, 35, 50, 15, 25), [30, 30, 25]],
      [50, 30, 120, daily(45), []],
    ]
    for (const [need, min, max, gaps, placed] of cases) {
      const label = `${need} at ${min} to ${max}`
      const r = plan(input([task('a', need, sessions(min, max))], { minChunkMin: min, windows: gaps }))
      expect(lengths(r.placements), label).toEqual(placed)
      expect(r.overflow, label).toEqual([{ taskId: 'a', kind: 'no-room', minutes: need - placed.reduce((n, x) => n + x, 0) }])
    }
  })

  it('a need that drops mid-piece leaves no scrap of the minutes the clock made', () => {
    // 90 was planned as 9:00 to 10:00 and 10:30 to 11:00, and the task now needs 60. A minute in,
    // the first piece has 59 minutes left; the minute short is the clock's, as when the task is
    // worked and what is left is rounded up to the grid. Busy time follows the piece, so it cannot
    // take that minute, and the minute is let go rather than placed as a piece of 1 at 10:30.
    const busy = [{ start: at(0, 10), end: at(0, 10, 30) }]
    const previous = [{ taskId: 'a', start: at(0, 9), end: at(0, 10), late: false }, { taskId: 'a', start: at(0, 10, 30), end: at(0, 11), late: false }]
    for (const m of [1, 4]) {
      const r = plan(input([task('a', 60, sessions(30, 120))], { now: at(0, 9, m), minChunkMin: 30, busy, previous }))
      expect(r.placements.map(span), `at 9:0${m}`).toEqual([[at(0, 9, m), at(0, 10)]])
      expect(r.overflow, `at 9:0${m}`).toEqual([])
    }
    // 125 at 30 to 45, four minutes into its first piece: every piece stays from 30 to 45, where the
    // rest was once cut as 30 and 19.
    const meeting = [{ start: at(0, 9, 45), end: at(0, 10, 30) }]
    const pieces = [[9, 0, 9, 45], [10, 30, 11, 5], [11, 5, 11, 35], [11, 35, 12, 10]].map(([h, m, h2, m2]) => ({ taskId: 'a', start: at(0, h, m), end: at(0, h2, m2), late: false }))
    const r = plan(input([task('a', 125, sessions(30, 45))], { now: at(0, 9, 4), minChunkMin: 30, busy: meeting, previous: pieces }))
    expect(r.placements.map(span)).toEqual([[at(0, 9, 4), at(0, 9, 45)], [at(0, 10, 30), at(0, 11, 5)], [at(0, 11, 5), at(0, 11, 50)]])
    // Nor do those minutes push another task: b keeps its piece right after a's, which has no room for them.
    const two = plan(input([task('a', 75, sessions(30, 45)), task('b', 30, { ...sessions(30, 45), order: 1 })], {
      now: at(0, 9, 4),
      minChunkMin: 30,
      busy: meeting,
      previous: [
        { taskId: 'a', start: at(0, 9), end: at(0, 9, 45), late: false },
        { taskId: 'a', start: at(0, 10, 30), end: at(0, 11), late: false },
        { taskId: 'b', start: at(0, 11), end: at(0, 11, 30), late: false },
      ],
    }))
    expect(two.placements.map(span)).toEqual([[at(0, 9, 4), at(0, 9, 45)], [at(0, 10, 30), at(0, 11)], [at(0, 11), at(0, 11, 30)]])
    expect(two.overflow).toEqual([])
  })

  it('when now falls between whole minutes, the chunk in progress keeps its end, off busy time, and a replan keeps it', () => {
    // 95 at 30 to 120, 25 minutes and 23 seconds into a piece that ends where a meeting starts. The
    // piece used to run 23 seconds into the meeting, and the next replan at that moment moved it.
    // The 25 minutes the clock ate from it are planned once it is over; its later piece stays.
    const now = at(0, 9, 25) + 23_456
    const i = input([task('a', 95, sessions(30, 120))], {
      now,
      minChunkMin: 30,
      busy: [{ start: at(0, 10), end: at(0, 10, 30) }],
      previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 10), late: false }, { taskId: 'a', start: at(0, 10, 30), end: at(0, 11, 5), late: false }],
    })
    const r = plan(i)
    expect(r.placements.map(span)).toEqual([[now, at(0, 10)], [at(0, 10, 30), at(0, 11, 5)]])
    expect(r.overflow).toEqual([])
    expect(plan({ ...i, previous: r.placements })).toEqual(r)
    // Over, with nobody on the task, its last piece takes them back as it runs, there being room after it.
    const over = { ...i, now: at(0, 10, 30) + 23_456, previous: r.placements }
    expect(plan(over).placements.map(span)).toEqual([[over.now, at(0, 12, 5)]])
  })

  it('replanned every minute between whole minutes while the desk works and estimates are cut, each plan is its own replan', () => {
    const busy = [{ start: at(0, 10), end: at(0, 10, 10) }, { start: at(0, 12, 30), end: at(0, 12, 45) }]
    for (const [min, max] of [[15, 20], [20, 25], [25, 35]]) {
      const estimate: Record<string, number> = { a: 130, b: 115, c: 100 }
      const spent: Record<string, number> = { a: 0, b: 0, c: 0 }
      let previous: ReturnType<typeof plan>['placements'] = []
      for (let m = 0; m <= 150; m++) {
        const now = NOW + m * MIN + 23_456
        // Two estimates are cut while their tasks wait.
        if (m === 15) estimate.b -= 15
        if (m === 70) estimate.c -= 20
        // What is left is rounded up to the grid, as replanned() in the reducer does.
        const tasks = ['a', 'b', 'c']
          .map((id, k) => task(id, Math.ceil((estimate[id] - spent[id]) / 5) * 5, { order: k, ...sessions(min, max) }))
          .filter((t) => t.needMin > 0)
        const i = input(tasks, { now, previous, minChunkMin: min, busy, windows: windows(3) })
        const r = plan(i)
        const label = `${min} to ${max} at minute ${m}`
        expect(plan({ ...i, previous: r.placements }).placements, label).toEqual(r.placements)
        for (const p of r.placements) for (const b of busy) expect(p.end <= b.start || b.end <= p.start, label).toBe(true)
        for (const t of tasks) {
          const mine = r.placements.filter((p) => p.taskId === t.id)
          // Every piece ends on the grid and none is longer than the longest; every piece ahead
          // starts on the grid too, and at most one of them is short of the shortest. The chunk in
          // progress may run short as the desk works it.
          for (const p of mine) {
            expect(p.end - p.start <= max * MIN && p.end % (5 * MIN) === 0, label).toBe(true)
            if (p.start > now) expect(p.start % (5 * MIN), label).toBe(0)
          }
          expect(mine.filter((p) => p.start > now && holds(p) < min).length, label).toBeLessThanOrEqual(1)
          // What the pieces hold and what found no room is the need, to the minute.
          const off = r.overflow.filter((o) => o.taskId === t.id && o.kind === 'no-room').reduce((n, o) => n + o.minutes, 0)
          expect(mine.reduce((n, p) => n + holds(p), 0) + off, label).toBe(t.needMin)
        }
        // The desk works on whatever the plan has at now.
        const current = r.placements.find((p) => p.start <= now && now < p.end)
        if (current) spent[current.taskId] += 1
        previous = r.placements
      }
    }
  })

  it('keeps a break on both sides of every piece, so a piece placed before a kept one leaves the break too', () => {
    // Five minutes into a piece of exactly 15 nobody has worked (the task still needs 30), it stays
    // at now with 10 left. Once it is over the task is placed again around the piece it keeps at
    // 9:20: 9:16 to 9:20 is too short, and 9:20 to 9:35 is taken, so 9:40 after the break.
    const previous = [{ taskId: 'a', start: at(0, 9), end: at(0, 9, 15), late: false }, { taskId: 'a', start: at(0, 9, 20), end: at(0, 9, 35), late: false }]
    const i = input([task('a', 30, sessions(15, 15))], { now: at(0, 9, 5), minChunkMin: 15, breakMin: 5, previous })
    const r = plan(i)
    expect(r.placements.map(span)).toEqual([[at(0, 9, 5), at(0, 9, 15)], [at(0, 9, 20), at(0, 9, 35)]])
    expect(plan({ ...i, previous: r.placements })).toEqual(r)
    const over = { ...i, now: at(0, 9, 16), previous: r.placements }
    const o = plan(over)
    expect(o.placements.map(span)).toEqual([[at(0, 9, 20), at(0, 9, 35)], [at(0, 9, 40), at(0, 9, 55)]])
    expect(plan({ ...over, previous: o.placements })).toEqual(o)
  })

  it('places a piece shorter than the shortest after the rest of its task, so the next plan keeps it', () => {
    // 100 at exactly 30 is 30, 30, 30 and 10. The 10 fits the quarter hour before a meeting, but it
    // was placed there ahead of the task's other pieces, and every plan after that moved it.
    const i = input([task('a', 100, sessions(30, 30))], { minChunkMin: 30, busy: [{ start: at(0, 9, 15), end: at(0, 10) }] })
    const r = plan(i)
    expect(r.placements.map(span)).toEqual([[at(0, 10), at(0, 10, 30)], [at(0, 10, 30), at(0, 11)], [at(0, 11), at(0, 11, 30)], [at(0, 11, 30), at(0, 11, 40)]])
    expect(r.overflow).toEqual([])
    for (const now of [NOW + 1, NOW + MIN, at(0, 9, 7) + 23_456]) expect(plan({ ...i, now, previous: r.placements }), `at ${now - NOW} ms`).toEqual(r)
    // In pieces of exactly 15 the same: six of 15 after the meeting, then the 10.
    const fifteens = input([task('a', 100, sessions(15, 15))], { minChunkMin: 15, busy: [{ start: at(0, 9, 10), end: at(0, 9, 45) }] })
    const f = plan(fifteens)
    expect(lengths(f.placements)).toEqual([15, 15, 15, 15, 15, 15, 10])
    expect(f.placements[0].start).toBe(at(0, 9, 45))
    expect(plan({ ...fifteens, now: NOW + 1, previous: f.placements })).toEqual(f)
  })

  it('a plan made again at the same moment is the same plan, a task up next that only cuts short included', () => {
    // b is up next, may start at 9:30 and cannot be cut at 25 to 35 (40 is 35 and 5); a, due at
    // 15:45 with no spill, takes the room left. The plan made again at that moment used to cut a
    // differently around the pieces it kept, and leave more of it off the calendar.
    const i = input([task('a', 270, { ...sessions(25, 35), due: at(0, 15, 45) }), task('b', 40, { ...sessions(25, 35), rush: true, notBefore: at(0, 9, 30) })], {
      minChunkMin: 25,
      spill: false,
      windows: windows(3, 9, 15),
      busy: [{ start: at(0, 9, 50), end: at(0, 10, 50) }, { start: at(0, 14, 45), end: at(0, 15, 45) }],
    })
    const r = plan(i)
    expect(r.placements.filter((p) => p.taskId === 'b').map(span)).toEqual([[at(0, 10, 50), at(0, 11, 25)], [at(0, 11, 25), at(0, 11, 30)]])
    expect(r.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 60 }])
    const again = plan({ ...i, previous: r.placements })
    expect(again).toEqual(r)
    expect(plan({ ...i, previous: again.placements })).toEqual(r)
  })

  it('while the desk works the plan, the block under it stays, nothing ahead moves and every piece ends on the grid', () => {
    // The desk works whatever the plan has at each moment, the planner runs once a minute between
    // whole minutes, and what is left is rounded up to the grid, as replanned() in the reducer does.
    // The chunk in progress used to be let go from under the desk, and the minutes the clock made
    // were put on the end of a piece ahead, which then moved every minute.
    const busy = [{ start: at(0, 10, 40), end: at(0, 11) }]
    for (const [min, max] of [[15, 20], [20, 25], [25, 35], [30, 30], [30, 120]]) {
      const estimate: Record<string, number> = { a: 130, b: 115, c: 100 }
      const spent: Record<string, number> = { a: 0, b: 0, c: 0 }
      let previous: ReturnType<typeof plan>['placements'] = []
      let before = NOW
      // Six hours of work and a meeting: the desk is done well before 16:00.
      for (let m = 0; m <= 420; m++) {
        const now = NOW + m * MIN + 23_456
        for (const p of previous) spent[p.taskId] += Math.max(0, Math.min(p.end, now) - Math.max(p.start, before))
        before = now
        const tasks = ['a', 'b', 'c']
          .map((id, k) => task(id, Math.ceil((estimate[id] - Math.floor(spent[id] / MIN)) / 5) * 5, { order: k, ...sessions(min, max) }))
          .filter((t) => t.needMin > 0)
        const i = input(tasks, { now, previous, minChunkMin: min, busy, windows: windows(3) })
        const r = plan(i)
        const label = `${min} to ${max} at minute ${m}`
        expect(plan({ ...i, previous: r.placements }), label).toEqual(r)
        const desk = previous.find((p) => p.start <= now && now < p.end)
        if (desk && tasks.some((t) => t.id === desk.taskId)) expect(r.placements.some((p) => p.taskId === desk.taskId && p.start <= now && now < p.end), label).toBe(true)
        for (const p of previous.filter((q) => q.start > now)) expect(r.placements, label).toContainEqual(p)
        for (const p of r.placements) {
          expect(p.end % (5 * MIN), label).toBe(0)
          if (p.start > now) expect(p.start % (5 * MIN), label).toBe(0)
        }
        previous = r.placements
      }
      // The desk worked each task for its estimate, to the minute.
      expect(Object.values(spent).map((ms) => Math.round(ms / MIN)), `${min} to ${max}`).toEqual([130, 115, 100])
    }
  })

  it('a meeting that lands on the chunk in progress cuts it short there, and a plan made again at that moment keeps it', () => {
    // a was planned 9:00 to 10:00 and the desk has worked it ten minutes when a meeting lands. The
    // chunk in progress stops at the meeting, or at the grid step before it, and the rest follows
    // it. The chunk used to run on over the meeting, and the plan made again at that moment let
    // go of it.
    const cases: [meeting: [number, number], rest: [number, number]][] = [
      [[at(0, 9, 40), at(0, 9, 50)], [at(0, 9, 50), at(0, 10, 10)]],
      [[at(0, 9, 42), at(0, 9, 52)], [at(0, 9, 55), at(0, 10, 15)]],
    ]
    for (const [[start, end], rest] of cases) {
      for (const now of [at(0, 9, 10), at(0, 9, 10) + 23_456]) {
        const i = input([task('a', 50, sessions(30, 120))], { now, minChunkMin: 30, busy: [{ start, end }], previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 10), late: false }] })
        const r = plan(i)
        const label = `meeting at ${(start - NOW) / MIN}, now ${(now - NOW) / MIN}`
        expect(r.placements.map(span), label).toEqual([[now, at(0, 9, 40)], rest])
        expect(r.overflow, label).toEqual([])
        expect(plan({ ...i, previous: r.placements }), label).toEqual(r)
      }
    }
  })

  it('keeps the chunk the desk works for a task there is no room to finish', () => {
    // 100 at exactly 30 in half an hour of work time, seven minutes in: 95 is left and the chunk
    // holds 25 of it, less than the shortest piece, so it used to go from under the desk, though
    // there is no room for the rest of the task anyway.
    const i = input([task('a', 95, sessions(30, 30))], {
      now: at(0, 9, 7),
      minChunkMin: 30,
      windows: [{ start: at(0, 9), end: at(0, 9, 30) }],
      previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 9, 30), late: false }],
    })
    const r = plan(i)
    expect(r.placements.map(span)).toEqual([[at(0, 9, 7), at(0, 9, 30)]])
    expect(r.overflow).toEqual([{ taskId: 'a', kind: 'no-room', minutes: 70 }])
    expect(plan({ ...i, previous: r.placements })).toEqual(r)
  })

  it('places all of the task ranked first, even when that leaves a later one off the calendar', () => {
    // a is due first and only cuts short at exactly 30 (100 is 30, 30, 30 and 10). Cut as before
    // the rule it placed 60 and left 40 off, which made room for b; now it places all of itself and
    // b, which may not be split, finds no room. The ranking decides, not the minutes left off.
    const r = plan(input([task('a', 100, { ...sessions(30, 30), due: at(0, 12) }), task('b', 60, { order: 1, splittable: false })], { minChunkMin: 30, windows: [{ start: at(0, 9), end: at(0, 11) }] }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 30)], [at(0, 9, 30), at(0, 10)], [at(0, 10), at(0, 10, 30)], [at(0, 10, 30), at(0, 10, 40)]])
    expect(r.overflow).toEqual([{ taskId: 'b', kind: 'no-room', minutes: 60 }])
  })

  it('nobody working a task never sheds five-minute pieces, even where pieces that short are allowed', () => {
    for (const splittable of [true, false]) {
      for (const least of [5, 10, 30]) {
        let previous: ReturnType<typeof plan>['placements'] = []
        for (let m = 0; m <= 90; m++) {
          const now = NOW + m * MIN + 23_456
          const r = plan(input([task('a', 150, { ...sessions(least, 120), splittable })], { now, minChunkMin: least, previous }))
          // The first plan's two pieces, or one for a task that may not be split, which moves on with
          // the clock, there being room after it. The piece at now keeps its end, with its later
          // piece right after it, which stays: what the clock ate is planned once the first is over.
          expect(r.placements.length).toBe(splittable ? 2 : 1)
          expect(r.placements.reduce((n, p) => n + holds(p), 0)).toBeLessThanOrEqual(150)
          if (!splittable) expect(holds(r.placements[0])).toBe(150)
          expect(r.overflow).toEqual([])
          for (const p of r.placements) expect(p.end % (5 * MIN)).toBe(0)
          for (const p of previous) if (p.start > now) expect(r.placements).toContainEqual(p)
          previous = r.placements
        }
      }
    }
  })

  it('the block under a desk working the plan stays, whatever the estimate', () => {
    // The need is the reducer's: the estimate less the whole minutes worked, rounded up to the grid.
    for (const estimate of [21, 44, 47, 63, 118]) {
      let previous: ReturnType<typeof plan>['placements'] = []
      let spent = 0
      let from: number | null = null
      let last = NOW
      for (let m = 0; m <= 180; m++) {
        const now = NOW + m * MIN + 500
        if (from !== null) spent += Math.max(0, now - Math.max(last, from))
        last = now
        const need = Math.ceil((estimate - Math.floor(spent / MIN)) / 5) * 5
        if (need <= 0) break
        // What the desk works, and what the task really has left, as replanned() in the reducer says.
        const working = from !== null && now >= from ? { id: 'a', left: estimate - spent / MIN } : null
        const r = plan(input([task('a', need, sessions(30, 120))], { now, minChunkMin: 30, previous, working }))
        if (from === null) from = r.placements[0].start
        else if (now >= from) expect(r.placements.some((p) => p.start <= now && now < p.end)).toBe(true)
        previous = r.placements
      }
      expect(Math.floor(spent / MIN)).toBeGreaterThanOrEqual(estimate)
    }
  })

  it('the block under a desk working late stays, and the task\'s later pieces move once or twice at most', () => {
    // The desk is told what the task really has left; the need is the reducer's, rounded up.
    for (const late of [0.3, 2, 7]) {
      for (const estimate of [47, 63, 118, 200]) {
        let previous: ReturnType<typeof plan>['placements'] = []
        let spent = 0
        let from: number | null = null
        let last = NOW
        let moved = 0
        for (let m = 0; m <= 260; m++) {
          const now = NOW + m * MIN + 17_000
          if (from !== null) spent += Math.max(0, now - Math.max(last, from))
          last = now
          const need = Math.ceil((estimate - Math.floor(spent / MIN)) / 5) * 5
          if (need <= 0) break
          const working = from !== null && now >= from ? { id: 'a', left: estimate - spent / MIN } : null
          const r = plan(input([task('a', need, sessions(30, 60))], { now, minChunkMin: 30, previous, working }))
          if (from === null) from = r.placements[0].start + late * MIN
          else if (now >= from) expect(r.placements.some((p) => p.start <= now && now < p.end)).toBe(true)
          const seen = new Set(previous.map((p) => `${p.start}|${p.end}`))
          if (previous.length > 0 && r.placements.some((p) => p.start > now && !seen.has(`${p.start}|${p.end}`))) moved++
          expect(plan(input([task('a', need, sessions(30, 60))], { now, minChunkMin: 30, previous: r.placements, working }))).toEqual(r)
          previous = r.placements
        }
        // Once while nobody has started the block (the clock eats into it), once when the desk starts behind it.
        expect(moved).toBeLessThanOrEqual(2)
      }
    }
  })

  it('an entry with no estimate plans nothing more while the block the desk works runs, then its next session under the desk', () => {
    // Its length is not used up by desk time, so what it has after the block would grow with the clock.
    const previous = [{ taskId: 'a', start: at(0, 9), end: at(0, 10), late: false }]
    const r = plan(input([task('a', 60, sessions(60, 120))], { now: at(0, 9, 35), minChunkMin: 60, previous, working: { id: 'a', left: 60 } }))
    expect(r.placements.map(span)).toEqual([[at(0, 9, 35), at(0, 10)]])
    // Over, with the desk still on it and nothing else planned: its next session starts where the desk is.
    const now = at(0, 10) + 17_000
    const next = plan(input([task('a', 60, sessions(60, 120))], { now, minChunkMin: 60, previous: r.placements, working: { id: 'a', left: 60 } }))
    expect(next.placements.map(span)).toEqual([[now, at(0, 11, 5)]])
  })

  it('a task that may not be split stays one piece when the clock eats into it', () => {
    const t = task('a', 60, { minChunkMin: 10, splittable: false })
    const first = plan(input([t], { now: NOW + 23_000, minChunkMin: 10 }))
    expect(first.placements.map(span)).toEqual([[at(0, 9, 5), at(0, 10, 5)]])
    for (const idle of [3, 12, 40]) {
      const r = plan(input([t], { now: NOW + idle * MIN + 17_000, minChunkMin: 10, previous: first.placements }))
      expect(r.placements).toHaveLength(1)
      expect(holds(r.placements[0])).toBe(60)
    }
    // With a meeting after it, it has no room to move on: it stays at now, one piece, and once it is
    // over the task is placed whole where it fits.
    const busy = [{ start: at(0, 10, 5), end: at(0, 11) }]
    const now = NOW + 40 * MIN + 17_000
    const r = plan(input([t], { now, minChunkMin: 10, previous: first.placements, busy }))
    expect(r.placements.map(span)).toEqual([[now, at(0, 10, 5)]])
    const over = plan(input([t], { now: at(0, 10, 5) + 17_000, minChunkMin: 10, previous: r.placements, busy }))
    expect(over.placements.map(span)).toEqual([[at(0, 11), at(0, 12)]])
  })

  it('a block nobody works never pushes out a piece of another task, and comes back whole once it is over', () => {
    // a's chunk in progress is followed at once by b's; nobody works a.
    let previous = [
      { taskId: 'a', start: at(0, 9), end: at(0, 9, 30), late: false },
      { taskId: 'b', start: at(0, 9, 30), end: at(0, 10), late: false },
    ]
    const tasks = [task('a', 30, sessions(5, 120)), task('b', 30, { ...sessions(5, 120), order: 1 })]
    for (let m = 1; m <= 40; m++) {
      const r = plan(input(tasks, { now: NOW + m * MIN + 23_456, minChunkMin: 5, previous }))
      const mine = r.placements.filter((p) => p.taskId === 'a')
      if (m < 30) {
        expect(r.placements.find((p) => p.taskId === 'b')).toMatchObject({ start: at(0, 9, 30), end: at(0, 10) })
        expect(mine.map((p) => p.end)).toEqual([at(0, 9, 30)])
      } else expect(mine.map(span)).toEqual([[at(0, 10), at(0, 10, 30)]])
      previous = r.placements
    }
  })

  it('minutes added to a task go to the first room, not onto its last piece', () => {
    const previous = [
      { taskId: 'a', start: at(0, 9, 30), end: at(0, 10), late: false },
      { taskId: 'a', start: at(0, 14), end: at(0, 14, 30), late: false },
    ]
    const busy = [{ start: at(0, 10, 30), end: at(0, 14) }]
    const r = plan(input([task('a', 90, sessions(30, 30))], { minChunkMin: 30, previous, busy }))
    expect(r.placements.map(span)).toEqual([[at(0, 9), at(0, 9, 30)], [at(0, 9, 30), at(0, 10)], [at(0, 14), at(0, 14, 30)]])
  })
})

// Each of these was found by a verifier replaying the planner minute by minute; the comment names
// what went wrong before.
describe('the session in progress', () => {
  const s = { minChunkMin: 30, maxChunkMin: 120 }
  const SEC = 1000

  it('a desk a second behind the plan leaves no five-minute tail, and the next task keeps its place', () => {
    // Was: a[now-10:00] b[10:00-10:30] a[10:30-10:35] from 0.6 seconds behind.
    const fresh = plan(input([task('a', 60, s), task('b', 30, { ...s, order: 1 })], { minChunkMin: 30 }))
    for (const behind of [0.4, 0.6, 1, 20]) {
      let previous = fresh.placements
      for (const m of [1, 5, 30, 59]) {
        const now = at(0, 9, m) + 30 * SEC
        const spent = (now - at(0, 9) - behind * SEC) / MIN
        const need = Math.ceil((60 - Math.floor(spent)) / 5) * 5
        const r = plan(input([task('a', need, s), task('b', 30, { ...s, order: 1 })], { now, minChunkMin: 30, previous, working: { id: 'a', left: 60 - spent } }))
        expect(r.placements.map((p) => [p.taskId, ...span(p)])).toEqual([['a', now, at(0, 10)], ['b', at(0, 10), at(0, 10, 30)]])
        previous = r.placements
      }
    }
  })

  it('a task that may not be split, worked late, stays one piece and keeps its end', () => {
    // Was: a[now-10:00] a[10:00-10:10], or with a meeting at 10:00 a second piece after it.
    const t = (need: number) => task('a', need, { minChunkMin: 30, maxChunkMin: null, splittable: false })
    for (const busy of [[], [{ start: at(0, 10), end: at(0, 10, 30) }]]) {
      let previous = [{ taskId: 'a', start: at(0, 9), end: at(0, 10), late: false }]
      for (const m of [10.5, 11.5, 15.5, 30.5]) {
        const now = at(0, 9) + m * MIN
        const spent = m - 10
        const r = plan(input([t(Math.ceil((60 - Math.floor(spent)) / 5) * 5)], { now, busy, minChunkMin: 30, previous, working: { id: 'a', left: 60 - spent } }))
        expect(r.placements.map(span)).toEqual([[now, at(0, 10)]])
        previous = r.placements
      }
    }
  })

  it('a block nobody works never grows over the next task as the clock runs', () => {
    // Was: b moved from 9:45 to 9:50, 9:55 and 10:00 as a grew to hold its rounded need.
    const base = input([task('a', 45, s), task('b', 30, { ...s, order: 1 })], { minChunkMin: 30 })
    let previous = plan(base).placements
    for (const m of [1, 5, 6, 7, 11, 16]) {
      const r = plan({ ...base, now: at(0, 9, m) + 23_456, previous })
      expect(r.placements.find((p) => p.taskId === 'b')).toMatchObject({ start: at(0, 9, 45), end: at(0, 10, 15) })
      previous = r.placements
    }
  })

  it('the desk working late never pushes out another task\'s block', () => {
    // Was: c moved from 10:30 to 10:40 for minutes the desk fell behind before a meeting.
    const previous = [
      { taskId: 'a', start: at(0, 9), end: at(0, 9, 30), late: false },
      { taskId: 'a', start: at(0, 10), end: at(0, 10, 30), late: false },
      { taskId: 'c', start: at(0, 10, 30), end: at(0, 11), late: false },
    ]
    const i = input([task('a', 60, s), task('c', 30, { ...s, order: 1 })], { minChunkMin: 30, busy: [{ start: at(0, 9, 30), end: at(0, 10) }], previous, now: at(0, 9, 7) + 23 * SEC, working: { id: 'a', left: 60 } })
    const r = plan(i)
    expect(r.placements.find((p) => p.taskId === 'c')).toEqual(previous[2])
    expect(plan({ ...i, previous: r.placements })).toEqual(r)
  })

  it('a plan made again at the same moment reports the same past due', () => {
    // Was: the late piece kept from the first plan was never reported past due again.
    const i = input([task('x', 60, { ...s, due: at(0, 9, 30) })], { minChunkMin: 30 })
    const r = plan(i)
    expect(r.overflow).toEqual([{ taskId: 'x', kind: 'past-due', minutes: 30 }])
    expect(plan({ ...i, previous: r.placements })).toEqual(r)
  })

  it('the desk\'s block starting at this very moment is never released for a task due sooner', () => {
    // Was: at 9:00:00.000 exactly, x took 9:00 and the desk's task went to 9:30.
    const previous = [{ taskId: 'a', start: at(0, 9), end: at(0, 9, 30), late: false }]
    const tasks = [task('a', 30, s), task('x', 30, { ...s, order: 1, due: at(0, 9, 45) })]
    for (const now of [at(0, 9), at(0, 9) + 1]) {
      const r = plan(input(tasks, { minChunkMin: 30, previous, now, working: { id: 'a', left: 30 } }))
      expect(r.placements[0]).toMatchObject({ taskId: 'a', start: now, end: at(0, 9, 30) })
    }
  })

  it('a plan made again under the desk at a moment on the grid is the same plan', () => {
    // Was: the fourth piece shrank from 11:50-12:10 to 11:50-12:05 on the second run.
    const a = task('a', 110, { minChunkMin: 15, maxChunkMin: 20 })
    for (const now of [at(0, 10, 50), at(0, 10, 50) + 1]) {
      const i = input([a], { minChunkMin: 15, now, working: { id: 'a', left: 105.005 } })
      const first = plan(i)
      expect(plan({ ...i, previous: first.placements })).toEqual(first)
    }
  })

  it('the block the desk works is never longer than the longest, after the longest is lowered', () => {
    // Was: 64.5 minutes against a longest of 60, its end rounded up past it.
    const previous = [{ taskId: 'a', start: at(0, 9), end: at(0, 11), late: false }]
    const now = at(0, 9, 10) + 30 * SEC
    const r = plan(input([task('a', 110, { minChunkMin: 30, maxChunkMin: 60 })], { minChunkMin: 30, previous, now, working: { id: 'a', left: 109.5 } }))
    expect(r.placements[0].start).toBe(now)
    expect(r.placements.every((p) => p.end - p.start <= 60 * MIN)).toBe(true)
    expect(r.placements.reduce((n, p) => n + holds(p), 0)).toBe(110)
  })

  it('minutes released for a task due sooner are placed again, not hidden behind the desk', () => {
    // Was: the desk's task lost its later 60 minutes to a task due at 11:00 and showed 25 of them.
    const t0 = task('t0', 115, { minChunkMin: 30, maxChunkMin: 90, due: at(0, 19) })
    const t1 = task('t1', 10, { minChunkMin: 30, maxChunkMin: 120, due: at(0, 11), order: 1 })
    const t2 = task('t2', 75, { minChunkMin: 30, maxChunkMin: 120, order: 2 })
    const previous = [
      { taskId: 't1', start: at(0, 9), end: at(0, 9, 10), late: false },
      { taskId: 't0', start: at(0, 9, 10), end: at(0, 10, 40), late: false },
      { taskId: 't0', start: at(0, 10, 40), end: at(0, 11, 40), late: false },
      { taskId: 't2', start: at(0, 11, 40), end: at(0, 12, 55), late: false },
    ]
    const now = at(0, 9, 47) + 36_600
    const r = plan(input([t0, t1, t2], { minChunkMin: 30, busy: [{ start: at(0, 13, 5), end: at(0, 14, 5) }], previous, now, working: { id: 't0', left: 114.9 } }))
    expect(r.placements.find((p) => p.taskId === 't1')).toMatchObject({ start: at(0, 10, 40), end: at(0, 10, 50) })
    const after = r.placements.filter((p) => p.taskId === 't0' && p.start > now)
    expect(after.reduce((n, p) => n + holds(p), 0)).toBe(60)
    expect(after.every((p) => holds(p) >= 30)).toBe(true)
    expect(r.overflow).toEqual([])
  })

  it('what the desk falls behind, hidden while its session runs, never leaves a piece shorter than the shortest', () => {
    // Was: t2[12:10-12:35], 25 minutes with a shortest of 30, for the most a session may hide.
    const t2 = task('t2', 85, { minChunkMin: 30, maxChunkMin: 60, due: at(0, 10) })
    const tasks = [t2, task('t0', 20, { minChunkMin: 30, maxChunkMin: 120, order: 1 }), task('t1', 60, { minChunkMin: 15, maxChunkMin: 120, order: 2 })]
    const previous = [
      { taskId: 't2', start: at(0, 9), end: at(0, 10), late: false },
      { taskId: 't2', start: at(0, 10), end: at(0, 10, 50), late: true },
      { taskId: 't0', start: at(0, 10, 50), end: at(0, 11, 10), late: false },
      { taskId: 't1', start: at(0, 11, 10), end: at(0, 12, 10), late: false },
    ]
    const now = at(0, 10, 35) + 40_800
    const r = plan(input(tasks, { minChunkMin: 30, previous, now, working: { id: 't2', left: 82.95 } }))
    expect(r.placements[0]).toMatchObject({ taskId: 't2', start: now, end: at(0, 10, 50) })
    const later = r.placements.filter((p) => p.taskId === 't2' && p.start > now)
    expect(later.length).toBeGreaterThan(0)
    expect(later.every((p) => holds(p) >= 30)).toBe(true)
  })
  // Last time's no-room, as the reducer passes it: owed, not time fallen behind.
  const owedOf = (r: { overflow: { taskId: string; kind: string; minutes: number }[] }) =>
    r.overflow.reduce<Record<string, number>>((m, o) => (o.kind === 'no-room' ? { ...m, [o.taskId]: (m[o.taskId] ?? 0) + o.minutes } : m), {})

  it('minutes with no room stay reported while the session at now runs, and a plan made again is the same', () => {
    // Was: A[9:00-10:00] | no-room 60, then no overflow at all on the plan made again: the session hid them.
    const t = (need: number) => task('A', need, { minChunkMin: 60, maxChunkMin: 120 })
    const one = { windows: [{ start: at(0, 9), end: at(0, 10) }], minChunkMin: 60 }
    const first = plan(input([t(120)], one))
    expect(first.overflow).toEqual([{ taskId: 'A', kind: 'no-room', minutes: 60 }])
    expect(plan(input([t(120)], { ...one, previous: first.placements, owed: owedOf(first) }))).toEqual(first)
    for (const desk of [false, true]) {
      let prev = first
      for (const m of [1.5, 30.5, 59.5]) {
        const now = at(0, 9) + m * MIN
        const need = Math.ceil((120 - (desk ? Math.floor(m) : 0)) / 5) * 5
        const i = input([t(need)], { ...one, now, previous: prev.placements, owed: owedOf(prev), working: desk ? { id: 'A', left: 120 - m } : null })
        const r = plan(i)
        expect(r.overflow).toEqual([{ taskId: 'A', kind: 'no-room', minutes: 60 }])
        expect(plan({ ...i, previous: r.placements, owed: owedOf(r) })).toEqual(r)
        prev = r
      }
    }
  })

  it('a task whose minutes cut no other way keeps its short last piece as the clock runs, and the next task keeps its place', () => {
    // Was: A's last piece grew five minutes every five minutes, and B moved with it four times.
    const A = task('A', 50, { due: at(0, 10), minChunkMin: 40, maxChunkMin: 45 })
    const B = task('B', 60, { order: 1, minChunkMin: 30, maxChunkMin: 60 })
    const one = { windows: [{ start: at(0, 9), end: at(0, 12) }], minChunkMin: 30 }
    for (const working of [null, { id: 'A', left: 50 }]) {
      let r = plan(input([A, B], { ...one, working }))
      const b = r.placements.filter((p) => p.taskId === 'B')
      for (let m = 1; m <= 40; m++) {
        r = plan(input([A, B], { ...one, now: at(0, 9, m) + 30 * SEC, previous: r.placements, owed: owedOf(r), working }))
        expect(r.placements.filter((p) => p.taskId === 'B')).toEqual(b)
      }
    }
  })

  it('a short last piece nobody is getting to stays where it is while the session before it runs', () => {
    // Was: drills ~45 cut 35 + 10; at 9:10, with nobody at the desk, the 10 jumped to 10:50 and grew.
    const drills = task('drills', 45, { minChunkMin: 25, maxChunkMin: 35 })
    const deep = task('deep', 120, { order: 1, minChunkMin: 25, maxChunkMin: 35 })
    let r = plan(input([drills, deep], { minChunkMin: 25 }))
    const tail = r.placements.filter((p) => p.taskId === 'drills')[1]
    expect(holds(tail)).toBe(10)
    for (let m = 1; m <= 34; m++) {
      r = plan(input([drills, deep], { minChunkMin: 25, now: at(0, 9, m) + 17 * SEC, previous: r.placements, owed: owedOf(r) }))
      expect(r.placements.filter((p) => p.taskId === 'drills')[1]).toEqual(tail)
    }
  })

  it("the desk's session ends where the desk finishes it, and keeps that end as it works", () => {
    // Was: lowered to 60 at 9:45 with 34.97 minutes worked, the session ended at 10:20, then 10:15 a minute later.
    const deep = (need: number) => task('deep', need, { minChunkMin: 30, maxChunkMin: 120 })
    let previous = [{ taskId: 'deep', start: at(0, 9), end: at(0, 10, 50), late: false }]
    for (const [now, spent] of [[at(0, 9, 45) + 250, 34.97], [at(0, 9, 45) + 17_000, 35.25], [at(0, 9, 55) + 17_000, 45.25]] as const) {
      const r = plan(input([deep(Math.ceil((60 - Math.floor(spent)) / 5) * 5)], { minChunkMin: 30, now, previous, working: { id: 'deep', left: 60 - spent } }))
      expect(r.placements).toEqual([{ taskId: 'deep', start: now, end: at(0, 10, 15), late: false }])
      previous = r.placements
    }
  })

  it('a task that may not be split stays one piece when its session at now has nobody on it', () => {
    // Was: a[..-10:00] b[10:00-11:00] a[11:00-12:00], the task in two pieces after it stopped being splittable.
    const tasks = [task('a', 120, { minChunkMin: 30, maxChunkMin: null, splittable: false }), task('b', 60, { minChunkMin: 30, maxChunkMin: 120, order: 1 })]
    const previous = [
      { taskId: 'a', start: at(0, 9), end: at(0, 10), late: false },
      { taskId: 'b', start: at(0, 10), end: at(0, 11), late: false },
      { taskId: 'a', start: at(0, 11), end: at(0, 12), late: false },
    ]
    for (const now of [at(0, 9) + 1, at(0, 9, 7) + 23 * SEC]) {
      const r = plan(input(tasks, { minChunkMin: 30, now, previous }))
      expect(r.placements.filter((p) => p.taskId === 'a')).toHaveLength(1)
    }
  })

  it('a session nobody is on never moves on into room a task due sooner needs', () => {
    // Was: n[9:07-10:05] and x[10:05-10:35], five minutes past its due, with y released for x and without y.
    const s30 = { minChunkMin: 30, maxChunkMin: 120 }
    const now = at(0, 9, 7) + 23 * SEC
    const tasks = [task('n', 60, { ...s30, order: 1 }), task('y', 60, { ...s30, order: 2 }), task('x', 30, { ...s30, order: 0, due: at(0, 10, 30) })]
    for (const withY of [true, false]) {
      const previous = [{ taskId: 'n', start: at(0, 9), end: at(0, 10), late: false }, ...(withY ? [{ taskId: 'y', start: at(0, 10), end: at(0, 11), late: false }] : [])]
      const i = input(withY ? tasks : tasks.filter((t) => t.id !== 'y'), { minChunkMin: 30, now, previous })
      const r = plan(i)
      expect(r.placements.find((p) => p.taskId === 'x')).toEqual({ taskId: 'x', start: at(0, 10), end: at(0, 10, 30), late: false })
      expect(r.overflow).toEqual([])
      expect(plan({ ...i, previous: r.placements })).toEqual(r)
    }
  })

  it('a session nobody is on moves on into room a piece with something fixed on it leaves, the same way when the plan is made again', () => {
    // Was: a[9:30-10:00] the first time and a[9:30-10:30] the next, though b's piece left 10:00-10:30 the first time.
    const now = at(0, 9, 30) + 30 * SEC
    const i = input([task('a', 60, { minChunkMin: 30, maxChunkMin: 120 }), task('b', 60, { minChunkMin: 30, maxChunkMin: null, splittable: false, order: 1 })], {
      minChunkMin: 30,
      now,
      busy: [{ start: at(0, 10, 30), end: at(0, 11) }],
      previous: [{ taskId: 'a', start: at(0, 9), end: at(0, 10), late: false }, { taskId: 'b', start: at(0, 10), end: at(0, 11), late: false }],
    })
    const r = plan(i)
    expect(plan({ ...i, previous: r.placements, owed: owedOf(r) })).toEqual(r)
  })

  it('minutes something fixed takes from a later piece are placed or reported once, the same way when the plan is made again', () => {
    // Was: no-room 30 the first time, and the plan made again hid the 30 behind the session at now.
    const now = at(0, 9, 30) + 30 * SEC
    const i = input([task('a', 60, { minChunkMin: 30, maxChunkMin: 120 }), task('b', 350, { minChunkMin: 30, maxChunkMin: 360, order: 1 })], {
      minChunkMin: 30,
      now,
      horizonEnd: at(0, 17),
      busy: [{ start: at(0, 16), end: at(0, 17) }],
      previous: [
        { taskId: 'a', start: at(0, 9), end: at(0, 10), late: false },
        { taskId: 'b', start: at(0, 10, 10), end: at(0, 16), late: false },
        { taskId: 'a', start: at(0, 16), end: at(0, 16, 30), late: false },
      ],
    })
    const r = plan(i)
    const again = plan({ ...i, previous: r.placements, owed: owedOf(r) })
    expect(again).toEqual(r)
  })
  it('a session nobody is on, held back for a task past its due, stays held back when the plan is made again', () => {
    // Was: t0 kept its end at 14:00, then moved on to 14:05 when the plan was made again at the same
    // moment, the late task's pieces kept there rather than placed there.
    const m = (x: number) => NOW + x * MIN
    const i = input([
      task('t0', 35, { order: 0, minChunkMin: 30, maxChunkMin: 45 }),
      task('t2', 70, { due: m(474), order: 2, minChunkMin: 30, maxChunkMin: 45 }),
    ], {
      now: NOW + 16320500,
      horizonEnd: m(3780),
      windows: [{ start: m(0), end: m(480) }, { start: m(1440), end: m(1920) }, { start: m(2880), end: m(3360) }],
      busy: [{ start: m(15), end: m(25) }, { start: m(30), end: m(45) }, { start: m(65), end: m(95) }, { start: m(100), end: m(130) }, { start: m(220), end: m(235) }, { start: m(325), end: m(340) }, { start: m(400), end: m(430) }, { start: m(435), end: m(450) }, { start: m(470), end: m(480) }, { start: m(500), end: m(560) }],
      previous: [{ taskId: 't2', start: NOW + 15052809, end: m(265), late: false }, { taskId: 't0', start: m(265), end: m(300), late: false }, { taskId: 't2', start: m(340), end: m(380), late: false }],
      minChunkMin: 30,
      spill: true,
      mode: 'done',
      working: null,
    })
    const r = plan(i)
    expect(r.placements[0]).toMatchObject({ taskId: 't0', end: m(300) })
    expect(plan({ ...i, previous: r.placements, owed: owedOf(r) })).toEqual(r)
  })

  it('a plan made again after the desk was pulled to now is the same plan', () => {
    // Was: the plan made again judged t1's pieces by a fresh pass without the pull, dropped its
    // piece at 14:00 and reported 15 more minutes with no room.
    const m = (x: number) => NOW + x * MIN
    const i = input([
      task('t0', 100, { order: 0, minChunkMin: 15, maxChunkMin: 15 }),
      task('t1', 180, { due: m(319), rush: true, order: 1, minChunkMin: 15, maxChunkMin: 20 }),
      task('t2', 170, { order: 2, splittable: false, minChunkMin: 15, maxChunkMin: null }),
      task('t3', 5, { order: 3, minChunkMin: 15, maxChunkMin: 15 }),
    ], {
      now: NOW + 199000,
      horizonEnd: m(480),
      windows: [{ start: m(0), end: m(480) }, { start: m(1440), end: m(1920) }, { start: m(2880), end: m(3360) }],
      busy: [{ start: m(20), end: m(25) }, { start: m(30), end: m(40) }, { start: m(60), end: m(75) }, { start: m(80), end: m(95) }, { start: NOW + 11322000, end: NOW + 14922000 }, { start: NOW + 17622000, end: NOW + 17922000 }, { start: NOW + 19122000, end: NOW + 19722000 }, { start: NOW + 20922000, end: NOW + 21522000 }, { start: NOW + 21822000, end: NOW + 22122000 }, { start: NOW + 22422000, end: NOW + 24222000 }],
      previous: [],
      minChunkMin: 15,
      spill: false,
      mode: 'done',
      working: { id: 't0', left: 100 },
    })
    const r = plan(i)
    expect(r.placements[0]).toMatchObject({ taskId: 't0', start: i.now, pulled: true })
    expect(plan({ ...i, previous: r.placements, owed: owedOf(r) })).toEqual(r)
  })
})

describe("the desk's session at now", () => {
  const s = { minChunkMin: 30, maxChunkMin: 60 }
  const SEC = 1000

  it('the plan shows the desk at now when nothing kept holds it, and the task keeps no more than it needs ahead', () => {
    // Was: started at 6:05 from its 11:05 block, the plan left now empty and kept tailor at 11:05.
    const now = at(0, 9, 5) + 12 * SEC
    const previous = [
      { taskId: 'other', start: at(0, 10), end: at(0, 11), late: false },
      { taskId: 'tailor', start: at(0, 11, 5), end: at(0, 11, 50), late: false },
    ]
    const tasks = [task('other', 60, s), task('tailor', 45, { ...s, order: 1 })]
    const r = plan(input(tasks, { minChunkMin: 30, now, previous, working: { id: 'tailor', left: 45 } }))
    // It ends where the desk finishes the task: 45 minutes from 9:05:12, on the grid.
    expect(r.placements[0]).toEqual({ taskId: 'tailor', start: now, end: at(0, 9, 55), late: false, pulled: true })
    expect(r.placements.filter((p) => p.taskId === 'tailor')).toHaveLength(1)
    expect(r.placements.find((p) => p.taskId === 'other')).toEqual(previous[0])
    // A minute on, the session is the desk's and holds still.
    const later = at(0, 9, 6) + 12 * SEC
    const again = plan(input(tasks, { minChunkMin: 30, now: later, previous: r.placements, working: { id: 'tailor', left: 44 } }))
    expect(again.placements[0]).toEqual({ taskId: 'tailor', start: later, end: at(0, 9, 55), late: false, pulled: true })
  })

  it('the desk puts its task at now ahead of fresh pieces, and never moves a piece kept from last time', () => {
    // Was: after a change released the plan, a late task took now while the desk ran another.
    const now = at(0, 9, 15) + 14 * SEC
    const tasks = [task('emails', 20, { ...s, due: at(0, 9), minChunkMin: 15 }), task('footwork', 25, { ...s, order: 1, minChunkMin: 15 })]
    const r = plan(input(tasks, { minChunkMin: 15, now, working: { id: 'footwork', left: 25 } }))
    expect(r.placements.map((p) => [p.taskId, p.start, p.end, !!p.pulled])).toEqual([
      ['footwork', now, at(0, 9, 45), true],
      ['emails', at(0, 9, 45), at(0, 10, 5), false],
    ])
    // Another task kept at now keeps it: a pick off the plan does not move the plan.
    const kept = [{ taskId: 'emails', start: at(0, 9), end: at(0, 9, 20), late: true }]
    const off = plan(input(tasks, { minChunkMin: 15, now, previous: kept, working: { id: 'footwork', left: 25 } }))
    // Its last session, nobody on it, moves on whole, as any.
    expect(off.placements[0]).toMatchObject({ taskId: 'emails', start: now, end: at(0, 9, 35) })
    expect(off.placements.some((p) => p.pulled)).toBe(false)
  })

  it('a session placed at now only for the desk goes once the desk has left its task', () => {
    const now = at(0, 9, 20)
    const tasks = [task('a', 60, s), task('b', 30, { ...s, order: 1 })]
    const previous = [{ taskId: 'b', start: at(0, 9, 5), end: at(0, 9, 35), late: false, pulled: true }]
    // The desk went to a: a holds now, b's session is no plan.
    const r = plan(input(tasks, { minChunkMin: 30, now, previous, working: { id: 'a', left: 60 } }))
    expect(r.placements[0]).toMatchObject({ taskId: 'a', start: now })
    // The desk stood down: the plan is the plan again.
    const idle = plan(input(tasks, { minChunkMin: 30, now, previous }))
    expect(idle.placements.some((p) => p.pulled)).toBe(false)
    expect(idle.placements[0]).toMatchObject({ taskId: 'a' })
  })

  it("the desk's task already planned at now is the plan's, not pulled", () => {
    const r = plan(input([task('a', 60, s), task('b', 30, { ...s, order: 1 })], { minChunkMin: 30, now: at(0, 9) + 30 * SEC, working: { id: 'a', left: 60 } }))
    expect(r.placements[0]).toMatchObject({ taskId: 'a', start: at(0, 9) + 30 * SEC })
    expect(r.placements[0].pulled).toBeUndefined()
  })

  it('the session placed at now ends where the desk finishes its task, on the grid', () => {
    // Was: a 15-minute task started at 9:49 ended at 10:00, its last four minutes placed nowhere.
    const now = at(0, 9, 49)
    const r = plan(input([task('nda', 15, s)], { minChunkMin: 30, now, working: { id: 'nda', left: 15 } }))
    expect(r.placements).toEqual([{ taskId: 'nda', start: now, end: at(0, 10, 5), late: false }])
    // A minute on it holds still, nothing left over to place.
    const later = plan(input([task('nda', 14, s)], { minChunkMin: 30, now: at(0, 9, 50), previous: r.placements, working: { id: 'nda', left: 14 } }))
    expect(later.placements).toEqual([{ taskId: 'nda', start: at(0, 9, 50), end: at(0, 10, 5), late: false }])
    expect(r.overflow).toEqual([])
  })

  it('a session placed at now beside a piece of its task kept ahead leaves that piece the step it started in', () => {
    // The session holds the grid step it started in; the minutes of that step it does not cover are
    // never a five-minute piece of their own next to the piece kept ahead.
    const cfg = { minChunkMin: 45, maxChunkMin: 60 }
    const now = at(0, 9, 5) + 17_000
    const busy = [{ start: at(0, 9, 50), end: at(0, 10) }]
    const previous = [{ taskId: 'a', start: at(0, 10), end: at(0, 10, 55), late: false }]
    const r = plan(input([task('a', 90, cfg)], { now, busy, previous, working: { id: 'a', left: 90 } }))
    expect(r.placements.map(span)).toEqual([[now, at(0, 9, 50)], [at(0, 10), at(0, 10, 45)]])
    expect(r.overflow).toEqual([])
    const later = plan(input([task('a', 90, cfg)], { now: now + MIN, busy, previous: r.placements, working: { id: 'a', left: 89 } }))
    expect(later.placements.map(span)).toEqual([[now + MIN, at(0, 9, 50)], [at(0, 10), at(0, 10, 45)]])
  })

  it('what a session placed at now leaves joins the piece of its task kept ahead that it runs on from', () => {
    // As the next minute's plan would make it: one session of 50, not 40 and then 10.
    const cfg = { minChunkMin: 25, maxChunkMin: 60 }
    const now = at(0, 11, 6) + 33_000
    const busy = [{ start: at(0, 11, 30), end: at(0, 14, 5) }]
    const previous = [{ taskId: 'b', start: at(0, 14, 5), end: at(0, 14, 45), late: false }]
    const r = plan(input([task('b', 75, cfg)], { now, busy, previous, working: { id: 'b', left: 72.5 } }))
    expect(r.placements.map(span)).toEqual([[now, at(0, 11, 30)], [at(0, 14, 5), at(0, 14, 55)]])
    const later = plan(input([task('b', 75, cfg)], { now: now + MIN, busy, previous: r.placements, working: { id: 'b', left: 71.5 } }))
    expect(later.placements.map(span)).toEqual([[now + MIN, at(0, 11, 30)], [at(0, 14, 5), at(0, 14, 55)]])
  })

  it('a remainder long enough to be a piece is placed whole beside pieces kept ahead, and holds still', () => {
    // Capped at what the need had left, it was 20 at sessions of 25 or more, and the next minute's
    // plan shrank the piece ahead to make up for it.
    const cfg = { minChunkMin: 25, maxChunkMin: 60 }
    const now = at(0, 11, 29) + 19_000
    const busy = [{ start: at(0, 11, 50), end: at(0, 11, 55) }, { start: at(0, 12, 30), end: at(0, 13) }]
    const previous = [{ taskId: 'c', start: at(0, 11, 55), end: at(0, 12, 30), late: false }]
    const want = (from: number) => [[from, at(0, 11, 50)], [at(0, 11, 55), at(0, 12, 30)], [at(0, 13), at(0, 13, 25)]]
    const r = plan(input([task('c', 80, cfg)], { now, busy, previous, working: { id: 'c', left: 79 } }))
    expect(r.placements.map(span)).toEqual(want(now))
    const later = plan(input([task('c', 80, cfg)], { now: now + MIN, busy, previous: r.placements, working: { id: 'c', left: 78 } }))
    expect(later.placements.map(span)).toEqual(want(now + MIN))
  })

  it('a gap shorter than the shortest session still shows the desk from now to the next piece kept', () => {
    // Was: with 22 minutes before the next block, a 45-minute task stayed where it was planned.
    const now = at(0, 9, 3)
    const previous = [
      { taskId: 'other', start: at(0, 9, 25), end: at(0, 10, 25), late: false },
      { taskId: 'tailor', start: at(0, 10, 25), end: at(0, 11, 10), late: false },
    ]
    const tasks = [task('other', 60, s), task('tailor', 45, { ...s, order: 1 })]
    const r = plan(input(tasks, { minChunkMin: 30, now, previous, working: { id: 'tailor', left: 45 } }))
    expect(r.placements.map((p) => [p.taskId, p.start, p.end, !!p.pulled])).toEqual([
      ['tailor', now, at(0, 9, 25), true],
      ['other', at(0, 9, 25), at(0, 10, 25), false],
      ['tailor', at(0, 10, 25), at(0, 10, 50), false],
    ])
    // A minute on, nothing moves.
    const later = at(0, 9, 4)
    const again = plan(input(tasks, { minChunkMin: 30, now: later, previous: r.placements, working: { id: 'tailor', left: 44 } }))
    expect(again.placements.map((p) => [p.taskId, p.start, p.end])).toEqual([
      ['tailor', later, at(0, 9, 25)],
      ['other', at(0, 9, 25), at(0, 10, 25)],
      ['tailor', at(0, 10, 25), at(0, 10, 50)],
    ])
  })

  it('outside the hours the desk shows at now, up to the first busy time, and holds still', () => {
    // Was: started at 7:49, before the hours, nothing at now and the task at 9:00.
    const now = at(0, 7, 49)
    const tasks = [task('other', 60, s), task('tailor', 45, { ...s, order: 1 })]
    const r = plan(input(tasks, { minChunkMin: 30, now, working: { id: 'tailor', left: 45 } }))
    expect(r.placements[0]).toEqual({ taskId: 'tailor', start: now, end: at(0, 8, 35), late: false, pulled: true })
    expect(r.placements.filter((p) => p.taskId === 'tailor')).toHaveLength(1)
    expect(r.placements[1]).toMatchObject({ taskId: 'other', start: at(0, 9) })
    const later = at(0, 7, 50)
    const again = plan(input(tasks, { minChunkMin: 30, now: later, previous: r.placements, working: { id: 'tailor', left: 44 } }))
    expect(again.placements[0]).toEqual({ taskId: 'tailor', start: later, end: at(0, 8, 35), late: false, pulled: true })
    // Busy time ahead ends it; busy time at now keeps now for itself.
    const meeting = plan(input(tasks, { minChunkMin: 30, now, busy: [{ start: at(0, 8), end: at(0, 8, 30) }], working: { id: 'tailor', left: 45 } }))
    expect(meeting.placements[0]).toEqual({ taskId: 'tailor', start: now, end: at(0, 8), late: false, pulled: true })
    const inMeeting = plan(input(tasks, { minChunkMin: 30, now, busy: [{ start: at(0, 7, 30), end: at(0, 8, 30) }], working: { id: 'tailor', left: 45 } }))
    expect(inMeeting.placements.some((p) => p.pulled)).toBe(false)
  })

  it("in a superset, the session at now of a slot the sitting has worked gives way to the desk's", () => {
    // Was: after the rest the desk was on tailor, and footwork's session held now.
    const now = at(0, 9, 30)
    const previous = [
      { taskId: 'footwork', start: at(0, 9), end: at(0, 10), late: false },
      { taskId: 'tailor', start: at(0, 10), end: at(0, 10, 45), late: false },
    ]
    const tasks = [task('footwork', 30, s), task('tailor', 45, { ...s, order: 1 })]
    const r = plan(input(tasks, { minChunkMin: 30, now, previous, working: { id: 'tailor', left: 45 }, sitting: ['footwork', 'tailor'] }))
    expect(r.placements.map((p) => [p.taskId, p.start, p.end, !!p.pulled])).toEqual([
      ['tailor', now, at(0, 10, 15), true],
      ['footwork', at(0, 10, 15), at(0, 10, 45), false],
    ])
    // Without the sitting, the session at now is the plan's, and a pick off it moves nothing.
    const off = plan(input(tasks, { minChunkMin: 30, now, previous, working: { id: 'tailor', left: 45 } }))
    expect(off.placements[0]).toMatchObject({ taskId: 'footwork', start: now })
    expect(off.placements.some((p) => p.pulled)).toBe(false)
  })

  it('without the pull the plan is the one the desk would not have changed', () => {
    const now = at(0, 9, 15) + 14 * SEC
    const tasks = [task('emails', 20, { ...s, due: at(0, 9), minChunkMin: 15 }), task('footwork', 25, { ...s, order: 1, minChunkMin: 15 })]
    const r = plan(input(tasks, { minChunkMin: 15, now, working: { id: 'footwork', left: 25 }, pull: false }))
    expect(r.placements[0]).toMatchObject({ taskId: 'emails', start: at(0, 9, 20) })
  })
})
