// Which copy of the Mayorly extension speaks to this computer. The Chrome Web Store's is installed
// with one click and Chrome keeps it up to date; one loaded by hand from a folder stays as it is until
// somebody presses its reload button. Chrome puts an extension's id on every post it makes (the
// Origin), and only the store's copy carries the store's id. Pure.

/** The extension's id in the Chrome Web Store: 32 letters, the store's for good. */
export const STORE_ID = 'odkeagbbdjbjjceonjkpdgnhefopilkb'
/** Its page there, where Add to Chrome installs it. */
export const STORE_URL = `https://chromewebstore.google.com/detail/mayorly/${STORE_ID}`

/** The id of the extension a post came from, read off its Origin; null for anything else. */
export function extensionIdOf(origin: unknown): string | null {
  const m = typeof origin === 'string' ? /^chrome-extension:\/\/([a-p]{32})\/?$/.exec(origin) : null
  return m ? m[1] : null
}

/** One copy heard from on this computer. */
export interface ChromeCopy {
  /** null: heard by a Mayorly older than 0.1.182, which did not keep it. */
  id: string | null
  /** From its hello or a post; '' for one that names none (older than 1.10.0, or its hello was missed). */
  version: string
  /** First and last heard from. */
  since: number
  at: number
}

/** Copies kept, newest first. A copy loaded again from another folder is another id. */
const KEEP = 6

/** A copy spoke: the list with it first. `said` is the version it named, null when it named none. */
export function heardFrom(copies: ChromeCopy[], id: string | null, said: string | null, now: number): ChromeCopy[] {
  const mine = copies.find((c) => c.id === id)
  // The first word that names its copy takes the place of what was heard before copies were told apart.
  const before = mine ?? (id !== null ? copies.find((c) => c.id === null) : undefined)
  const rest = copies.filter((c) => c !== mine && (id === null || c.id !== null))
  return [{ id, version: said ?? before?.version ?? '', since: before?.since ?? now, at: now }, ...rest].slice(0, KEEP)
}

/** The list as extension.json keeps it, checked. Up to 0.1.181 the file was one `{version, at}`. */
export function copiesOf(saved: unknown): ChromeCopy[] {
  const one = (x: unknown): ChromeCopy[] => {
    const j = (x && typeof x === 'object' ? x : {}) as Record<string, unknown>
    if (typeof j.version !== 'string' || typeof j.at !== 'number') return []
    const id = typeof j.id === 'string' && /^[a-p]{32}$/.test(j.id) ? j.id : null
    return [{ id, version: j.version.slice(0, 20), since: typeof j.since === 'number' ? j.since : j.at, at: j.at }]
  }
  const list = (saved as { copies?: unknown } | null)?.copies
  return (Array.isArray(list) ? list.flatMap(one) : one(saved)).sort((a, b) => b.at - a.at).slice(0, KEEP)
}

/** What Settings says of the extension on this computer. */
export interface ChromeStatus {
  version: string
  /** When it was last heard from. */
  at: number
  /** The Chrome Web Store's copy, one loaded by hand from a folder, or null when that is not known. */
  from: 'store' | 'folder' | null
  /** A copy loaded by hand still speaks beside the store's: that one can go. */
  both: boolean
}

/** A copy that spoke this lately still runs: Chrome starts each one with itself, and it speaks at every prompt. */
const LATELY_MS = 24 * 3_600_000
/** The copy loaded by hand is taken off about when the store's arrives; its last words then say nothing. */
const SWAP_MS = 15 * 60_000

/** null when no copy was ever heard from here. */
export function chromeStatus(copies: ChromeCopy[], now: number): ChromeStatus | null {
  const newest = copies[0]
  if (!newest) return null
  const from = (c: ChromeCopy) => (c.id === STORE_ID ? 'store' : c.id === null ? null : 'folder')
  const store = copies.find((c) => c.id === STORE_ID)
  const byHand = copies.find((c) => from(c) === 'folder')
  const lately = (c: ChromeCopy) => now - c.at < LATELY_MS
  const both = !!store && !!byHand && lately(store) && lately(byHand) && byHand.at > store.since + SWAP_MS
  // With both running, the store's is the one to keep, so it is the one shown.
  const shown = both && store ? store : newest
  return { version: shown.version, at: shown.at, from: from(shown), both }
}

/** For the log: which copy this is, in words. */
export const copyName = (id: string | null): string => (id === STORE_ID ? 'from the Chrome Web Store' : id === null ? 'from a source it does not name' : `loaded by hand (${id.slice(0, 8)})`)
