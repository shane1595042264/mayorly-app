// Words of a line that are meant as they are written: "finish the Friday report" is no day, and "Legal: pad" no ledger.
// Whoever types says so with the x of a chip or Backspace, and the line is then read as if such words were a word nobody
// knows: one letter of a script no line here is written in stands for each while the readers run, and what they give is
// put back into words. So no reader has to know of it. Pure.

/** The first of the letters: Phags-pa, letters to every pattern, with no capitals, and in nobody's to-do. */
const FIRST = 0xa840
const MOST = 12
const LONG = 200

/** What came with a line, or out of a draft, as words that can be kept. */
export const cleanAsIs = (raw: unknown): string[] =>
  Array.isArray(raw) ? [...new Set(raw.filter((x): x is string => typeof x === 'string').map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x.length > 0 && x.length <= LONG && /[\p{L}\p{N}]/u.test(x)))].slice(0, MOST) : []

const escaped = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const CJK = /[\u3040-\u30ff\u3400-\u9fff]/
const joins = (c: string) => /[\p{L}\p{N}]/u.test(c) && !CJK.test(c)
/** The words where they stand in a line by themselves: "Fri" is not in "Friday". */
const standing = (words: string) => new RegExp(`${joins(words[0]) ? '(?<![\\p{L}\\p{N}])' : ''}${words.split(' ').map(escaped).join('\\s+')}${joins(words.at(-1)!) ? '(?![\\p{L}\\p{N}])' : ''}`, 'gu')
/** Whether a line still has the words: once they are changed, what was said of them is over. */
export const stillThere = (text: string, words: string): boolean => standing(words).test(text)

export interface AsWritten { hide(text: string): string; back<T extends string | undefined>(text: T): T }
const NOTHING: AsWritten = { hide: (t) => t, back: (t) => t }
/** A line's kept words, hidden from the readers, and put back into what they make of it. */
export function asWritten(asIs: unknown): AsWritten {
  // The longest first, or "Friday" would be gone from the middle of "every Friday".
  const kept = cleanAsIs(asIs).sort((a, b) => b.length - a.length)
  if (!kept.length) return NOTHING
  const letter = (i: number) => String.fromCharCode(FIRST + i)
  return {
    hide: (text) => kept.reduce((t, words, i) => t.replace(standing(words), () => letter(i)), text),
    back: (text) => (typeof text === 'string' ? (text.replace(/[\ua840-\ua84f]/g, (c) => kept[c.charCodeAt(0) - FIRST] ?? c) as typeof text) : text),
  }
}
