import { useSyncExternalStore } from 'react'
import type { BuildNotes } from '../shared/bridge'
import { BUILD } from '../shared/build'
import { AGAIN, newsFor, remembered, seenMarks, unread, type Audience } from '../shared/notes'
import { android, native, web } from './platform'
import { SPREAD } from './spread'
import { watchInstalled } from './watch'

const KEY = 'mayorly.news'
/** The app is seen behind it first, so that the card is what moves. */
const AFTER_MS = 500

function seen(): string[] | null {
  try {
    return seenMarks(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return null
  }
}

let news: BuildNotes[] = []
let marks: string[] | null = null
function read() {
  if (!news.length) return
  marks = remembered(marks, news)
  try {
    localStorage.setItem(KEY, JSON.stringify(marks))
  } catch {
    // A full or closed storage: the card comes once more at the next launch.
  }
}

export interface Card { n: number; news: BuildNotes[] }
let card: Card | null = null
let n = 0
let keeps = true
let timer: ReturnType<typeof setTimeout> | undefined
const subs = new Set<() => void>()
function subscribe(f: () => void) {
  subs.add(f)
  return () => void subs.delete(f)
}
function set(c: Card | null) {
  card = c
  subs.forEach((f) => f())
}
export const useNews = () => useSyncExternalStore(subscribe, () => card)
export const useHasNews = () => useSyncExternalStore(subscribe, () => news.length > 0)

export function openNews(what = news.slice(0, AGAIN)) {
  clearTimeout(timer)
  if (what.length) set({ n: ++n, news: what })
}
export function closeNews() {
  if (keeps) read()
  set(null)
}

/** A browser running the phone preview stands in for an iPhone. Only the native phone can have a watch or unfold. */
export function startNews(engine: { fresh: boolean; scratch: boolean }) {
  keeps = !engine.scratch
  marks = keeps ? seen() : null
  const iphone = native && !android && !web && /iPhone/.test(navigator.userAgent)
  const spread = iphone ? matchMedia(SPREAD) : null
  let duo = !!spread?.matches
  let watch = false
  function show() {
    const me: Audience[] = [web ? 'web' : android ? 'android' : 'iphone']
    if (duo) me.push('duo')
    if (watch) me.push('watch')
    news = newsFor(BUILD.sections, me)
    clearTimeout(timer)
    set(card)
    if (!keeps) {
      if (new URLSearchParams(location.search).has('news')) timer = setTimeout(openNews, AFTER_MS)
      return
    }
    if (engine.fresh) return read()
    const what = unread(news, marks)
    if (!what.length) read()
    else if (card) set({ ...card, news: what })
    else timer = setTimeout(openNews, AFTER_MS, what)
  }
  show()
  // Once seen unfolded, this is known to be a Duo for the rest of the session.
  if (spread && !duo) spread.addEventListener('change', () => { duo = true; show() }, { once: true })
  if (iphone) void watchInstalled().then((installed) => {
    if (installed) { watch = true; show() }
  })
}
