import { keepDraft } from '../renderer/src/lib/useDraft'
import { native } from './platform'

// What was typed into Capture and is not in the account yet: the line in its box, and the lines the clerk is still reading.
// iOS ends a page that is out of sight whenever it likes, and a line written down must not go with it.

const KEY = 'mayorly.typed'
/** A line half written is worth an hour, as the box itself keeps it (useDraft.ts). */
const DRAFT_MS = 60 * 60_000

/** `asIs`: the words of a line that are meant as they are written. */
export interface TypedLine { id: number; text: string; asIs?: string[] }
interface Typed { draft: string; at: number; lines: TypedLine[] }
/** ?demo and ?fresh leave nothing behind. */
const off = !native && typeof location !== 'undefined' && /[?&](demo|fresh)\b/.test(location.search)
let is: Typed = read()
let made = 0

function read(): Typed {
  try {
    const x = (off ? null : JSON.parse(localStorage.getItem(KEY) ?? 'null')) as Partial<Typed> | null
    return {
      draft: typeof x?.draft === 'string' ? x.draft : '', at: Number(x?.at) || 0,
      lines: Array.isArray(x?.lines) ? x.lines.filter((l) => typeof l?.text === 'string' && l.text.trim()) : [],
    }
  } catch {
    return { draft: '', at: 0, lines: [] }
  }
}
function write(next: Partial<Typed>) {
  is = { ...is, ...next }
  if (off) return
  try {
    if (!is.draft && !is.lines.length) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(is))
  } catch {
    // Then it is kept for as long as the page lives, as before.
  }
}

/** The line in the box, at every letter. */
export function keepTyped(draft: string): void {
  if (draft !== is.draft) write({ draft, at: Date.now() })
}

/** A line handed to the clerk: kept until what comes back is called. */
export function reading(text: string, asIs: string[] = []): () => void {
  const id = ++made
  write({ lines: [...is.lines, { id, text, ...(asIs.length ? { asIs } : {}) }] })
  return () => write({ lines: is.lines.filter((l) => l.id !== id) })
}

/** As Mayorly starts: the box has its line again, and what never came back from the clerk is handed over, once. */
export function leftOver(now = Date.now()): TypedLine[] {
  const { draft, at, lines } = is
  if (draft && now - at < DRAFT_MS) keepDraft('capture', draft, at)
  else if (draft) write({ draft: '' })
  if (lines.length) write({ lines: [] })
  return lines
}
