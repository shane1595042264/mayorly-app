import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MANIFEST } from '../main/extension'

// The Chrome Web Store rejected the listing on 2026-12-18 for keyword spam (Yellow Argon): its
// description named six stream sites in brackets. The store's spam FAQ: at most five supported sites
// or brands in a description, and any one keyword fewer than five times, the product's own name
// included. docs/chrome-web-store/listing.md holds the texts pasted into the dashboard.
// Read with \n line ends whatever the checkout made them: Git on Windows writes \r\n, and CI's
// Windows runner failed on 0.1.160 for it.
const read = (url: URL) => readFileSync(url, 'utf8').replace(/\r\n/g, '\n')
const listing = read(new URL('../../docs/chrome-web-store/listing.md', import.meta.url))

const block = (title: string): string => {
  const m = listing.match(new RegExp(`### ${title}\\n+\`\`\`text\\n([\\s\\S]*?)\\n\`\`\``))
  if (!m) throw new Error(`listing.md has no text block under ### ${title}`)
  return m[1]
}

const BRANDS = ['ChatGPT', 'Claude', 'Gemini', 'League of Legends', 'GTA', 'Twitch', 'YouTube', 'Kick', 'Bilibili', 'Huya', 'Douyu']
const STREAM_SITES = ['Twitch', 'YouTube', 'Kick', 'Bilibili', 'Huya', 'Douyu']
const count = (text: string, word: string) => (text.match(new RegExp(`\\b${word}\\b`, 'gi')) ?? []).length

// Words a keyword count leaves out: they say nothing about the extension.
const PLAIN = new Set(
  ('a an the and or of to in on at for it its is are be can you your this that which while with from as by only if so when ' +
    'what where then them they their there one two no not never also each about into up out over under any all than but ' +
    'was were has have do does').split(' '),
)
// One keyword in its regular forms: switch, switches and switched; site and sites; watch and watching;
// run and running; reply and replies; pause and paused; response and responses.
// Twice, so that a plural of an -ing word (settings) meets its singular.
const ENDINGS = ['ing', 'ed', 'es', 's']
const stem = (w: string) => {
  let bare = w.replace(/'s$/, '')
  for (let pass = 0; pass < 2; pass++) {
    if (/ss$/.test(bare)) break
    const end = ENDINGS.find((e) => bare.endsWith(e) && bare.length - e.length >= 2 && !(e === 'ed' && bare.endsWith('eed')))
    if (!end) break
    bare = bare.slice(0, -end.length)
    // runn and stopp lose a letter; fall, miss, buzz and stuff keep theirs, and add stays add
    if ((end === 'ing' || end === 'ed') && bare.length >= 4 && /([^aeiouyflsz])\1$/.test(bare)) bare = bare.slice(0, -1)
  }
  // The second pass takes the s of paus(ed), so pause and response lose theirs too; reply meets repli(es)
  return bare.replace(/e$/, '').replace(/([^s])s$/, '$1').replace(/y$/, 'i')
}
const keywords = (text: string) => {
  const counts = new Map<string, number>()
  for (const w of text.toLowerCase().match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? []) {
    if (PLAIN.has(w)) continue
    counts.set(stem(w), (counts.get(stem(w)) ?? 0) + 1)
  }
  return counts
}

describe('the Chrome Web Store listing', () => {
  const description = block('Description')

  it('names five sites or brands at most, and no stream site, in the description or the summary', () => {
    expect(BRANDS.filter((b) => count(description, b) > 0).length).toBeLessThanOrEqual(5)
    for (const site of STREAM_SITES) {
      expect(count(description, site), site).toBe(0)
      expect(count(MANIFEST.description, site), site).toBe(0)
    }
  })

  // The store shows the summary right above the description, so the two are counted as one page.
  it('says no keyword five times or more on the page, the name Mayorly in its URL included', () => {
    const page = `${MANIFEST.description}\n${description}`
    const over = [...keywords(page)].filter(([, n]) => n >= 5)
    expect(over).toEqual([])
    expect(count(page, 'mayorly')).toBeLessThan(5)
  })

  it('counts a word in all its forms', () => {
    expect(new Set(['switch', 'switches', 'switched', 'Switch'].map((w) => stem(w.toLowerCase()))).size).toBe(1)
    expect(stem('site')).toBe(stem('sites'))
    expect(stem('watching')).toBe(stem('watches'))
    expect(stem('setting')).toBe(stem('settings'))
    expect(stem('running')).toBe(stem('run'))
    expect(stem('replies')).toBe(stem('reply'))
    expect(stem('paused')).toBe(stem('pause'))
    expect(stem('responses')).toBe(stem('response'))
    expect(stem('stuffed')).toBe(stem('stuff'))
    expect(stem('added')).not.toBe(stem('ad'))
  })

  it('keeps the house rules: no em dash anywhere, and a summary the store takes', () => {
    for (const title of ['Description', 'Single purpose', ...MANIFEST.permissions, 'Host permissions', 'Test instructions']) {
      expect(block(title), title).not.toMatch(/—/)
    }
    expect(MANIFEST.description.length).toBeLessThanOrEqual(132)
  })

  it('keeps each privacy field under the dashboard limit', () => {
    for (const title of ['Single purpose', ...MANIFEST.permissions, 'Host permissions']) {
      expect(block(title).length, title).toBeLessThanOrEqual(1000)
    }
  })

  // The dashboard has a box for each permission and refuses a submission with one of them empty.
  it('gives a reason for each permission the package asks for, and for no other', () => {
    const given = [...listing.matchAll(/^### ([a-z][A-Za-z.]+)$/gm)].map((m) => m[1])
    expect(given.sort()).toEqual([...MANIFEST.permissions].sort())
  })

  // The Test instructions tab's Additional instructions box takes 500 characters, so the box links to
  // the reviewer's steps in this repository, which must exist under the path it names.
  it('fits the test instructions in their box, and links to steps that exist', () => {
    const test = block('Test instructions')
    expect(test.length).toBeLessThanOrEqual(500)
    const path = test.match(/github\.com\/shane1595042264\/mayorly-app\/blob\/main\/(\S+\.md)/)?.[1]
    expect(path).toBeDefined()
    const steps = new URL(`../../${path}`, import.meta.url)
    expect(existsSync(steps)).toBe(true)
    expect(read(steps)).not.toMatch(/—/)
  })
})
