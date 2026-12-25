// Where a shortcut of another app led, for words of the person's own that type what was said after them there (MAYOR-89):
// "ask Claude, how far is the sun" presses Claude's shortcut and writes the question into the box that comes up. The
// helpers (press.swift, press.ps1) press, type and say what has the keyboard, look by look; what comes of the looks is
// decided here, the same for both. Pure: main/press.ts carries it out.
//
// The words go only where the shortcut led, never into what somebody was writing in, and rather nowhere than somewhere
// else: they may be sent there with Enter. What makes that hard is that such a shortcut is a switch as often as not. With
// the box still open from the last question it closes it, and what then has the keyboard is the mail beneath it, which
// "has it now and had not before" as well. So what had the keyboard has to be known before the press, and has to be there
// still after it: when its window went with the press, the shortcut is pressed once more.

/** What has the keyboard at one moment, and which windows are there. Apps, windows and elements by names of the helper's own, the same as long as they are the same. Never what is in them. */
export interface Look {
  app: string | null
  window: string | null
  el: string | null
  /** `text`: one can write in it. `blank`: it says nothing of itself, a window, a frame or nothing at all. `other`: a button, a list, a menu. */
  is: 'text' | 'password' | 'blank' | 'other'
  /** The windows on the screen somebody could write in, and whose they are. */
  windows: [window: string, app: string][]
  /** macOS lets nobody read the keyboard: some program has the cursor in a password box, or says so. */
  guard?: boolean
}

/** What to do next: look again in so many ms (`wake`: ask the app in front to say what is in it, which Chrome's kin do only then); press it; or it is known where the words go. */
export type Next =
  | { do: 'look'; in: number; wake?: boolean }
  | { do: 'press' }
  | { do: 'type'; app: string; window: string | null; into: 'field' | 'window' }
  | { do: 'nothing'; why: 'nowhere' | 'password' | 'guard' }

/** Where this shortcut led the last time: nowhere else is right the next. */
export type Led = { app: string; window: string | null }

const EVERY = 25
/** Before the press: two looks that say the same, or so long. */
const KNOWN_MS = 350
/** After it: nothing has come up by then. */
const MOST_MS = 2_200
/** A window that says nothing of what is in it gets the words once it has had the keyboard for so long. */
const SILENT_MS = 700
/** A window that was there before has it now: brought to the front, or it fell there because the shortcut closed another, which takes that one a moment to go. */
const FELL_MS = 450
/** It has just come up: it may not take the first key yet. */
const SETTLES_MS = 120

const same = (a: Look, b: Look) => a.app === b.app && a.window === b.window && a.el === b.el
const there = (l: Look, window: string) => l.windows.some(([w]) => w === window)
const differ = (a: string | null, b: string | null) => a !== null && b !== null && a !== b

/** One press: every look is handed to it with the time, and it says what is next. `own`: Mayorly itself, whose windows are not where a shortcut leads. */
export function leading(o: { own: string | null; led: Led | null }) {
  let stage: 'before' | 'after' | 'settles' = 'before'
  let since: number | null = null
  let before: Look | null = null
  /** What had the keyboard is known. A frame or a page is not: Chrome's kin name one for as long as they work out what is in it, and then the box somebody writes in is news. */
  let known = false
  let again = false
  /** Where the keyboard has been since, without a break: what is only for a moment in front is not where it led. */
  let at: { app: string; window: string | null; from: number; words: boolean } | null = null
  let to: { app: string; window: string | null; into: 'field' | 'window' } | null = null
  const look = (wake = false): Next => ({ do: 'look', in: EVERY, ...(wake && { wake }) })

  function next(l: Look, now: number): Next {
    since ??= now
    if (stage === 'before') {
      if (before && same(before, l) && l.el !== null && l.is !== 'blank') known = true
      else if (now - since < KNOWN_MS) {
        before = l
        return look(l.is === 'blank')
      }
      before = l
      stage = 'after'
      since = at = null
      return { do: 'press' }
    }

    const was = before!
    if (stage === 'settles') {
      if (l.app === to!.app && l.window === to!.window) {
        if (l.is === 'password') return { do: 'nothing', why: 'password' }
        // The keyboard is guarded, for whoever has it: only what surely is a plain box gets words then.
        if (l.is === 'text' || (to!.into === 'window' && l.is === 'blank')) return l.guard && l.is !== 'text' ? { do: 'nothing', why: 'guard' } : { do: 'type', ...to! }
      }
      stage = 'after'
    }

    const nowhere: Next | null = now - since >= MOST_MS ? { do: 'nothing', why: 'nowhere' } : null
    const other = l.app !== was.app
    const fresh = l.window !== null && !there(was, l.window)
    // What had the keyboard went with the press, or the box it led to the last time, which had it no more: that was open, and the shortcut closed it.
    if (!fresh && [was.window, o.led?.window ?? null].some((w) => w !== null && there(was, w) && !there(l, w))) {
      if (again) return { do: 'nothing', why: 'nowhere' }
      again = true
      stage = 'before'
      since = now
      known = false
      before = l
      return look()
    }
    // Another app in front than the one it has led to is there by itself, or somebody brought it there.
    if (l.app === null || l.app === o.own || (other && o.led && l.app !== o.led.app)) return nowhere ?? look()

    const words = l.is === 'text' || l.is === 'password'
    if (!at || at.app !== l.app || at.window !== l.window || at.words !== words) at = { app: l.app, window: l.window, from: now, words }
    const held = now - at.from
    const go = (into: 'field' | 'window'): Next => {
      if (l.is === 'password') return { do: 'nothing', why: 'password' }
      to = { app: l.app!, window: l.window, into }
      stage = 'settles'
      return { do: 'look', in: SETTLES_MS }
    }
    const elsewhere = other || differ(l.window, was.window)
    const moved = known && differ(l.el, was.el)
    if (words) {
      // Something new, or another box of the same window.
      if (fresh || (!elsewhere && moved)) return go('field')
      // A window that was there already has to have it for a while: it may have fallen there, when what the shortcut closed is a moment in going.
      if ((other || (elsewhere && moved)) && held >= FELL_MS) return go('field')
      // The box it led to the last time is still open, and the shortcut only brings it to the front.
      if (o.led && o.led.window !== null && l.app === o.led.app && l.window === o.led.window && held >= FELL_MS) return go('field')
    } else if (fresh && l.is === 'blank' && (other || moved) && held >= SILENT_MS) return go('window')
    // In the app they were in a tooltip or a menu is a new window too, with the cursor where it was: never that.
    return nowhere ?? look(other && !words)
  }
  return { next }
}

/** What is typed at once: between two of these it is looked at whether the keyboard is still where the words go. Never half of an emoji, nor a letter without its accent. */
export function piecesOf(text: string, most = 16): string[] {
  const out: string[] = []
  let now = ''
  for (const { segment } of new Intl.Segmenter().segment(text.replace(/[\r\n]+/g, ' '))) {
    if (now && now.length + segment.length > most) {
      out.push(now)
      now = ''
    }
    now += segment
  }
  return now ? [...out, now] : out
}
