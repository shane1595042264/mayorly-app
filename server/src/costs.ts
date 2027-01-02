import type { AdminCosts, HouseKind, SaleIs } from '../../src/shared/admin'
import { costMicroUsd, guessedPrice } from '../../src/shared/ai/catalog'
import type { AiProvider } from '../../src/shared/ai/detect'
import { pool } from './db.js'
import { trialCosts } from './trial.js'

// What Mayorly's own AI key costs whoever runs the server (MAYOR-200), counted as it answers and priced by the maker's
// list: no maker tells a key's bill to that key. In days, by UTC, model and what it was for, with nobody's account in it;
// what an account used of its month is in ai_months (premium.ts).

/** What a search of the web costs beside the answer, in millionths of a dollar. */
export const SEARCH_COST = 14_000
/** So many of a month are free with a key that is paid for: Google's, over all its models since Gemini 3 together (its price list, 31 December 2026). */
export const FREE_SEARCHES: Partial<Record<AiProvider, number>> = { gemini: 5_000 }

const DAY_MS = 86_400_000
export const utcDay = (at = Date.now()) => new Date(at).toISOString().slice(0, 10)

export interface HouseUse {
  provider: AiProvider
  model: string
  kind: Exclude<HouseKind, 'before'>
  inputTokens: number
  outputTokens: number
  searches?: number
  at?: number
}

/** One answer, into its day. What goes wrong here is logged and spoils no answer. */
export async function recordHouseCost(use: HouseUse): Promise<void> {
  const input = Math.max(0, Math.round(use.inputTokens))
  const output = Math.max(0, Math.round(use.outputTokens))
  const searches = Math.max(0, Math.round(use.searches ?? 0))
  try {
    const day = utcDay(use.at)
    const free = FREE_SEARCHES[use.provider] ?? 0
    const had = searches && free ? Number((await pool.query<{ n: string }>("SELECT coalesce(sum(searches), 0) AS n FROM house_days WHERE day >= date_trunc('month', $1::date) AND day < date_trunc('month', $1::date) + interval '1 month'", [day])).rows[0]?.n ?? 0) : 0
    const paid = Math.min(searches, Math.max(0, had + searches - free))
    const micro = Math.max(0, Math.round(costMicroUsd(use.provider, use.model, input, output) + paid * SEARCH_COST))
    await pool.query(
      `INSERT INTO house_days (day, model, kind, uses, input, output, searches, micro)
       VALUES ($1::date, $2, $3, 1, $4, $5, $6, $7)
       ON CONFLICT (day, model, kind) DO UPDATE SET
         uses = house_days.uses + 1,
         input = house_days.input + excluded.input,
         output = house_days.output + excluded.output,
         searches = house_days.searches + excluded.searches,
         micro = house_days.micro + excluded.micro`,
      [day, use.model, use.kind, input, output, searches, micro],
    )
  } catch (err) {
    console.error('[costs] could not write a house AI row:', err instanceof Error ? err.message : err)
  }
}

export interface PremiumStatusConfig {
  sale: SaleIs
  said: string | null
  cents: number
  goodStatuses: readonly string[]
  graceMs: number
}

/**
 * All that the admin's page shows, by UTC days. What was used before anybody counted by the day (`before`) stands on the first
 * of its month: it is in that month and in all there is, and on no day, or on that first it would be taken for today's.
 */
export async function readAdminCosts(provider: AiProvider | null, key: AdminCosts['key'], premiumCfg: PremiumStatusConfig, now = Date.now()): Promise<AdminCosts> {
  const today = utcDay(now)
  const month = today.slice(0, 7)
  const monthStart = `${month}-01`
  const from30 = utcDay(now - 29 * DAY_MS)
  const cutoff = new Date(now - premiumCfg.graceMs).toISOString()

  const [sumRes, daysRes, byRes, whoRes, premRes, trial] = await Promise.all([
    pool.query<{
      today_micro: string
      today_uses: number
      month_micro: string
      month_uses: number
      total_micro: string
      total_uses: number
      since: string | null
    }>(
      `SELECT
         coalesce(sum(micro) FILTER (WHERE day = $1::date AND kind <> 'before'), 0)::bigint AS today_micro,
         coalesce(sum(uses) FILTER (WHERE day = $1::date AND kind <> 'before'), 0)::integer AS today_uses,
         coalesce(sum(micro) FILTER (WHERE day >= $2::date AND day < ($2::date + interval '1 month')), 0)::bigint AS month_micro,
         coalesce(sum(uses) FILTER (WHERE day >= $2::date AND day < ($2::date + interval '1 month')), 0)::integer AS month_uses,
         coalesce(sum(micro), 0)::bigint AS total_micro,
         coalesce(sum(uses), 0)::integer AS total_uses,
         to_char(min(day), 'YYYY-MM-DD') AS since
       FROM house_days`,
      [today, monthStart],
    ),
    pool.query<{ day: string; micro: string; uses: number }>(
      `SELECT to_char(day, 'YYYY-MM-DD') AS day, sum(micro)::bigint AS micro, sum(uses)::integer AS uses
       FROM house_days
       WHERE day >= $1::date AND day <= $2::date AND kind <> 'before'
       GROUP BY day
       HAVING sum(uses) > 0 OR sum(micro) > 0
       ORDER BY day ASC`,
      [from30, today],
    ),
    pool.query<{ model: string; kind: HouseKind; input: string; output: string; searches: number; micro: string; uses: number }>(
      `SELECT model, kind, sum(input)::bigint AS input, sum(output)::bigint AS output, sum(searches)::integer AS searches, sum(micro)::bigint AS micro, sum(uses)::integer AS uses
       FROM house_days
       WHERE day >= $1::date AND day < ($1::date + interval '1 month')
       GROUP BY model, kind
       ORDER BY micro DESC, uses DESC, model ASC, kind ASC`,
      [monthStart],
    ),
    pool.query<{ email: string; micro: string; uses: number }>(
      `SELECT lower(u.email) AS email, a.micro::bigint AS micro, a.uses::integer AS uses
       FROM ai_months a
       JOIN users u ON u.id = a.user_id
       WHERE a.month = $1
       ORDER BY a.micro DESC, a.uses DESC, email ASC
       LIMIT 20`,
      [month],
    ),
    pool.query<{ paying: number; ending: number; late: number }>(
      `SELECT
         count(*) FILTER (WHERE status = ANY($1) AND (until IS NULL OR until > $2::timestamptz))::integer AS paying,
         count(*) FILTER (WHERE status = ANY($1) AND (until IS NULL OR until > $2::timestamptz) AND ends)::integer AS ending,
         count(*) FILTER (WHERE status = 'past_due' AND (until IS NULL OR until > $2::timestamptz))::integer AS late
       FROM premium`,
      [[...premiumCfg.goodStatuses], cutoff],
    ),
    trialCosts(),
  ])

  const sum = sumRes.rows[0]
  const prem = premRes.rows[0]
  return {
    provider,
    key,
    today: { micro: Number(sum?.today_micro ?? 0), uses: sum?.today_uses ?? 0 },
    month: { micro: Number(sum?.month_micro ?? 0), uses: sum?.month_uses ?? 0 },
    total: { micro: Number(sum?.total_micro ?? 0), uses: sum?.total_uses ?? 0 },
    since: sum?.since ?? null,
    days: daysRes.rows.map((r) => ({ day: r.day, micro: Number(r.micro), uses: r.uses })),
    by: byRes.rows.map((r) => ({
      model: r.model,
      kind: r.kind,
      input: Number(r.input),
      output: Number(r.output),
      searches: r.searches,
      micro: Number(r.micro),
      uses: r.uses,
      ...(r.model && guessedPrice(r.model) ? { guessed: true } : {}),
    })),
    who: whoRes.rows.map((r) => ({ email: r.email, micro: Number(r.micro), uses: r.uses })),
    trial,
    premium: {
      sale: premiumCfg.sale,
      said: premiumCfg.said,
      cents: premiumCfg.cents,
      paying: prem?.paying ?? 0,
      ending: prem?.ending ?? 0,
      late: prem?.late ?? 0,
    },
  }
}
