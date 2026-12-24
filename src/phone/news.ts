import { useSyncExternalStore } from 'react'
import type { BuildNotes } from '../shared/bridge'
import { BUILD } from '../shared/build'
import { marksOf, unread } from '../shared/notes'

// What changed, once for each thing that did (MAYOR-92): the first time the app opens on a build with something new for
// a phone, a card says it, with what the builds skipped in between had. Closed, it is read, and the same lines never come
// again: nearly every push is a build here, and most say nothing new. Settings, This app brings the newest back.

const KEY = 'mayorly.news'
/** So many of the newest sections Settings brings back. */
const AGAIN = 3
/** The app is seen behind it first, so that the card is what moves. */
const AFTER_MS = 500

const news: BuildNotes[] = BUILD.news ?? []

function seen(): string[] | null {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : null
  } catch {
    return null
  }
}
function read() {
  // A build made without its notes says nothing, and forgets nothing either.
  if (!news.length) return
  try {
    localStorage.setItem(KEY, JSON.stringify(marksOf(news)))
  } catch {
    // A full or closed storage: the card comes once more.
  }
}

export interface Card { n: number; news: BuildNotes[] }
let card: Card | null = null
let n = 0
/** The browser's ?demo and ?fresh write nothing down. */
let keeps = true
const subs = new Set<() => void>()
const set = (c: Card | null) => {
  card = c
  subs.forEach((f) => f())
}
export const useNews = () => useSyncExternalStore((f) => {
  subs.add(f)
  return () => subs.delete(f)
}, () => card)

export const hasNews = news.length > 0
export const openNews = (what: BuildNotes[] = news.slice(0, AGAIN)) => void (what.length && set({ n: ++n, news: what }))
export function closeNews() {
  if (keeps) read()
  set(null)
}

/** At launch. A first run has nothing to compare with, and is no update. */
export function startNews(engine: { fresh: boolean; scratch: boolean }) {
  keeps = !engine.scratch
  // In a browser: ?demo&news shows the card as it is after two updates.
  if (engine.scratch) {
    if (new URLSearchParams(location.search).has('news')) setTimeout(openNews, AFTER_MS)
    return
  }
  if (engine.fresh) return read()
  const what = unread(news, seen())
  if (what.length) setTimeout(openNews, AFTER_MS, what)
  else read()
}
