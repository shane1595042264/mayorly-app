import type { Entry, Ledger } from '@core/index'

// Lines that start with the same word were usually filed the same way: "report 11/17", "IEM 12/7".
// A bare name or acronym tells a model nothing, so the clerk is shown where the person's earlier
// lines with that first word went, most recent first. Pure: entries and ledgers in, lines out.

const PER_WORD = 3

/** The first word of a line, lowercased, when it is a word worth matching on (two letters or more). */
export function leadWord(text: string): string | null {
  const w = text.trim().split(/\s+/)[0]?.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '') ?? ''
  return w.length >= 2 && /\p{L}/u.test(w) ? w : null
}

/** Up to three earlier filings per first word among `lines`, as lines for the prompt. */
export function precedents(lines: string[], entries: readonly Entry[], ledgers: readonly Ledger[]): string[] {
  const words = new Set(lines.map(leadWord).filter((w): w is string => w !== null))
  if (words.size === 0) return []
  const code = new Map(ledgers.map((l) => [l.id, l.code]))
  const out: string[] = []
  for (const w of words) {
    const seen = entries
      .filter((e) => e.ledgerId !== null && code.has(e.ledgerId) && leadWord(e.title) === w)
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, PER_WORD)
    for (const e of seen) out.push(`"${e.title}" is in ${code.get(e.ledgerId!)}`)
  }
  return out
}
