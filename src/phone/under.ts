import { searchAll, type Found } from '@core/search'
import type { Id, MayorlyState } from '@core/index'

// The picker looks by title first, since what it finds starts. What has the words only under its title, in the notes, the
// checklist, a tag, comes below that with those words shown; and so does what no pick can start, an event or a thing
// thrown away, which a tap opens where it is.

/** So many of them; more would bury what one came for. */
const MOST = 8

/** What the search finds beyond the rows that show already (`but`). */
export function foundUnder(s: MayorlyState, words: string, now: number, but: ReadonlySet<Id>): Found[] {
  return searchAll(s, words, { now, limit: 80, but }).found
    // One found by its title that shows no row is counted under the rows, or on the history's.
    .filter((f) => (f.kind === 'entry' || f.kind === 'cleared' || f.kind === 'couch' ? f.hit !== null || !!f.off : f.kind === 'event' || f.kind === 'trash'))
    .slice(0, MOST)
}

const PART = { notes: 'Notes', checklist: 'Checklist', switch: 'Switch rule', about: '' }
/** The words in front of what was found: which part it is in, where that is not plain from the thing itself. */
export const partOf = (f: Found): string => (f.hit && PART[f.hit.in] ? `${PART[f.hit.in]}: ` : '')
