import { ask, type AnswerBit, type Answered, type Asking, type SeenUsage } from '../../src/shared/ai/answer'
import { betterModel, quickModel } from '../../src/shared/ai/catalog'
import { detectProvider, type AiProvider } from '../../src/shared/ai/detect'
import { generate, listModels, type GenerateResult } from '../../src/shared/ai/providers'
import { recordHouseCost } from './costs.js'

// Mayorly's own AI: one key of whoever runs the server, HOUSE_AI_KEY, of any of the four providers, told by its shape
// (GEMINI_API_KEY, its name from before, still counts). It answers for accounts that have Premium, and for the free uses
// there are while nothing is sold (ai.ts). Which model: the newest small one the key may use, looked up once a day, so
// that one a provider retires is no longer asked; HOUSE_AI_MODEL and HOUSE_AI_ANSWERS name one instead.

const DAY_MS = 24 * 3_600_000
const TIMEOUT_MS = 25_000
let known: { at: number; key: string; models: string[] } = { at: 0, key: '', models: [] }

const key = () => process.env.HOUSE_AI_KEY || process.env.GEMINI_API_KEY || ''
export const houseReady = () => !!key()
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
  if (!provider) throw new Error('the house key is of no provider that is known')
  const named = how === 'quick' ? process.env.HOUSE_AI_MODEL : process.env.HOUSE_AI_ANSWERS
  if (named) return { provider, model: named }
  const all = await listed(provider)
  const model = (how === 'better' ? betterModel(provider, all) : null) ?? quickModel(provider, all)
  if (!model) throw new Error('the house key may use no model that is known')
  return { provider, model }
}

/** One prompt of the clerk's or of voice's, or Siri's behind a locked screen. */
export async function houseReads(input: { system: string; prompt: string; maxTokens: number }, kind: 'lines' | 'siri'): Promise<GenerateResult & { provider: AiProvider; model: string }> {
  const { provider, model } = await chosen('quick')
  let timer: ReturnType<typeof setTimeout> | undefined
  // One that comes too late for whoever asked is paid for all the same.
  const asked = generate(provider, key(), model, { ...input, once: true }).then(async (r) => {
    await recordHouseCost({ provider, model, kind, inputTokens: r.inputTokens, outputTokens: r.outputTokens })
    return r
  })
  try {
    const r = await Promise.race([
      asked,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('too slow')), TIMEOUT_MS) }),
    ])
    return { ...r, provider, model }
  } finally {
    clearTimeout(timer)
  }
}

/** A question of somebody's own, told as it is written. One that breaks off has cost what it took up to there. */
export async function houseAnswers(q: Asking, how: 'quick' | 'better', tell: (b: AnswerBit | { kind: 'by'; model: string }) => void, signal: AbortSignal): Promise<Answered & { provider: AiProvider; model: string }> {
  const { provider, model } = await chosen(how)
  tell({ kind: 'by', model })
  let partial: SeenUsage = { inputTokens: 0, outputTokens: 0, searches: 0 }
  try {
    const r = await ask(provider, key(), model, q, tell, signal, (u) => { partial = u })
    await recordHouseCost({ provider, model, kind: 'questions', inputTokens: r.inputTokens, outputTokens: r.outputTokens, searches: r.searches })
    return { ...r, provider, model }
  } catch (err) {
    if (partial.inputTokens || partial.outputTokens || partial.searches) {
      await recordHouseCost({ provider, model, kind: 'questions', inputTokens: partial.inputTokens, outputTokens: partial.outputTokens, searches: partial.searches })
    }
    throw err
  }
}
