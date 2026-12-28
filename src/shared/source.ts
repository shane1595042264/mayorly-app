import { cut } from '../core/format'
import type { ImportItem } from '../core/model'
import { openable } from './links'

// Something found elsewhere becomes a task (pure): the words selected in another app (src/main/grab.ts), or a page handed
// over by the Chrome extension (src/main/extension.ts). What of it is the line, and what goes into the notes: the rest of
// the words, whose they are, and the address, so the way back is one press.

export interface Source {
  /** The words that were selected. */
  text?: string
  /** The app they were in, as a person calls it; none for a page the extension hands over. */
  app?: string
  /** The window's or the page's title. */
  title?: string
  /** The page's address. */
  url?: string
}
export interface Taken {
  line: string
  notes: string
}

/** As long as a title can be; longer is a paragraph, whose beginning is the line. */
const LINE_MOST = 200
/** What the notes hold (the reducer's own limit). The address is never what is cut. */
const NOTES_MOST = 2000
const URL_MOST = 1200

/** Nothing that turns a line round, no control but a line's end. */
const plain = (x: unknown) => (typeof x === 'string' ? x.replace(/\r\n?/g, '\n').replace(/[^\S\n]+/gu, ' ').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069\ufffc]|(?!\n)\p{Cc}/gu, '') : '')
const oneLine = (x: unknown) => plain(x).replace(/\s+/g, ' ').trim()
/** The mark in front of an item of a list is the list's. */
const bare = (line: string) => line.replace(/^(?:[-*+•◦▪‣·–—]|\d{1,3}[.)])\s+(?=\S)/u, '').replace(/^\[[ xX]?\]\s*(?=\S)/, '')
/** Ends at a word, where there is one to end at. */
function short(text: string, most: number): string {
  if (text.length <= most) return text
  const head = cut(text, most - 1)
  const at = head.lastIndexOf(' ')
  return `${(at > most / 2 ? head.slice(0, at) : head).trimEnd()}…`
}
/** "(3) Inbox": how many are unread is no part of what a page is called. */
const called = (title: unknown) => oneLine(title).replace(/^\(\d+\+?\)\s*/, '')
/** A page's address, and nothing else that an address may be. */
function page(raw: unknown): string {
  const url = typeof raw === 'string' ? openable(raw.trim()) : null
  if (!url || !/^https?:/.test(url)) return ''
  if (url.length <= URL_MOST) return url
  // Longer than anybody reads: without what stands behind the question mark it mostly finds the page still.
  const u = new URL(url)
  return u.origin.length + u.pathname.length <= URL_MOST ? u.origin + u.pathname : u.origin
}

/** The rest of the words, "From Mail: Re: the fern", and the address, each on lines of their own. */
function notesOf(words: string, from: string, url: string): string {
  const foot = [from ? `From ${from}` : '', url].filter(Boolean).join('\n')
  const room = NOTES_MOST - foot.length - 2
  const head = words.length > room ? `${cut(words, room - 1).trimEnd()}…` : words
  return [head, foot].filter(Boolean).join('\n\n')
}

/** What was selected in another app, or the page it was looking at, as a line and its notes. An empty line: there was nothing. */
export function takenFrom(x: Source): Taken {
  const words = plain(x.text).split('\n').map((l) => l.trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim()
  const title = short(called(x.title), 160)
  const app = short(oneLine(x.app), 60)
  const url = page(x.url)
  if (!words) return url && title ? { line: title, notes: url } : { line: '', notes: '' }
  const first = words.split('\n').find((l) => oneLine(l)) ?? ''
  const line = short(bare(oneLine(first)), LINE_MOST)
  // The page's address says whose it is; elsewhere the app does, with the window it was in.
  const from = url ? title || app : [app, title === app ? '' : title].filter(Boolean).join(': ')
  return { line, notes: notesOf(bare(oneLine(words)) === line ? '' : words, from, url) }
}

/** What the extension hands over at /capture, checked: it comes over a door any program on this computer can knock at. */
export interface Handed extends Taken {
  /** The same line sent twice, since its answer was lost, is one task. '' from nobody that says. */
  id: string
  /** The line is a page's title as it stands: no day, ledger or how often is read out of it ("How to file taxes by April 15"). */
  exact: boolean
}
export function handedOver(raw: unknown): Handed | { error: string } {
  const j = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const line = cut(oneLine(j.text), 500)
  if (!line) return { error: 'Write what there is to do first.' }
  const quote = plain(j.quote).trim()
  const title = short(called(j.title), 160)
  const notes = notesOf(oneLine(quote) === line ? '' : quote, title === line ? '' : title, page(j.url))
  return { id: typeof j.id === 'string' && /^[\w-]{8,64}$/.test(j.id) ? j.id : '', line, notes, exact: j.own !== true }
}

/** Such a line as the task it becomes, in the tray, exactly as it is written. */
export const asItem = (x: Taken, id: string): ImportItem => ({ id, title: x.line, ledgerId: null, notes: x.notes, due: null, notBefore: null, checklist: [], estimateMin: null, rush: false })
