import type { HouseKind, KeyIs } from '../../src/shared/admin'
import { ask, type AnswerBit, type Answered, type Asking, type SeenUsage } from '../../src/shared/ai/answer'
import { betterModel, guessedPrice, pricedModels, quickModel } from '../../src/shared/ai/catalog'
import { detectProvider, PROVIDER_LABEL, type AiProvider } from '../../src/shared/ai/detect'
import { generate, listModels, ProviderError, type GenerateResult } from '../../src/shared/ai/providers'
import { recordHouseCost } from './costs.js'

// Mayorly's own AI: one key of whoever runs the server, HOUSE_AI_KEY, of any of the four providers, told by its shape
// (GEMINI_API_KEY, its name from before, still counts). It answers for accounts that have Premium, and for the free uses
// there are while nothing is sold (ai.ts). Which model: the newest small one the key may use, looked up once a day, so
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
  // What each account may use and what it all costs is counted here, by the makers' prices: so one with none is not asked.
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

async function reads(input: { system: string; prompt: string; maxTokens: number }, kind: Exclude<HouseKind, 'before'>): Promise<GenerateResult & { provider: AiProvider; model: string }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  // One that comes too late for whoever asked is paid for all the same.
  const asked = withModel('quick', async (provider, model) => {
    const r = await generate(provider, key(), model, { ...input, once: true })
    await recordHouseCost({ provider, model, kind, inputTokens: r.inputTokens, outputTokens: r.outputTokens })
    return r
  })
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
export const houseReads = (input: { system: string; prompt: string; maxTokens: number }, kind: 'lines' | 'siri') => tried(reads(input, kind))

/** A question of somebody's own, told as it is written. One that breaks off has cost what it took up to there. */
export const houseAnswers = (q: Asking, how: 'quick' | 'better', tell: (b: AnswerBit | { kind: 'by'; model: string }) => void, signal: AbortSignal): Promise<Answered & { provider: AiProvider; model: string }> =>
  tried(withModel(how, async (provider, model) => {
    tell({ kind: 'by', model })
    let partial: SeenUsage = { inputTokens: 0, outputTokens: 0, searches: 0 }
    try {
      const r = await ask(provider, key(), model, q, tell, signal, (u) => { partial = u })
      await recordHouseCost({ provider, model, kind: 'questions', inputTokens: r.inputTokens, outputTokens: r.outputTokens, searches: r.searches })
      return r
    } catch (err) {
      if (partial.inputTokens || partial.outputTokens || partial.searches) {
        await recordHouseCost({ provider, model, kind: 'questions', inputTokens: partial.inputTokens, outputTokens: partial.outputTokens, searches: partial.searches })
      }
      throw err
    }
  }))

/** Without the key itself, of which some makers put a part into what they say. */
const plain = (s: string) => s.replace(/\b(sk|xai|AIza|AQ)[-_.\w*]{6,}/g, 'the key').slice(0, 200)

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
      const { model } = await reads({ system: 'You answer with the word ok and nothing else.', prompt: 'ok?', maxTokens: 20 }, 'check')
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
