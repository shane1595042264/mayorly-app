/**
 * Names by how they sound (MAYOR-82). A recognizer writes a name it never met as words it knows,
 * "boulders gate three" for Baldur's Gate 3, "strain wash" for Stream watch. Its vowels are anybody's
 * guess, but the consonants come through nearly all, in order, so those are what is compared: a letter
 * taken for its neighbour (b for p, m for n) costs little, one dropped that is often not heard (r, l, a
 * t at an end) a little more, any other a whole one. Pure, English spelling only.
 */

/** Spelled one way, said another: the longest first. */
const SPELLED: [RegExp, string][] = [
  [/tch|ch|sh|ti(?=on)|ci(?=a)|dg/g, 'C'], [/th/g, 'T'], [/ph/g, 'f'], [/ck|qu?|cc/g, 'k'],
  [/gh(?=t|$|\W)/g, ''], [/kn/g, 'n'], [/wr/g, 'r'], [/x/g, 'ks'], [/c(?=[eiy])/g, 's'], [/c/g, 'k'], [/z/g, 's'], [/j/g, 'C'],
]

/** The consonants of what is said, in order, as single letters: C is ch, sh and j, T is th. A first vowel stays, as "a". */
export function soundOf(words: string): string {
  return words.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z ]/g, '').split(' ').map((word) => {
    let w = word
    for (const [from, to] of SPELLED) w = w.replace(from, to)
    const first = /^[aeiou]/.test(w) ? 'a' : ''
    return first + w.replace(/[aeiouyh]/g, '')
  }).join('').replace(/(.)\1+/g, '$1')
}

const PAIRS = new Map(Object.entries({ bp: 0.25, dt: 0.25, gk: 0.25, fv: 0.25, Tf: 0.3, Tt: 0.4, Td: 0.4, Ts: 0.4, mn: 0.35, lr: 0.5, Cs: 0.4, Ct: 0.5, Cd: 0.6, bv: 0.4, lw: 0.4, rw: 0.4 }).flatMap(([k, v]) => [[k, v], [k[1] + k[0], v]] as [string, number][]))
/** What leaving one out costs. */
const DROPPED: Record<string, number> = { r: 0.35, l: 0.5, w: 0.5, t: 0.6, d: 0.6, a: 0.4, s: 0.7 }
const drop = (c: string) => DROPPED[c] ?? 1

/** How far apart two strings of sounds are, by what it costs to swap one for another or to leave one out. */
function apart(x: string, y: string, swapped: (a: string, b: string) => number, left: (c: string) => number): number {
  if (!x || !y) return 1
  let row = [0]
  for (const c of y) row.push(row.at(-1)! + left(c))
  for (const c of x) {
    const next = [row[0] + left(c)]
    for (let j = 1; j <= y.length; j++) next.push(Math.min(row[j - 1] + (c === y[j - 1] ? 0 : swapped(c, y[j - 1])), row[j] + left(c), next[j - 1] + left(y[j - 1])))
    row = next
  }
  return Math.min(1, row[y.length] / Math.max(x.length, y.length))
}
const pair = (a: string, b: string) => PAIRS.get(a + b) ?? 1

/** How differently two names sound: 0 the same, 1 nothing alike. */
export const soundsApart = (a: string, b: string): number => apart(soundOf(a), soundOf(b), pair, drop)

/** How far apart two names of that many sounds may be and still be one: the fewer there are, the closer. */
const near = (sounds: number) => (sounds < 3 ? 0 : sounds < 5 ? 0.15 : 0.28)

/** The words of a line that are one of these words, or sound like one, two or three of them together too: "lead code" for LeetCode. */
export function soundingLike(line: string, names: Iterable<string>): Set<string> {
  const all = new Set(names)
  const words = line.split(' ').filter(Boolean)
  const out = new Set(words.filter((w) => all.has(w)))
  // A name of two sounds is like a word in every other sentence.
  const sounds = [...new Set([...all].map(soundOf))].filter((x) => x.length > 2)
  for (let size = 1; size <= 3; size++) {
    for (let i = 0; i + size <= words.length; i++) {
      const x = soundOf(words.slice(i, i + size).join(' '))
      if (x.length > 2 && sounds.some((y) => y[0] === x[0] && Math.abs(y.length - x.length) < 3 && apart(x, y, pair, drop) <= near(x.length))) for (const w of words.slice(i, i + size)) out.add(w)
    }
  }
  return out
}

/** How much of a title is what people call it by: one as long as a paragraph has a word like any other in it. */
const CALLED_BY = 8
const JOINS = /^(?:(?:the|my|a|an|and|or|of|for|to|in|on|at|with|by|from)(?: |$))+$/

/** A small word before a name, which says nothing of it. */
const SMALL = /^(?:(?:the|my|a|an) )+(?=\S)/

/**
 * Whether what was said is a name, by its sound: how far apart they are, or null when they are too far. The first sound
 * is hardly ever lost, so it has to be there; and the fewer sounds there are, the closer they have to be, since a name
 * of two or three is like a word in every other title ("Zoom" is not the resume). Of a title only some words may have
 * been said, "the strain" for Stream watch, a little dearer than the whole, and only from how it begins. `whole`: only
 * all of it will do.
 */
export function soundsLike(said: string, title: string, whole = false): number | null {
  const [q, t] = [said, title].map((x) => x.trim().toLowerCase().replace(SMALL, ''))
  const sound = soundOf(q)
  const most = near(sound.length)
  const [words, n] = [t.split(/\s+/).filter(Boolean), q.split(/\s+/).filter(Boolean).length]
  let best: number | null = null
  const compare = (name: string, dearer: number) => {
    const its = soundOf(name)
    if (!sound || !its || (its[0] !== sound[0] && pair(its[0], sound[0]) > 0.5)) return
    const d = soundsApart(q, name) + dearer
    if (d <= most && (best === null || d < best)) best = d
  }
  compare(t, 0)
  for (let size = Math.max(1, n - 1); !whole && size <= n + 1 && size < words.length; size++) {
    for (let i = 0; i + size <= Math.min(words.length, CALLED_BY); i++) {
      const part = words.slice(i, i + size).join(' ')
      // Two sounds or fewer are in every other word.
      if (soundOf(part).length > 2 && !JOINS.test(part)) compare(part, 0.06)
    }
  }
  return best
}

// ---- a wake phrase ----

/** What recognizers write for the app's own name. */
export const HEARD_AS = /\b(?:merely|mayor ?lee|mayor ?ly|marley)\b/g

/** Its vowels too, as a, e, i, o or u, since "time to" and "hey tomato" have the same consonants. */
function fullSound(words: string): string {
  return words.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/[^a-z ]/g, '').replace(HEARD_AS, 'mayorly').replace(/([aeiou])y(?=[aeiou])/g, '$1 ').split(' ').map((word) => {
    let w = word.replace(/([aeiouy].*[^aeiouy])e$/, '$1')
    for (const [from, to] of SPELLED) w = w.replace(from, to)
    return w.replace(/[aeiouy]+/g, (v) => (/^y|^ie|^ee|^ea/.test(v) ? 'i' : v[0])).replace(/h/g, '')
  }).join('').replace(/(.)\1+/g, '$1')
}
const vowel = (c: string) => 'aeiou'.includes(c)
const beats = (sound: string) => [...sound].filter(vowel).length

/** Whether these words are a wake phrase, however they were written: "hey to mato", but not "time to" or "hey mate". */
export function samePhrase(said: string, phrase: string): boolean {
  const [x, y] = [fullSound(said), fullSound(phrase)]
  if (!x || !y || x[0] !== y[0] || beats(x) < beats(y)) return false
  return apart(x, y, (a, b) => (vowel(a) && vowel(b) ? 0.6 : vowel(a) || vowel(b) ? 1 : pair(a, b)), (c) => (vowel(c) ? 0.3 : drop(c))) < 0.12
}
