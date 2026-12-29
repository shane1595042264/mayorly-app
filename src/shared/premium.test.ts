import { describe, expect, it } from 'vitest'
import { KNOBS } from './commands'
import { FREE_WITH_AI, PREMIUM, PREMIUM_KEEPS_MS, locked, lockedWords, partOf, premiumOf, premiumWords, spent, type Premium } from './premium'

const NOT: Premium = { sells: true, on: false, via: null, until: null, ends: false, late: false, price: '$5 a month', ai: { ready: true, used: 0, limit: 2_000_000 } }
const HAS: Premium = { ...NOT, on: true, via: 'paid', until: '2027-01-28T12:00:00.000Z' }

describe('what is part of Premium', () => {
  it('names each setting with an AI in it once, and every other one says why it is free', () => {
    const named = PREMIUM.flatMap((p) => p.knobs)
    expect(new Set(named).size).toBe(named.length)
    for (const k of [...named, ...Object.keys(FREE_WITH_AI)]) expect(KNOBS, k).toHaveProperty([k])
    expect(named.filter((k) => k in FREE_WITH_AI)).toEqual([])
    // A new setting whose words speak of an AI has to be decided: here, or free and why.
    const speaks = Object.entries(KNOBS).filter(([, k]) => /\b(ai|clerk|claude|chatgpt|gemini)\b/i.test(`${k.title} ${k.words ?? ''}`)).map(([id]) => id)
    expect(speaks.filter((k) => !named.includes(k) && !(k in FREE_WITH_AI))).toEqual([])
    expect(partOf('voice.any')?.id).toBe('voice')
    expect(partOf('eyes.on')).toBeNull()
  })

  it('says of each part what there is without it', () => {
    for (const p of PREMIUM) {
      expect(p.without).toMatch(/^[A-Z].*\.$/)
      expect(lockedWords(p)).toBe(`${p.name}: part of Premium. ${p.without}`)
    }
  })
})

describe('how it stands', () => {
  const now = Date.parse('2026-12-28T12:00:00Z')
  it('waits for nobody until it is sold, nor where nobody has said', () => {
    expect(locked(null, 0, now)).toBe(false)
    expect(locked({ ...NOT, sells: false }, now, now)).toBe(false)
    expect(locked(NOT, now, now)).toBe(true)
    expect(locked(HAS, now, now)).toBe(false)
    expect(locked(HAS, now - PREMIUM_KEEPS_MS - 1, now)).toBe(true)
  })

  it('reads the server\'s word and nothing else', () => {
    expect(premiumOf(JSON.parse(JSON.stringify(HAS)))).toEqual(HAS)
    for (const x of [null, 'no', {}, { error: 'Not found' }, { sells: 'yes' }]) expect(premiumOf(x)).toBeNull()
    expect(premiumOf({ sells: true, on: 'yes', until: 'soon', price: 5 })).toEqual({ ...NOT, ai: { ready: false, used: 0, limit: 0 } })
  })

  it('is said in a line, with the one thing to do about it', () => {
    const words = (p: Premium | null, signedIn = true) => [premiumWords(p, signedIn).title, premiumWords(p, signedIn).act]
    expect(words(null)).toEqual(['Premium', null])
    expect(words(NOT, false)).toEqual(['Premium, $5 a month', 'signIn'])
    expect(words(NOT)).toEqual(['Premium, $5 a month', 'buy'])
    expect(words(HAS)).toEqual(['Premium is on', 'manage'])
    expect(words({ ...HAS, via: 'given', until: null })).toEqual(['Premium is on', null])
    expect(premiumWords(HAS, true).sub).toMatch(/^\$5 a month, next on .*28.*\. Of this month's share of Mayorly's own AI 0% is used\.$/)
    expect(premiumWords({ ...HAS, ends: true }, true).sub).toMatch(/^It ends on .*28.* and is not paid again\./)
    expect(premiumWords({ ...HAS, late: true }, true).sub).toContain('did not go through')
    const all = { ...HAS, ai: { ready: true, used: 2_000_001, limit: 2_000_000 } }
    expect(spent(all)).toBe(true)
    expect(premiumWords(all, true).sub).toContain('used up')
    // Given to somebody, it has no share to use up.
    expect(premiumWords({ ...HAS, via: 'given', until: null, ai: { ready: true, used: 5, limit: 0 } }, true).sub).toBe('Given to this account.')
  })
})
