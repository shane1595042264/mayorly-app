import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ALL_FREE, PREMIUM, lockedWords, premiumWords, samplePremium } from './premium'

// What Mayorly costs is said in many places, and for two days in December 2026 half of them still said that nothing was sold
// while it was. So they are read here, every one, and held to one price and one rule: all of it is free with an AI of one's
// own, and Premium is Mayorly's own AI for whoever has none. The price is the one the server sells at (PREMIUM_CENTS, 500).

const PRICE = '$5 a month'
const ROOT = join(__dirname, '..', '..')
const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')
const all = (dir: string, ends: RegExp): string[] => readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((f) => ends.test(f)).map((f) => `${dir}/${f.replace(/\\/g, '/')}`)

/** What is said now. The older sections of NOTES.md tell what was so when they were written, and stay. */
const NOW: Record<string, string> = Object.fromEntries([
  'README.md', 'src/site/index.html', 'src/shared/words.ts', 'src/phone/helphere.ts', 'src/shared/premium.ts', 'server/src/site.ts',
  ...all('docs', /\.md$/).filter((f) => !/decisions|promises|research/.test(f)), ...all('server/site', /\.(md|html)$/),
].map((f) => [f, read(f)]))
NOW['NOTES.md, its newest sections'] = read('NOTES.md').split(/^## /m).slice(1, 6).join('\n')

describe('what Mayorly says that it costs', () => {
  it('is one price everywhere', () => {
    for (const [file, text] of Object.entries(NOW)) {
      for (const [said] of text.matchAll(/\$\d+(?:\.\d+)? a month/g)) expect(said, file).toBe(PRICE)
      expect(text, file).not.toMatch(/\b(five|six|ten) dollars a month\b/i)
    }
  })

  it('is not yesterday\'s: it is on sale, nothing is free on Mayorly\'s own key, and nothing else is sold', () => {
    for (const [file, text] of Object.entries(NOW)) {
      expect(text, file).not.toMatch(/not (?:yet )?(?:sold|on sale) yet|nothing is sold|everybody has (?:it|all of it|everything)|until (?:then|it is) (?:they are|it is|everybody)|one day it will/i)
      expect(text, file).not.toMatch(/first ten lines|ten free|free (?:AI )?filings/i)
      // The one place a lifetime may be named is where it says that there is none.
      for (const [line] of text.matchAll(/^.*\blifetime\b.*$/gim)) expect(line, file).toMatch(/\bno price for a lifetime\b/i)
    }
  })

  it('names the free way wherever it names the price to somebody', () => {
    const about = (file: string) => NOW[file].replace(/<[^>]+>/g, '').split('\n').filter((l) => l.includes(PRICE)).join('\n')
    for (const file of ['README.md', 'src/site/index.html', 'docs/premium.md', 'NOTES.md, its newest sections']) expect(about(file), file).toMatch(/free/i)
    expect(ALL_FREE).toMatch(/for free/)
    for (const p of PREMIUM) expect(lockedWords(p)).toMatch(/for free, or Premium/)
    expect(premiumWords(samplePremium('off', 0), true).title).toBe(`Premium, ${PRICE}`)
  })
})
