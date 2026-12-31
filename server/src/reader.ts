import { quickModel } from '../../src/shared/ai/catalog'
import { ProviderError, listModels } from '../../src/shared/ai/providers'
import { askAround, askOf, notThatModel, type Question } from '../../src/shared/ai/reader'
import type { Room, Step } from '../../src/shared/meaning'
import { MORE_TOKENS } from '../../src/shared/more'
import { spent } from '../../src/shared/premium'
import { costMicroUsd } from '../../src/shared/ai/catalog'
import { openKeys } from './connector/keys.js'
import { houseReads } from './house.js'
import { premiumFor, spend } from './premium.js'

// What was said to Siri behind a locked screen, in words no command has, is read by an AI of the person's own, as it is
// with Mayorly open (src/shared/ai/reader.ts). No page runs there, so the server asks: it opens the account's key vault
// for this one call, sends the words, the open tasks' titles and the desk to that provider, and keeps nothing of it. A
// key is in memory for as long as the call lasts, and no log line has more of one than its provider. A longer request
// (more.ts) is asked about once more, with what is in the account beside it.

/** Siri waits five seconds, twice; her answer still has to be made and come back. All of it: a list of models too. */
const WITHIN_MS = 3_500
/** A key has this long to itself before the next is asked as well: most answers take less. And for a longer request, whose answer has a few lines. */
const HEDGE_MS = 1_200
const MORE_HEDGE_MS = 3_500
/** A key that was refused, is at its limit or would not list its models goes behind the others for this long. */
const REST_MS = 5 * 60_000
const DAY_MS = 24 * 3_600_000
/** A question goes to this many of one key's models at most. */
const MOST = 3

/** What is known of a key by now: its models, for a day, those of them that would not take a question, and until when it goes behind the others. */
interface Known { at: number; models: string[]; refused: Set<string>; rests: number }
/** By the key's name in the vault, which only its own account sees. */
const known = new Map<string, Known>()
const KEPT = 5_000

type Key = Awaited<ReturnType<typeof openKeys>>[number]

const of = (k: Key): Known => {
  let its = known.get(k.id)
  if (!its) {
    if (known.size >= KEPT) known.clear()
    known.set(k.id, (its = { at: 0, models: [], refused: new Set(), rests: 0 }))
  }
  return its
}
const rests = (k: Key) => of(k).rests > Date.now()
const say = (k: Key, what: string, err: unknown) => console.warn('[siri]', `${k.provider} ${what}: ${err instanceof ProviderError ? `${err.kind} ${err.status}` : 'no answer'}`)

/** Its models are listed once a day, and waited for only the first time. */
async function list(k: Key): Promise<void> {
  const its = of(k)
  if (Date.now() - its.at < DAY_MS || (rests(k) && !its.models.length)) return
  const asked = listModels(k.provider, k.key, true).then((models) => {
    its.refused.clear()
    Object.assign(its, { at: Date.now(), models })
  }, (err) => {
    say(k, 'would not list its models', err)
    its.rests = Date.now() + REST_MS
  })
  if (!its.models.length) await asked
}

/** One key's answer. `alone`: there is no other to go on to. */
async function ask<T>(k: Key, q: Question<T>, until: number, alone: boolean): Promise<T | null> {
  await list(k)
  const its = of(k)
  const tried = new Set<string>()
  const left = () => its.models.filter((m) => !tried.has(m))
  // When all of them have refused before, it may have been the question.
  const quick = () => quickModel(k.provider, left().filter((m) => !its.refused.has(m))) ?? quickModel(k.provider, left())
  let again = false
  const r = await askAround(q, [k], {
    model: quick,
    hedgeMs: 0,
    withinMs: Math.max(0, until - Date.now()),
    failed: (_, model, err) => {
      say(k, model, err)
      if (err instanceof ProviderError && ['auth', 'quota', 'rate'].includes(err.kind)) {
        its.rests = Date.now() + REST_MS
        return false
      }
      if (notThatModel(err)) {
        its.refused.add(model)
        tried.add(model)
        return tried.size < MOST && quick() !== null
      }
      // Busy, or an answer nobody can read, with no other key to wait for: once more.
      if (!alone || again) return false
      return (again = true)
    },
  })
  if (r) its.rests = 0
  return r?.answer ?? null
}

/** The first answer of those asked one after another: the next goes when the one before came to nothing, or takes longer than `hedgeMs`. */
function oneByOne<T>(asks: (() => Promise<T | null>)[], until: number, hedgeMs: number): Promise<T | null> {
  return new Promise((resolve) => {
    let [next, open] = [0, 0]
    const timers = [setTimeout(() => done(null), until - Date.now())]
    const done = (answer: T | null) => {
      next = asks.length
      for (const t of timers) clearTimeout(t)
      resolve(answer)
    }
    const go = () => {
      if (next >= asks.length) return
      const mine = ++next
      open++
      timers.push(setTimeout(() => void (next === mine && go()), hedgeMs))
      void asks[mine - 1]().catch(() => null).then((answer) => {
        open--
        if (answer) return done(answer)
        if (next === mine) go()
        if (!open) done(null)
      })
    }
    if (asks.length) go()
    else done(null)
  })
}

/** Mayorly's own AI, out of the month's share of an account with Premium. */
async function askHouse<T>(userId: string, q: Question<T>): Promise<T | null> {
  try {
    const r = await houseReads({ system: q.system, prompt: q.prompt, maxTokens: q.maxTokens }, 'siri')
    await spend(userId, costMicroUsd(r.provider, r.model, r.inputTokens, r.outputTokens))
    return q.read(r.text)
  } catch {
    console.warn('[siri] Mayorly\'s own AI: no answer')
    return null
  }
}

/** Null: nobody who may be asked (Premium, src/shared/premium.ts), no key that works, or no answer in time. `prefer`: the provider they put first on their phone. */
async function consult<T>(userId: string, q: Question<T>, prefer: unknown, withinMs: number, hedgeMs: number): Promise<T | null> {
  const until = Date.now() + withinMs
  const p = await premiumFor(userId, false)
  if (p.sells && !p.on) return null
  const keys = (await openKeys(userId)).sort((a, b) => Number(rests(a)) - Number(rests(b)) || Number(b.provider === prefer) - Number(a.provider === prefer))
  const house = p.on && p.ai.ready && !spent(p)
  const asks = keys.map((k) => () => ask(k, q, until, keys.length === 1 && !house))
  return oneByOne(house ? [...asks, () => askHouse(userId, q)] : asks, until, hedgeMs)
}

/** The steps the words come to. */
export const understand = (userId: string, room: Room, prefer?: unknown): Promise<Step[] | null> => consult(userId, askOf(room), prefer, WITHIN_MS, HEDGE_MS)

/** What a longer request comes to, as `read` makes it out. */
export const askMore = <T>(userId: string, q: { system: string; prompt: string }, read: (text: string) => T | null, prefer: unknown, withinMs: number): Promise<T | null> =>
  consult(userId, { ...q, maxTokens: MORE_TOKENS, read }, prefer, withinMs, MORE_HEDGE_MS)
