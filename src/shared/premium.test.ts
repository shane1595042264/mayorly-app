import { describe, expect, it } from 'vitest'
import { KNOBS } from './commands'
import { asOf, FREE_WITH_AI, hasHouse, PREMIUM, PREMIUM_KEEPS_MS, locked, lockedWords, partOf, premiumOf, premiumWords, samplePremium, spent, trialWords, whatAway, type Premium } from './premium'

const NOT: Premium = { sells: true, on: false, via: null, until: null, ends: false, late: false, price: '$5 a month', ai: { ready: true, used: 0, limit: 2_000_000 }, trial: null }
const HAS: Premium = { ...NOT, on: true, via: 'paid', until: '2027-01-28T12:00:00.000Z' }

describe('what an AI does, and Premium with it', () => {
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

  it('says of each part the two ways to have it, the free one first, and what there is without', () => {
    for (const p of PREMIUM) {
      expect(p.without).toMatch(/^[A-Z].*\.$/)
      expect(lockedWords(p)).toMatch(/: needs an AI\. Your own Claude or ChatGPT does it for free, or Premium\. Without it, [a-z]/)
      expect(lockedWords(p, true)).toMatch(/: needs an AI\. Your own Claude or ChatGPT does it for free on a computer, or Premium does it here\. Without it, [a-z]/)
      // A phone and a browser have no Do anything, no shortcuts of one's own and no window for a question.
      expect(lockedWords(p, true)).not.toMatch(/Do anything|shortcut if/)
      expect(whatAway(p)).toMatch(/^[A-Z].*\.$/)
    }
    expect(whatAway(PREMIUM.find((p) => p.id === 'ask')!)).toMatch(/^On a computer: a question /)
  })

  it('has nothing in it that runs on somebody\'s own plans: one AI leading the others is free', () => {
    expect(PREMIUM.flatMap((p) => p.knobs).filter((k) => k.startsWith('team.'))).toEqual([])
    expect(Object.keys(KNOBS).filter((k) => k.startsWith('team.') && !(k in FREE_WITH_AI))).toEqual([])
  })
})

describe('how it stands', () => {
  const now = Date.parse('2026-12-28T12:00:00Z')
  it('waits only where nobody of theirs could do it and Premium would', () => {
    expect(locked(null, 0, now, false)).toBe(false)
    expect(locked({ ...NOT, sells: false }, now, now, false)).toBe(false)
    expect(locked(NOT, now, now, false)).toBe(true)
    expect(locked(HAS, now, now, false)).toBe(false)
    expect(locked(HAS, now - PREMIUM_KEEPS_MS - 1, now, false)).toBe(true)
    // With an AI of their own nothing waits, whatever they pay here.
    for (const p of [NOT, HAS, null, { ...NOT, sells: false }]) expect(locked(p, now, now, true)).toBe(false)
  })

  it('has Mayorly\'s own AI answer for an account with Premium and something left of its share, and for no other', () => {
    expect(hasHouse(null, now, now)).toBe(false)
    expect(hasHouse(NOT, now, now)).toBe(false)
    expect(hasHouse({ ...NOT, sells: false }, now, now)).toBe(false)
    expect(hasHouse(HAS, now, now)).toBe(true)
    expect(hasHouse({ ...HAS, ai: { ...HAS.ai, ready: false } }, now, now)).toBe(false)
    expect(hasHouse({ ...HAS, ai: { ready: true, used: 2_000_000, limit: 2_000_000 } }, now, now)).toBe(false)
    // A trial is over at its last moment, whether or not the server could be asked again.
    const trial: Premium = { ...HAS, via: 'trial', until: new Date(now + 60_000).toISOString(), ai: { ready: true, used: 0, limit: 250_000 } }
    expect([hasHouse(trial, now, now), hasHouse(trial, now, now + 60_000)]).toEqual([true, false])
  })

  it('takes a trial that is over for none at all, by its days or by its share, and a month whose share is used up for Premium still', () => {
    const trial: Premium = { ...HAS, via: 'trial', until: new Date(now + 60_000).toISOString(), ai: { ready: true, used: 10, limit: 250_000 } }
    const gone = { ready: true, used: 250_000, limit: 250_000 }
    expect([asOf(trial, now).on, asOf(trial, now + 60_000).on, asOf({ ...trial, ai: gone }, now).on]).toEqual([true, false, false])
    expect([locked(trial, now, now, false), locked(trial, now, now + 60_000, false), locked({ ...trial, ai: gone }, now, now, false)]).toEqual([false, true, true])
    const paid: Premium = { ...HAS, ai: gone }
    expect([asOf(paid, now), locked(paid, now, now, false)]).toEqual([paid, false])
  })

  it('reads the server\'s word and nothing else', () => {
    expect(premiumOf(JSON.parse(JSON.stringify(HAS)))).toEqual(HAS)
    for (const x of [null, 'no', {}, { error: 'Not found' }, { sells: 'yes' }]) expect(premiumOf(x)).toBeNull()
    expect(premiumOf({ sells: true, on: 'yes', until: 'soon', price: 5 })).toEqual({ ...NOT, ai: { ready: false, used: 0, limit: 0 } })
    // A server from before there was a trial says nothing of one, and nonsense offers none.
    for (const trial of [undefined, null, {}, { days: 'many' }, { days: 0 }]) expect(premiumOf({ ...NOT, trial })?.trial).toBeNull()
    expect(premiumOf({ ...NOT, trial: { days: 14 } })?.trial).toEqual({ days: 14 })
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
    const trial: Premium = { ...HAS, via: 'trial', until: '2027-01-16T12:00:00.000Z', ai: { ready: true, used: 62_500, limit: 250_000 } }
    expect(words(trial)).toEqual(['You are trying Premium', 'buy'])
    expect(premiumWords(trial, true).sub).toMatch(/until .*16.*25% so far\. It ends by itself and costs nothing\. After it, \$5 a month\.$/)
    const over = { ...trial, on: false }
    expect(words(over)).toEqual(['Your trial is over', 'buy'])
    expect(premiumWords(over, true).sub).toBe('Its days are up, and it cost nothing. An AI of your own does the same, for free. Premium is $5 a month.')
    expect(premiumWords({ ...over, ai: { ready: true, used: 250_000, limit: 250_000 } }, true).sub).toMatch(/^All of its share of Mayorly's own AI is used up, and it cost nothing\./)
    // Nobody is sent to buy what is not on sale.
    for (const p of [trial, over]) expect(premiumWords({ ...p, sells: false }, true)).toMatchObject({ act: null, sub: expect.not.stringContaining('$') })
    // Given to somebody, it has no share to use up.
    expect(premiumWords({ ...HAS, via: 'given', until: null, ai: { ready: true, used: 5, limit: 0 } }, true).sub).toBe('Given to this account.')
  })

  it('names no price in a phone\'s app, where it cannot be bought', () => {
    for (const how of ['trial', 'over', 'on', 'ends', 'late', 'given']) {
      const w = premiumWords(samplePremium(how, now), true, false)
      expect(`${w.title} ${w.sub}`, how).not.toMatch(/\$|a month\b/)
      expect(w.sub, how).toMatch(/^[A-Z].*\.$/)
    }
  })

  it('offers a trial only to whom the server does, and never beside one that is on', () => {
    expect(trialWords(null, true)).toBeNull()
    expect(trialWords(NOT, true)).toBeNull()
    expect(trialWords({ ...NOT, trial: { days: 14 } }, true)).toEqual({ button: 'Try it free for 14 days', sub: 'No card, and it ends by itself.' })
    expect(trialWords({ ...NOT, trial: { days: 14 } }, false)).toBeNull()
    expect(trialWords({ ...HAS, trial: { days: 14 } }, true)).toBeNull()
    for (const how of ['off', 'try', 'trial', 'over', 'on', 'ends', 'late', 'given']) expect(premiumOf(samplePremium(how, now)), how).toEqual(samplePremium(how, now))
  })
})
