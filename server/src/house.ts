import type { HouseKind, KeyIs } from '../../src/shared/admin'
import { answerTokens, ask, SEARCHES, type AnswerBit, type Answered, type Asking, type SeenUsage } from '../../src/shared/ai/answer'
import { betterModel, costMicroUsd, guessedPrice, pricedModels, quickModel } from '../../src/shared/ai/catalog'
import { detectProvider, PROVIDER_LABEL, type AiProvider } from '../../src/shared/ai/detect'
import { generate, generateTokens, type GenerateInput, listModels, ProviderError, type GenerateResult } from '../../src/shared/ai/providers'
import { recordHouseCost, SEARCH_COST } from './costs.js'

// Mayorly's own AI: one key of whoever runs the server, HOUSE_AI_KEY, of any of the four providers, told by its shape
// (GEMINI_API_KEY, its name from before, still counts). It answers only for accounts that have Premium, out of a purse
// (premium.ts, trial.ts): the most a call can cost is set aside before it goes out. Which model: the newest small one the key may use, looked up once a day, so
// that one a provider retires is no longer asked; HOUSE_AI_MODEL and HOUSE_AI_ANSWERS name one instead.
//
// A key that is there says nothing of whether its maker lets it in, and the first to find out would be somebody who pays.
// So the server has it say one word as it starts and once a day, for less than a thousandth of a cent, and an admin reads
// what came of it beside what the key costs.

const DAY_MS = 24 * 3_600_000
const TIMEOUT_MS = 25_000
const AGAIN_MS = 10 * 60_000
/** Nobody waits longer than this for the look an admin asks for. */
const WAIT_MS = 4_000
let known: { at: number; key: string; models: string[] } = { at: 0, key: '', models: [] }

interface Taken { is: KeyIs; said: string | null }
let taken: Taken = { is: 'asking', said: null }
let at = 0
let looks: Promise<void> | null = null
/** Models that are on the key's list and are refused all the same: one that is retired, or closed to a new key. */
const gone = new Set<string>()

const key = () => process.env.HOUSE_AI_KEY || process.env.GEMINI_API_KEY || ''
export const houseKey = (): Taken => (key() ? taken : { is: 'off', said: null })
/** There to be asked, as far as anybody knows. One at its limit may answer again in a moment: Google says the same of a limit of the minute as of an account with nothing left. */
export const houseReady = () => !!key() && taken.is !== 'refused'
export const houseProvider = (): AiProvider | null => (key() ? detectProvider(key()).provider : null)

async function listed(provider: AiProvider): Promise<string[]> {
  if (known.key === key() && Date.now() - known.at < DAY_MS) return known.models
  try {
    known = { at: Date.now(), key: key(), models: await listModels(provider, key(), true) }
  } catch (err) {
    // Yesterday's list is good for today as well.
    if (known.key !== key() || !known.models.length) throw err
  }
  return known.models
}

async function chosen(how: 'quick' | 'better'): Promise<{ provider: AiProvider; model: string }> {
  const { provider } = detectProvider(key())
  if (!provider) throw new ProviderError('auth', 0, 'It has the shape of no provider that is known here.')
  const named = how === 'quick' ? process.env.HOUSE_AI_MODEL : process.env.HOUSE_AI_ANSWERS
  if (named && !gone.has(named)) return { provider, model: named }
  // One whose price nobody knows would put down a cost that nobody can go by. A trial may ask no other.
  const all = pricedModels(provider, (await listed(provider)).filter((m) => !gone.has(m)))
  const model = (how === 'better' ? betterModel(provider, all) : null) ?? quickModel(provider, all)
  if (!model) throw new ProviderError('model', 0, 'It may use no model that is known here.')
  return { provider, model }
}

/** Asked by the model for it, and by the next one where its maker does not give that one any more. */
async function withModel<T extends object>(how: 'quick' | 'better', run: (provider: AiProvider, model: string) => Promise<T>): Promise<T & { provider: AiProvider; model: string }> {
  for (let left = 2; ; left--) {
    const { provider, model } = await chosen(how)
    try {
      return { ...(await run(provider, model)), provider, model }
    } catch (err) {
      if (!(err instanceof ProviderError) || err.kind !== 'model' || !left) throw err
      gone.add(model)
      console.log(`[house] ${model} is not given any more, so the next one is asked: ${plain(err.message)}`)
    }
  }
}

/** What an account may still spend here, in millionths of a dollar. Many calls at once each take their own part of it first, so none gets past the limit. */
export interface Purse {
  trial?: boolean
  /** Sets so much aside, or says that there is not so much left. */
  hold(micro: number): Promise<boolean>
  /** What it did cost, out of what was set aside for it. */
  settle(held: number, cost: number): Promise<void>
}

/** There is not enough left for this one. Nobody was asked. */
export class ShareUsed extends Error {}

/** The most one call can cost, before it is made: a token is a byte at the least, and a little goes round the words. */
function most(provider: AiProvider, model: string, q: GenerateInput | Asking): number {
  const bytes = (s: string) => Buffer.byteLength(s)
  const base = 300 + bytes(q.system)
  if ('prompt' in q) return costMicroUsd(provider, model, base + bytes(q.prompt), generateTokens(provider, model, q))
  // A large picture is counted in pieces, by OpenAI in dear ones.
  const picture = q.picture ? (provider === 'openai' ? 50_000 : 20_000) : 0
  // A search is an estimate: Google looks up as often as it likes, and all others charge for the pages as well. No trial has any.
  const pages = q.web && provider !== 'gemini' ? 60_000 : 0
  const input = base + bytes(q.question) + picture + pages + q.before.reduce((n, b) => n + 30 + bytes(b.question) + bytes(b.answer), 0)
  return costMicroUsd(provider, model, input, answerTokens(provider, model)) + (q.web ? SEARCHES * SEARCH_COST : 0)
}

/** The hold belongs to this attempt, even if the caller stops waiting. Only a refusal before generation costs nothing. */
async function attempt<T extends GenerateResult | Answered>(
  purse: Purse | null, provider: AiProvider, model: string, kind: Exclude<HouseKind, 'before'>,
  q: GenerateInput | Asking, run: (seen: (u: SeenUsage) => void) => Promise<T>,
): Promise<T> {
  if (purse?.trial && guessedPrice(model)) throw new ProviderError('other', 0, `the price of ${model} is only guessed at, and a trial has to keep to its share`)
  const held = most(provider, model, q)
  if (purse && !await purse.hold(held)) throw new ShareUsed()
  let usage: SeenUsage | undefined
  let cost = held
  try {
    const r = await run((u) => { usage = u })
    usage = { inputTokens: r.inputTokens, outputTokens: r.outputTokens, searches: 'searches' in r ? r.searches : 0 }
    return r
  } catch (err) {
    if (!usage && err instanceof ProviderError && err.status >= 400 && err.status < 500) cost = 0
    throw err
  } finally {
    if (usage) {
      const { inputTokens, outputTokens, searches } = usage
      const so = costMicroUsd(provider, model, inputTokens, outputTokens) + searches * SEARCH_COST
      cost = inputTokens || outputTokens ? so : Math.max(held, so)
      if (cost > held && !searches) console.error(`[house] one call to ${model} cost ${cost} where ${held} at the most was expected, in millionths of a dollar`)
      await recordHouseCost({ provider, model, kind, ...usage })
    }
    // The answer is there, and what was set aside for it stays so.
    await purse?.settle(held, cost).catch((err: unknown) => console.error('[ai] a share could not be put right:', err instanceof Error ? err.message : err))
  }
}

async function reads(input: GenerateInput, kind: Exclude<HouseKind, 'before'>, purse: Purse | null): Promise<GenerateResult & { provider: AiProvider; model: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const asked = withModel('quick', (provider, model) =>
    attempt(purse, provider, model, kind, input, () => generate(provider, key(), model, { ...input, once: true })))
  try {
    return await Promise.race([
      asked,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('too slow')), TIMEOUT_MS) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

/** One prompt of the clerk's or of voice's, or Siri's behind a locked screen. */
export const houseReads = (input: GenerateInput, kind: 'lines' | 'siri', purse: Purse) => tried(reads(input, kind, purse))

/** A question of somebody's own, told as it is written. */
export function houseAnswers(q: Asking, how: 'quick' | 'better', tell: (b: AnswerBit | { kind: 'by'; model: string }) => void, signal: AbortSignal, purse: Purse) {
  const input = { ...q, once: true, web: !purse.trial && q.web }
  return tried(withModel(how, (provider, model) =>
    attempt(purse, provider, model, 'questions', input, async (seen) => {
      tell({ kind: 'by', model })
      let began = false
      try {
        return await ask(provider, key(), model, input, (bit) => { began = true; tell(bit) }, signal, seen)
      } catch (err) {
        // An error told after the first words is no outright refusal, even if it carries a 4xx.
        if (began && err instanceof ProviderError) throw new Error(err.message)
        throw err
      }
    })))
}

/** Without the key itself, of which some makers put a part into what they say. */
export const plain = (s: string) => s.replace(/\b(sk|xai|AIza|AQ)[-_.\w*]{6,}/g, 'the key').slice(0, 200)

const WORDS: Record<KeyIs, string> = {
  off: 'there is no key', asking: 'not known yet whether the key answers', in: 'the key answers', refused: 'the key is refused', spent: 'the key is at a limit, or has nothing left to pay with',
}
function now(next: Taken, more = '') {
  if (next.is !== taken.is) console.log(`[house] ${houseProvider() ? `${PROVIDER_LABEL[houseProvider()!]}: ` : ''}${WORDS[next.is]}${more}${next.said ? ` (${next.said})` : ''}`)
  taken = next
}

/** What came of somebody's own question. An answer says that the key is let in; where it is refused, the look below decides. */
async function tried<T>(asked: Promise<T>): Promise<T> {
  try {
    const r = await asked
    now({ is: 'in', said: null })
    return r
  } catch (err) {
    if (err instanceof ProviderError && ['auth', 'quota'].includes(err.kind) && Date.now() - at > 20_000) void look()
    throw err
  }
}

/** Has the key say one word. One look at a time. */
export function look(): Promise<void> {
  if (!key()) return Promise.resolve()
  at = Date.now()
  return (looks ??= (async () => {
    try {
      const { model } = await reads({ system: 'You answer with the word ok and nothing else.', prompt: 'ok?', maxTokens: 20 }, 'check', null)
      const better = (await chosen('better')).model
      const guessed = [...new Set([model, better])].filter(guessedPrice)
      now({ is: 'in', said: null }, `, lines go to ${model} and questions to ${better}${guessed.length ? `; the price of ${guessed.join(' and ')} is only guessed at` : ''}`)
    } catch (err) {
      const no = err instanceof ProviderError ? err.kind : null
      if (no === 'auth' || no === 'model') now({ is: 'refused', said: plain((err as Error).message) })
      else if (no === 'quota') now({ is: 'spent', said: plain((err as Error).message) })
      // Busy, or not to be reached: what was known stays.
      else console.error('[house] could not look whether the key answers:', err instanceof Error ? plain(err.message) : err)
    }
  })().finally(() => { looks = null }))
}

/** An admin looks at it: what was refused may be mended by now. */
export async function lookAgain(): Promise<void> {
  if (!key() || taken.is === 'in' || Date.now() - at <= 20_000) return
  await Promise.race([look(), new Promise<void>((done) => { setTimeout(done, WAIT_MS).unref() })])
}

export function startHouse() {
  void look()
  setInterval(() => { if (Date.now() - at >= (taken.is === 'in' ? DAY_MS : AGAIN_MS)) void look() }, AGAIN_MS).unref()
}
