import { describe, expect, it } from 'vitest'
import { betterModel, costMicroUsd, guessedPrice, pricedModels, priceOf, quickModel, rankModels } from './catalog'

describe('the model that reads a room for voice', () => {
  const claude = ['claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-sonnet-5', 'claude-haiku-5-5', 'claude-haiku-4-5-20251001', 'claude-3-5-haiku-20241022']

  it('is the newest of the small ones, whatever the order they come in', () => {
    expect(quickModel('anthropic', claude)).toBe('claude-haiku-5-5')
    expect(quickModel('anthropic', [...claude].reverse())).toBe('claude-haiku-5-5')
    // A key whose list is from before the newest came out.
    expect(quickModel('anthropic', claude.filter((m) => m !== 'claude-haiku-5-5'))).toBe('claude-haiku-4-5-20251001')
    expect(quickModel('openai', ['gpt-5.4', 'gpt-5.4-mini', 'gpt-5.4-nano', 'gpt-5-nano', 'gpt-4.1-nano', 'gpt-4o-mini'])).toBe('gpt-5.4-nano')
    expect(quickModel('xai', ['grok-4', 'grok-4-1-fast-reasoning', 'grok-4-1-fast-non-reasoning', 'grok-3-mini'])).toBe('grok-4-1-fast-non-reasoning')
  })

  it('is never the dearest of a key that lists GPT-6 alone', () => {
    expect(quickModel('openai', ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.1-terra', 'gpt-6-luna'])).toBe('gpt-6-luna')
    expect(quickModel('openai', ['gpt-6.3-astra', 'gpt-6.2-sol'])).toBe('gpt-6.2-sol')
    expect(rankModels('openai', ['gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6-luna'])).toEqual(['gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.3-astra'])
  })

  it("is one of Gemini's lite ones, not a newer one that thinks, and one still on trial only when there is no other", () => {
    expect(quickModel('gemini', ['gemini-3.8-flash', 'gemini-3.5-flash-lite', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-lite', 'gemini-4-flash-lite-preview', 'gemini-flash-lite-latest'])).toBe('gemini-3.5-flash-lite')
    expect(quickModel('gemini', ['gemini-3.1-pro-preview', 'gemini-3.1-flash-lite-preview'])).toBe('gemini-3.1-flash-lite-preview')
  })

  it('is the cheapest where none is small, and none where there is none', () => {
    expect(quickModel('anthropic', ['claude-opus-5-6', 'claude-sonnet-5-6'])).toBe('claude-sonnet-5-6')
    expect(quickModel('gemini', ['gemini-3.8-flash', 'gemini-3.1-pro'])).toBe('gemini-3.8-flash')
    expect(quickModel('anthropic', [])).toBeNull()
  })
})

describe('what a model costs', () => {
  it('goes by the model and not by one whose name it begins with', () => {
    expect(priceOf('openai', 'gpt-5')).toMatchObject({ input: 1.25, known: true })
    expect(priceOf('openai', 'gpt-5.4-nano')).toMatchObject({ input: 0.05, known: false })
    expect(priceOf('openai', 'gpt-5-nano-2025-08-07')).toMatchObject({ input: 0.05, known: true })
    // A "pro" costs many times what its name begins with, and is never one that is asked by itself.
    expect(priceOf('openai', 'gpt-5-pro-2025-10-06')).toMatchObject({ input: 15, output: 120, known: true })
    expect(priceOf('openai', 'gpt-6.2-sol-pro')).toMatchObject({ input: 20, known: false })
    expect(betterModel('openai', ['gpt-5-pro', 'gpt-5', 'gpt-4.1', 'o3-pro'])).toBe('gpt-5')
    expect(priceOf('anthropic', 'claude-opus-5-6')).toMatchObject({ input: 4, output: 20 })
    expect(priceOf('anthropic', 'claude-opus-5')).toMatchObject({ input: 5, output: 25 })
  })

  it("goes by Google's list for what Mayorly's own key asks, and by today's prices for one it has not heard of", () => {
    expect(priceOf('gemini', 'gemini-3.5-flash-lite')).toEqual({ input: 0.3, output: 2.5, known: true })
    expect(priceOf('gemini', 'gemini-4-hydrogen')).toEqual({ input: 1.5, output: 7.5, known: true })
    expect(priceOf('gemini', 'gemini-5-flash-lite')).toEqual({ input: 0.3, output: 2.5, known: false })
    expect(rankModels('gemini', ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'])).toEqual(['gemini-2.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'])
  })

  it('is known of whatever is asked by itself, as long as it is known of any', () => {
    // A key's list on 31 December 2026: Google's price list says nothing of the first.
    const today = ['gemini-4-argon', 'gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'gemini-helium', 'gemini-3.8-flash', 'gemini-3.5-flash-lite']
    expect(betterModel('gemini', today)).toBe('gemini-4-hydrogen')
    expect(betterModel('gemini', [...today].reverse())).toBe('gemini-4-hydrogen')
    expect(pricedModels('gemini', today)).toEqual(today.slice(1))
    expect(betterModel('gemini', ['gemini-4-argon', 'gemini-3.5-flash-lite'])).toBe('gemini-4-argon')
    expect(pricedModels('gemini', ['gemini-4-argon'])).toEqual(['gemini-4-argon'])
    expect([guessedPrice('gemini-4-argon'), guessedPrice('gemini-4-hydrogen'), guessedPrice('claude-haiku-5-5')]).toEqual([true, false, false])
  })

  it('is about a fiftieth of a cent for a reading with the small one', () => {
    expect(costMicroUsd('anthropic', 'claude-haiku-5-5', 1_900, 8)).toBeLessThan(210)
    expect(rankModels('anthropic', ['claude-sonnet-5', 'claude-haiku-5-5'])[0]).toBe('claude-haiku-5-5')
  })
})
