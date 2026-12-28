import { useMemo, useRef, useState } from 'react'
import { choreToday, partsOf, stillThere, type LinePart, type MayorlyState } from '@core/index'
import { draftOf, keepDraft } from './useDraft'

// What a line was read as, while it is typed: a chip for each (PartChips.tsx), here for both Capture boxes. A chip's x, or
// Backspace right after a word was read, says that the word is meant as it is written: "the friday report" is no day. That
// holds as long as the word stands in the line, and is kept with it as a draft is.

const tidy = (x: string) => x.replace(/\s+/g, ' ')
const same = (a: LinePart, b: LinePart) => a.label === b.label && a.words.join('\n') === b.words.join('\n')
/** Written to be read, and never by the way: whoever takes back a letter of one means the letter. */
const MEANT = /^[~#]|:$/

/**
 * The reading the last letter brought, when its words end where the cursor is: what Backspace then takes back is that, not
 * the letter. `was` and `now` are the readings before and after, `before` the line up to the cursor.
 */
export function justRead(was: LinePart[], now: LinePart[], before: string): LinePart | null {
  const line = tidy(before).toLowerCase()
  return now.find((p) => !was.some((x) => same(x, p)) && p.words.length > 0 && p.words.every((w) => !MEANT.test(w)) && line.endsWith(tidy(p.words.at(-1)!).toLowerCase())) ?? null
}

/** Words kept as written, a group for each chip that was taken off: what of them still stands in the line. */
export const stillKept = (text: string, kept: string[][]): string[][] => kept.filter((g) => g.every((w) => stillThere(text, w)))

export interface LineRead {
  parts: LinePart[]
  /** Taken off: the words of each, as written. */
  kept: string[][]
  /** The same as a line is captured with. */
  asIs: string[]
  /** The line changed, with the cursor there. */
  changed(text: string, caret: number): void
  /** That chip's words are meant as they are written. */
  off(p: LinePart): void
  /** And after all they are not. */
  on(words: string[]): void
  /** The line was used. */
  clear(): void
  /** Backspace, where it takes back a reading and not a letter. */
  key(e: { key: string; currentTarget: { selectionStart: number | null; selectionEnd: number | null }; metaKey: boolean; altKey: boolean; ctrlKey: boolean; preventDefault(): void }): boolean
}

/** `draft`: the box's own draft, beside which this is kept. `reads`: false while the line is an order or a list. */
export function useLineRead(s: MayorlyState, text: string, draft: string, reads = true): LineRead {
  const at = `${draft}-as-is`
  const [kept, set] = useState<string[][]>(() => stillKept(text, draftOf<string[][]>(at) ?? []))
  const fresh = useRef<{ part: LinePart; text: string; caret: number } | null>(null)
  const read = (line: string, groups: string[][]) => {
    const now = Date.now()
    return line.trim() ? partsOf(line, s.ledgers, now, s.settings.calendar.tz, s.settings.reminders.morningMin, groups.flat(), choreToday(s, now)) : []
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(() => (reads ? read(text, kept) : []), [reads, text, kept, s.ledgers, s.settings])
  const keep = (groups: string[][]) => {
    keepDraft(at, groups.length ? groups : null)
    set(groups)
  }
  const off = (p: LinePart) => {
    fresh.current = null
    keep([...kept, p.words])
  }
  return {
    parts,
    kept,
    asIs: kept.flat(),
    changed(next, caret) {
      const groups = stillKept(next, kept)
      if (groups.length !== kept.length) keep(groups)
      // Only what is typed, a letter at a time: something pasted, or a letter taken away, is not a word just finished.
      const part = next.length === text.length + 1 ? justRead(parts, read(next, groups), next.slice(0, caret)) : null
      fresh.current = part && { part, text: next, caret }
    },
    off,
    on: (words) => keep(kept.filter((g) => g !== words)),
    clear: () => {
      fresh.current = null
      keep([])
    },
    key(e) {
      const { selectionStart: from, selectionEnd: to } = e.currentTarget
      if (e.key !== 'Backspace' || e.metaKey || e.altKey || e.ctrlKey || from !== to || !reads) return false
      const now = fresh.current
      const part = now && now.text === text && now.caret === from ? now.part : from === 0 ? parts.at(-1) : null
      if (!part) return false
      e.preventDefault()
      off(part)
      return true
    },
  }
}
