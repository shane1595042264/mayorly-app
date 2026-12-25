// What is meant, where the words are others: "font size" is near Text size, "make it stop talking" near Narration. Each
// word stands for a point (settings-words.json, made by scripts/settings-words.mjs), a few words for the middle of
// theirs, and two things that mean about the same are close together. Pure, on this device, a millisecond a search.

export interface WordTable { dim: number; words: string; scale: string; table: string }
export type Meaning = (text: string) => Float64Array | null

const bytes = (b64: string): Uint8Array => Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))

/** Words, or the longest pieces of them there are, as the table has them (WordPiece). */
export function meaningBy(t: WordTable): Meaning {
  const at = new Map(t.words.split(' ').map((w, i) => [w, i]))
  const scale = new Float32Array(bytes(t.scale).buffer)
  const table = bytes(t.table)
  const pieces = (word: string): number[] => {
    const out: number[] = []
    for (let i = 0; i < word.length;) {
      let j = word.length
      while (j > i && !at.has((i ? '##' : '') + word.slice(i, j))) j--
      if (j === i) return []
      out.push(at.get((i ? '##' : '') + word.slice(i, j))!)
      i = j
    }
    return out
  }
  return (text) => {
    const v = new Float64Array(t.dim)
    for (const w of text.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').match(/[a-z0-9]+/g) ?? []) {
      for (const p of pieces(w)) for (let i = 0; i < t.dim; i++) v[i] += (((table[(p * t.dim + i) >> 1] >> (i % 2 ? 4 : 0)) & 15) - 8) * scale[p]
    }
    const long = Math.hypot(...v)
    return long ? v.map((x) => x / long) : null
  }
}

/** Further apart than this, two things have nothing to do with each other: measured on 89 made-up searches and as many letters of nonsense. */
export const NEAR = 0.42
/** So many of one section: its seven days would hide all else. */
const OF_ONE = 2

interface Thing { label: string; section: string; extra: string; about?: string }

/** The words a thing is known by, each by itself: a whole line of them has no middle worth the name. */
const known = (h: Thing): string[] => [...new Set([
  h.label, ...(h.section ? [`${h.section} ${h.label}`] : []),
  ...h.extra.split(',').map((x) => x.trim()).filter((x) => x && !/^(?:universal|this device|sync)$/.test(x)),
  ...(h.about ?? '').split(/(?<=[.:]) /).slice(0, 2),
])]

/** Finds the nearest of these to what is typed, the nearest first. */
export function nearest<T extends Thing>(things: T[], meaning: Meaning): (query: string, most: number) => T[] {
  const all = things.map((h) => ({ h, by: known(h).map(meaning).filter((v) => v !== null) }))
  return (query, most) => {
    const v = meaning(query)
    if (!v) return []
    const of = new Map<string, number>()
    return all
      .map(({ h, by }) => ({ h, near: Math.max(-1, ...by.map((d) => d.reduce((s, x, i) => s + x * v[i], 0))) }))
      .filter((x) => x.near >= NEAR)
      .sort((a, b) => b.near - a.near)
      .filter(({ h }) => {
        const k = h.section || h.label
        of.set(k, (of.get(k) ?? 0) + 1)
        return of.get(k)! <= OF_ONE
      })
      .slice(0, most)
      .map((x) => x.h)
  }
}
