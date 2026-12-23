import { quickModel } from '../../src/shared/ai/catalog'
import { ProviderError, listModels } from '../../src/shared/ai/providers'
import { notThatModel, readRoom } from '../../src/shared/ai/reader'
import type { Room, Step } from '../../src/shared/meaning'
import { openKeys } from './connector/keys.js'

// What was said to Siri behind a locked screen, in words no command has, is read by an AI of the person's own, as it is
// with Mayorly open (src/shared/ai/reader.ts). No page runs there, so the server asks: it opens the account's key vault
// for this one call, sends the words, the open tasks' titles and the desk to that provider, and keeps nothing of it. A
// key is in memory for as long as the call lasts, and no log line has more of one than its provider.

/** Siri waits five seconds, twice; her answer still has to be made and come back. All of it: a list of models too. */
const WITHIN_MS = 3_500
/** A key has this long to itself before the next is asked as well: most answers take less. */
const HEDGE_MS = 1_200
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

/** One key's reading. `alone`: there is no other to go on to. */
async function ask(k: Key, room: Room, until: number, alone: boolean): Promise<Step[] | null> {
  await list(k)
  const its = of(k)
  const tried = new Set<string>()
  const left = () => its.models.filter((m) => !tried.has(m))
  // When all of them have refused before, it may have been the question.
  const quick = () => quickModel(k.provider, left().filter((m) => !its.refused.has(m))) ?? quickModel(k.provider, left())
  let again = false
  const read = await readRoom(room, [k], {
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
  if (read) its.rests = 0
  return read?.steps ?? null
}

/** The first answer of those asked one after another: the next goes when the one before came to nothing, or takes longer than `HEDGE_MS`. */
function oneByOne(asks: (() => Promise<Step[] | null>)[], until: number): Promise<Step[] | null> {
  return new Promise((resolve) => {
    let [next, open] = [0, 0]
    const timers = [setTimeout(() => done(null), until - Date.now())]
    const done = (steps: Step[] | null) => {
      next = asks.length
      for (const t of timers) clearTimeout(t)
      resolve(steps)
    }
    const go = () => {
      if (next >= asks.length) return
      const mine = ++next
      open++
      timers.push(setTimeout(() => void (next === mine && go()), HEDGE_MS))
      void asks[mine - 1]().catch(() => null).then((steps) => {
        open--
        if (steps) return done(steps)
        if (next === mine) go()
        if (!open) done(null)
      })
    }
    if (asks.length) go()
    else done(null)
  })
}

/** The steps, or null: no key of the person's own that works, or no answer in time. `prefer`: the provider they put first on their phone. */
export async function understand(userId: string, room: Room, prefer?: unknown): Promise<Step[] | null> {
  const until = Date.now() + WITHIN_MS
  const keys = (await openKeys(userId)).sort((a, b) => Number(rests(a)) - Number(rests(b)) || Number(b.provider === prefer) - Number(a.provider === prefer))
  return oneByOne(keys.map((k) => () => ask(k, room, until, keys.length === 1)), until)
}
