// What the recognizer leans toward, in the form it takes: phrases as the model's own pieces of words, "▁S w it ch",
// with a slash between them (MAYOR-82). Pure: the list of pieces is handed in.

/** The most phrases at once: every command and the tasks most likely to be named. */
export const MOST = 240

/** So many pieces make a word that the model has to spell. */
const RARE = 3

/**
 * Makes the speller for a model's pieces (its tokens.txt: a piece and its number on each line). A phrase
 * with a word the pieces cannot spell is left out: one such word would drop the whole list. `alone`: words
 * that tell a task, each a hint by itself when it is a rare one ("Shanbay", in whatever is said around it). One the
 * model has nearly whole it hears without a hint, and as one would bend other words into it, "lead code" into
 * "League code".
 */
export function hotwords(tokens: string): (phrases: string[], alone?: string[], score?: number) => string {
  const ids = new Map<string, number>()
  for (const line of tokens.split('\n')) {
    const i = line.lastIndexOf(' ')
    if (i > 0) ids.set(line.slice(0, i), Number(line.slice(i + 1)))
  }
  // The pieces were made by joining the commonest pair first, and numbered as they were made: joining the
  // pair with the lowest number, again and again, spells a word as the model learned it.
  const word = (w: string): string[] | null => {
    let p = [...w]
    p[0] = `▁${p[0]}`
    if (!ids.has(p[0])) p = ['▁', ...w]
    for (;;) {
      let best = -1
      let low = Infinity
      for (let i = 0; i + 1 < p.length; i++) {
        const id = ids.get(p[i] + p[i + 1])
        if (id !== undefined && id < low) [best, low] = [i, id]
      }
      if (best < 0) break
      p.splice(best, 2, p[best] + p[best + 1])
    }
    return p.every((x) => ids.has(x)) ? p : null
  }
  const spelled = (phrase: string): string | null => {
    const out: string[] = []
    for (const w of phrase.split(' ')) {
      const p = word(w)
      if (!p) return null
      out.push(...p)
    }
    return out.join(' ')
  }
  return (phrases, alone = [], score) => {
    const all = new Set<string>()
    for (const raw of [...phrases, ...alone.filter((w) => (word(w)?.length ?? 0) >= RARE)]) {
      // Letters, digits and apostrophes: a slash, a colon, a hash or an at sign would be read as the list's own marks.
      const phrase = raw.normalize('NFKD').replace(/\p{M}/gu, '').replace(/[’‘]/g, "'").replace(/[^A-Za-z0-9']+/g, ' ').trim()
      if (!phrase) continue
      // As it begins a sentence, and inside one.
      for (const form of [phrase[0].toUpperCase() + phrase.slice(1), phrase[0].toLowerCase() + phrase.slice(1)]) {
        const s = spelled(form)
        if (s) all.add(s)
      }
      if (all.size >= MOST * 2) break
    }
    return [...all].map((x) => (score === undefined ? x : `${x} :${score}`)).join('/')
  }
}
