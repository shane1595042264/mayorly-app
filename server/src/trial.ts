import type { Premium } from '../../src/shared/premium'
import { pool } from './db.js'
import type { Purse } from './house.js'

// Mayorly's own AI, tried for some days with no card (docs/premium.md, Trying it). Whoever runs the server says how many
// accounts may (TRIAL_ACCOUNTS; nobody, where it is not set). The table itself has a hundred seats and lets none of them cost
// more than LIMIT, so that what all trials together can ever cost is known whatever the code here does.

const DAYS = 14
/** 25 cents, in millionths of a dollar. */
const LIMIT = 250_000
const running = `began > now() - interval '${DAYS} days'`

export function seats(): number {
  const n = process.env.TRIAL_ACCOUNTS?.trim() ?? ''
  return /^\d+$/.test(n) ? Math.min(100, Number(n)) : 0
}

/** For an admin. A seat stays taken when its account is gone, and so does what it cost. */
export async function trialCosts() {
  const { rows: [r] } = await pool.query<{ began: number; micro: string }>('SELECT count(*)::integer AS began, coalesce(sum(micro), 0) AS micro FROM ai_trials')
  return { seats: seats(), began: r.began, micro: Number(r.micro), mostMicro: r.began * LIMIT }
}

/** How Premium stands for an account that neither pays for it nor was given it. `had`: it paid once. */
export async function trialFor(userId: string, p: Premium, had: boolean): Promise<Premium> {
  const n = seats()
  if (!n) return p
  const { rows: [r] } = await pool.query<{ until: Date; micro: string; active: boolean }>(
    `SELECT began + interval '${DAYS} days' AS until, micro, seat <= $2 AND micro < ${LIMIT} AND ${running} AS active FROM ai_trials WHERE user_id = $1`, [userId, n],
  )
  // One that is over is said as such, so that the apps can say what became of it.
  if (r) return { ...p, on: r.active, via: 'trial', until: r.until.toISOString(), ai: { ready: p.ai.ready, used: Number(r.micro), limit: LIMIT } }
  if (had || !p.sells || !p.ai.ready) return p
  const left = await pool.query('SELECT 1 FROM ai_trials WHERE seat <= $1 HAVING count(*) < $1', [n])
  return left.rows.length ? { ...p, trial: { days: DAYS } } : p
}

/** Takes the next free seat, or says why not. Another account may take that one in the same moment: then the one after it. */
export async function beginTrial(userId: string): Promise<string | null> {
  const n = seats()
  for (let left = n; left > 0; left--) {
    const { rows: [r] } = await pool.query<{ tried: boolean; had: boolean; seat: number | null; taken: boolean }>(
      `WITH next AS (
         SELECT min(i) AS seat FROM generate_series(1, $2::integer) i
         WHERE NOT EXISTS (SELECT 1 FROM ai_trials WHERE seat = i)
       ), account AS (
         SELECT EXISTS (SELECT 1 FROM ai_trials WHERE user_id = $1) AS tried,
                EXISTS (SELECT 1 FROM premium WHERE user_id = $1) AS had
         FROM users WHERE id = $1
       ), took AS (
         INSERT INTO ai_trials (seat, user_id)
         SELECT seat, $1 FROM next, account WHERE seat IS NOT NULL AND NOT tried AND NOT had
         ON CONFLICT DO NOTHING RETURNING seat
       )
       SELECT tried, had, seat, EXISTS (SELECT 1 FROM took) AS taken FROM next, account`, [userId, n],
    )
    if (r?.taken) return null
    if (r?.tried) return 'This account has tried Premium already.'
    if (r?.had) return HAD_PREMIUM
    if (!r?.seat) break
  }
  return NO_TRIAL
}

export const HAD_PREMIUM = 'This account has or had Premium.'
export const NO_TRIAL = 'Nobody can begin a trial just now.'

export function trialPurse(userId: string): Purse {
  let seat: number
  return {
    trial: true,
    async hold(most) {
      const { rows: [r] } = await pool.query<{ seat: number }>(
        `UPDATE ai_trials SET micro = micro + $2
         WHERE user_id = $1 AND ${running} AND micro + $2 <= ${LIMIT} AND seat <= $3 RETURNING seat`, [userId, most, seats()],
      )
      if (!r) return false
      seat = r.seat
      return true
    },
    async settle(held, cost) {
      // By its seat: the account may be gone by now.
      await pool.query(`UPDATE ai_trials SET micro = least(${LIMIT}, micro - $2), uses = uses + $3 WHERE seat = $1`, [seat, held - cost, Number(cost > 0)])
    },
  }
}
