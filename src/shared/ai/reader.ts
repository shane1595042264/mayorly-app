import { promptFor, stepsOf, systemFor, type Room, type Step } from '../meaning'
import type { AiProvider } from './detect'
import { ProviderError, generate, type GenerateResult } from './providers'

/** Something said is understood within this, or let go: an act seconds late comes as a surprise. */
export const UNDERSTAND_MS = 5_000
/** Longer than most answers take: another key is asked as well. */
export const UNDERSTAND_HEDGE_MS = 1_500

export interface Reading { steps: Step[]; model: string; ms: number }

/** One of the keys that may be asked; the caller keeps whatever else it wants with it. */
export interface ReadingKey { provider: AiProvider; key: string }

export interface ReadOptions<K> {
  /** What to ask this key's provider with; null when none of its models is left. Asked anew after one was refused. */
  model: (k: K) => string | null
  /** How long a key has to itself before the next is asked too; 0 asks all at once. */
  hedgeMs?: number
  withinMs?: number
  /** An answer came, readable or not, and is paid for. */
  paid?: (k: K, model: string, r: GenerateResult) => void
  /** This key's answer could be read, after `ms`. */
  read?: (k: K, ms: number) => void
  /** This key failed; `last`: nobody else is left to ask, or being waited for. True: ask it again at once, with another of its models. */
  failed?: (k: K, model: string, err: unknown, last: boolean) => boolean
}

/** The model is none this key may use, or none that takes such a question: another of the key's models may. A key that is refused, or has nothing left to pay with, may answer 400 too. */
export const notThatModel = (err: unknown): boolean => err instanceof ProviderError && (err.kind === 'model' || (err.kind === 'other' && err.status === 400))

/**
 * What something said means for the timer (meaning.ts), by whichever key answers first with something that can be read:
 * the first alone, the next when that one is slow or fails. Null when nobody did in time.
 */
export function readRoom<K extends ReadingKey>(room: Room, keys: readonly K[], o: ReadOptions<K>): Promise<Reading | null> {
  // Sent once: a second try of the provider's own would go out long after this was let go.
  const input = { system: systemFor(room), prompt: promptFor(room), maxTokens: 60, once: true }
  const started = Date.now()
  const left = [...keys]
  const hedge = o.hedgeMs ?? UNDERSTAND_HEDGE_MS
  return new Promise((resolve) => {
    let [waiting, over] = [0, false]
    const timers: ReturnType<typeof setTimeout>[] = []
    const give = (answer: Reading | null) => {
      if (over) return
      over = true
      for (const t of timers) clearTimeout(t)
      resolve(answer)
    }
    const ask = async () => {
      if (over) return
      let [k, model]: [K | undefined, string | null] = [undefined, null]
      while (!model && (k = left.shift())) model = o.model(k)
      if (!k || !model) return
      waiting++
      const at = Date.now()
      if (hedge) timers.push(setTimeout(() => void ask(), hedge))
      try {
        const r = await generate(k.provider, k.key, model, input)
        o.paid?.(k, model, r)
        const steps = stepsOf(r.text, room)
        if (!steps) throw new ProviderError('other', 200, `${model} answered something that is none of the steps`)
        o.read?.(k, Date.now() - at)
        give({ steps, model, ms: Date.now() - started })
      } catch (err) {
        if (o.failed?.(k, model, err, !left.length && waiting === 1)) left.unshift(k)
      }
      waiting--
      if (left.length) void ask()
      if (!waiting) give(null)
    }
    timers.push(setTimeout(() => give(null), o.withinMs ?? UNDERSTAND_MS))
    for (let n = hedge ? 1 : left.length; n; n--) void ask()
    if (!waiting) give(null)
  })
}
