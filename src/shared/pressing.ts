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
//
// Some boxes come up and leave the keyboard where it was, as Aside's does, so that nobody who is writing is interrupted:
// one has to click into them. So a window that is new since the press and does not have the keyboard soon gets a click, into
// the box in it, if the helper finds one there. And one that is still open from the last question needs no press at all.

/** What has the keyboard at one moment, and which windows are there. Apps, windows and elements by names of the helper's own, the same as long as they are the same. Never what is in them. */
export interface Look {
  app: string | null
  window: string | null
  el: string | null
  /** `text`: one can write in it. `blank`: it says nothing of itself, a window, a frame or nothing at all. `other`: a button, a list, a menu. */
  is: 'text' | 'password' | 'blank' | 'other'
  /** The windows on the screen somebody could write in, and whose they are. */
  windows: [window: string, app: string][]
  /** Those of them that float over the others, where the system says so. */
  over?: string[]
  /** macOS lets nobody read the keyboard: some program has the cursor in a password box, or says so. */
  guard?: boolean
}

/** What to do next: look again in so many ms (`wake`: ask the app in front to say what is in it, which Chrome's kin do only then; `rouse`: the same of a window that has just come up, which takes them a moment); press it; or it is known where the words go. */
export type Next =
  | { do: 'look'; in: number; wake?: boolean; rouse?: string }
  | { do: 'press' }
  | { do: 'click'; app: string; window: string; anyway?: boolean }
  | { do: 'type'; app: string; window: string | null; into: 'field' | 'window' }
  | { do: 'nothing'; why: 'nowhere' | 'boxless' | 'password' | 'guard' }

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
/** A new window that has not taken the keyboard by then does not mean to: it is clicked into. And so often again, since what is in it may only be there a moment later. */
const SHY_MS = 300
const CLICK_MS = 200
/** One that has said nothing at all of what is in it by then is clicked in its middle. */
const ANYWAY_MS = 2_500
/** An app that is opened, and not brought up by a shortcut, may have to start first. */
const STARTS_MS = 12_000
/** Something has come up: a slow computer takes its time to say what is in it. */
const THERE_MS = 4_000
/** Something went with the press that had no keyboard, and nothing has come up since: it was open, and the shortcut closed it. */
const CLOSED_MS = 700
/** It has just come up: it may not take the first key yet. */
const SETTLES_MS = 120

const same = (a: Look, b: Look) => a.app === b.app && a.window === b.window && a.el === b.el
const there = (l: Look, window: string) => l.windows.some(([w]) => w === window)
const differ = (a: string | null, b: string | null) => a !== null && b !== null && a !== b

/**
 * One press: every look is handed to it with the time, and it says what is next. `own`: Mayorly itself, whose windows are
 * not where a shortcut leads. `home`: the app it is for is known (an AI that "ask AI" goes to): it leads there or nowhere,
 * any window of that app will do, and one that is open already is written in without a press, which would close it.
 * `opens`: that app is opened instead, for a new chat.
 */
export function leading(o: { own: string | null; led: Led | null; home?: string; opens?: boolean }) {
  let stage: 'before' | 'after' | 'settles' = 'before'
  let since: number | null = null
  let before: Look | null = null
  /** What had the keyboard is known. A frame or a page is not: Chrome's kin name one for as long as they work out what is in it, and then the box somebody writes in is news. */
  let known = false
  let again = false
  let pressed = false
  /** Where the keyboard has been since, without a break: what is only for a moment in front is not where it led. */
  let at: { app: string; window: string | null; from: number; words: boolean } | null = null
  let to: { app: string; window: string | null; into: 'field' | 'window' } | null = null
  /** The new window that waits for a click, and when it gets the next. */
  let shy: { window: string; at: number; from: number } | null = null
  let had: string | null = null
  let late = false
  /** The box from the last question, open still: until when it may take the keyboard after a click. */
  let open: number | null = null
  /** The windows a click has been tried in, from when each was there, and how often it found no box: of several the next is tried. */
  const seen = new Map<string, { from: number; missed: number }>()
  let clicked: string | null = null
  /** The window that said nothing and was clicked in its middle: the keyboard it has is the one it was given here. */
  let given: string | null = null
  const least = (all: [string, string][]) => all.reduce<[string, string] | undefined>((a, b) => (a && (seen.get(a[0])?.missed ?? 0) <= (seen.get(b[0])?.missed ?? 0) ? a : b), undefined)
  const click = (app: string, window: string, anyway = false): Next => {
    clicked = window
    return { do: 'click', app, window, ...(anyway && { anyway }) }
  }
  let rouse: string | undefined
  const look = (wake = false): Next => {
    const now = rouse
    rouse = undefined
    return { do: 'look', in: EVERY, ...(wake && { wake }), ...(now && { rouse: now }) }
  }

  /** `missed`: the click before found no box. */
  function next(l: Look, now: number, missed = false): Next {
    since ??= now
    if (missed && clicked !== null) seen.set(clicked, { from: seen.get(clicked)?.from ?? now, missed: (seen.get(clicked)?.missed ?? 0) + 1 })
    // That comes late: it has its time from then on.
    if (given !== null && given === clicked) missed ? (given = null) : (since = now)
    clicked = null
    if (stage === 'before' && !again && !o.opens && l.windows.some(([, app]) => app === o.home) && !(o.led?.window && there(l, o.led.window))) {
      // It is up already, and its shortcut would close it: it is written in as it is.
      if (l.app === o.home && l.is === 'text') {
        before = l
        to = { app: o.home!, window: l.window, into: 'field' }
        stage = 'settles'
        return { do: 'look', in: SETTLES_MS }
      }
      // Each of its windows, twice at the most, and a moment for the keyboard to come after a click that found a box.
      if (open !== null && !missed && now < open) return look()
      const next = least(l.windows.filter(([w, app]) => app === o.home && (seen.get(w)?.missed ?? 0) < 2))
      if (!next) return { do: 'nothing', why: 'boxless' }
      if (!missed && open !== null) seen.set(next[0], { from: now, missed: (seen.get(next[0])?.missed ?? 0) + 1 })
      open = now + SHY_MS
      return click(o.home!, next[0])
    }
    if (stage === 'before' && !again && o.led?.window && open !== -1) {
      const { app, window } = o.led
      if (there(l, window) && l.app === app && l.window === window && l.is === 'text') {
        before = l
        to = { app, window, into: 'field' }
        stage = 'settles'
        return { do: 'look', in: SETTLES_MS }
      }
      if (there(l, window) && open === null) {
        open = now + SHY_MS
        return click(app, window)
      }
      if (there(l, window) && now < open!) return look()
      // It takes no click, or lies under something: the shortcut knows how to bring it up.
      open = -1
      since = now
    }
    if (stage === 'before') {
      if (before && same(before, l) && l.el !== null && l.is !== 'blank') known = true
      else if (now - since < KNOWN_MS) {
        before = l
        return look(l.is === 'blank')
      }
      before = l
      stage = 'after'
      since = at = null
      pressed = true
      return { do: 'press' }
    }

    const was = before!
    if (stage === 'settles') {
      if (l.app === to!.app && l.window === to!.window) {
        if (l.is === 'password') return { do: 'nothing', why: 'password' }
        // The keyboard is guarded, for whoever has it: only what surely is a plain box gets words then.
        if (l.is === 'text' || (to!.into === 'window' && l.is === 'blank')) return l.guard && l.is !== 'text' ? { do: 'nothing', why: 'guard' } : { do: 'type', ...to! }
      }
      // The one from the last question went after all.
      if (!pressed) {
        ;[stage, open, since, before] = ['before', -1, now, l]
        return look()
      }
      stage = 'after'
    }

    const nowhere: Next | null = now - since >= (late ? THERE_MS : o.opens ? STARTS_MS : MOST_MS) ? { do: 'nothing', why: o.home && l.windows.some(([, app]) => app === o.home) ? 'boxless' : 'nowhere' } : null
    const other = l.app !== was.app
    const fresh = l.window !== null && !there(was, l.window)
    const only = o.home ?? o.led?.app
    const news = least(l.windows.filter(([w, app]) => (!there(was, w) || app === o.home) && app !== o.own && (!only || app === only)))
    // What had the keyboard went with the press, or the box it led to the last time, which had it no more: that was open, and the shortcut closed it.
    if (!fresh && ([was.window, o.led?.window ?? null].some((w) => w !== null && there(was, w) && !there(l, w)) || (!news && now - since >= CLOSED_MS && was.windows.some(([w, app]) => app !== o.own && !there(l, w))))) {
      if (again) return { do: 'nothing', why: 'nowhere' }
      again = true
      stage = 'before'
      since = now
      known = false
      before = l
      return look()
    }
    // One that has had it is not shy: they have gone back to what they were at.
    if (news && l.window === news[0] && (l.is === 'text' || l.is === 'password')) had = news[0]
    if (!news || news[0] === had) shy = null
    else if (shy?.window !== news[0]) {
      // The first of them has the time of a press again, however late it came.
      if (!shy && !late) since = now
      late = true
      // One it has been to before, or that waited for its turn, has had its time.
      const from = seen.get(news[0])?.from ?? now
      for (const [w] of l.windows) if (!there(was, w) && !seen.has(w)) seen.set(w, { from: now, missed: 0 })
      if (!seen.has(news[0])) seen.set(news[0], { from, missed: 0 })
      shy = { window: news[0], at: seen.get(news[0])!.missed ? now + CLICK_MS : Math.max(now, from + SHY_MS), from }
      rouse = news[0]
    } else if (now >= shy.at) {
      const anyway = !o.home && now - shy.from >= ANYWAY_MS
      shy.at = anyway ? Infinity : now + CLICK_MS
      if (anyway) given = news[0]
      return click(news[1], news[0], anyway)
    }
    // Another app in front than the one it has led to is there by itself, or somebody brought it there.
    if (l.app === null || l.app === o.own || (other && only && l.app !== only)) return nowhere ?? look()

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
      // The app it is for has the cursor in a box: that is where it goes, new or not.
      if (l.app === o.home && held >= FELL_MS) return go('field')
      // The box it led to the last time is still open, and the shortcut only brings it to the front.
      if (o.led && o.led.window !== null && l.app === o.led.app && l.window === o.led.window && held >= FELL_MS) return go('field')
    } else if (fresh && l.is === 'blank' && (other || moved || l.window === given) && held >= SILENT_MS) return go('window')
    // In the app they were in a tooltip or a menu is a new window too, with the cursor where it was: never that.
    return nowhere ?? look(other && !words)
  }
  return { next }
}

/** Apps whose box is known to come up and leave the keyboard where it was, so that nobody waits to see whether it does: Aside's popup, by its app on a Mac. */
export const SHY_APPS = ['at.studio.AsideBrowser']
/** Their own press: nothing has come up by then, and so long a box has to take the click. */
const OWN_MOST_MS = 1_500
const OWN_CLICK_MS = 3_000
/** It was there at the first look: it may as well be on its way out, closed by the shortcut. */
const OWN_STAYS_MS = 60
/** The cursor is in it for good once it has been for so long: Aside's popup may take the keyboard as it opens and lose it again. */
const OWN_HELD_MS = 300

/** What to do about a shortcut they pressed themselves: look again in so many ms (`rouse` as in Next), click into the box of that window, or nothing more: `there` when the cursor is in it. */
export type Following = { do: 'look'; in: number; rouse?: string } | { do: 'click'; app: string; window: string } | { do: 'nothing'; there: boolean }

/**
 * The same shortcut pressed by hand (MAYOR-105): what comes up gets the cursor, so that they can type at once. Mayorly
 * hears the press beside the app it is for, which may have shown its box by the first look. So one that floats over the
 * others is taken for it, of an app known for this (`shy`) or the one it led to before, and else a window that is new
 * since then; of several, one that has no box gives way to the next. Nothing is pressed or typed; one that takes the
 * keyboard by itself is left alone, and so is everything once they have gone on to something else.
 */
export function following(o: { own: string | null; led: Led | null; shy?: readonly string[] }) {
  const shy = o.shy ?? SHY_APPS
  let since: number | null = null
  let first: Look | null = null
  /** The windows it may have opened: from when each may be clicked, and how often that found no box. */
  const up = new Map<string, { app: string; from: number; missed: number }>()
  let cameAt = 0
  let last: string | null = null
  let held: number | null = null
  const rouse: string[] = []
  const known = (app: string) => shy.includes(app) || app === o.led?.app
  return {
    /** `missed`: the click before did not find a box, or could not be made: it is tried again at the next look. */
    next(l: Look, now: number, missed = false): Following {
      since ??= now
      first ??= l
      const over = (w: string) => !!l.over?.includes(w)
      // It had the cursor as the shortcut came: that closes it, and what has the keyboard then is what they were in.
      if (l === first && l.windows.some(([w, app]) => w === l.window && over(w) && known(app))) return { do: 'nothing', there: true }
      for (const [w, app] of l.windows) {
        // One of no app it knows only where none of those has come up: it is theirs, or somebody opened it.
        const may = known(app) ? !there(first, w) || over(w) : !o.led && !there(first, w) && ![...up.values()].some((x) => known(x.app))
        if (up.has(w) || app === o.own || !may) continue
        if (!up.size) cameAt = now
        up.set(w, { app, from: now + (!shy.includes(app) ? SHY_MS : l === first ? OWN_STAYS_MS : 0), missed: 0 })
        rouse.push(w)
      }
      if (l.window !== null && up.has(l.window)) {
        held ??= now
        return now - held >= OWN_HELD_MS ? { do: 'nothing', there: true } : { do: 'look', in: EVERY }
      }
      held = null
      const still = [...up].filter(([w]) => there(l, w))
      // They are somewhere else by now, or it went again.
      if (differ(l.window, first.window) || (up.size && !still.length)) return { do: 'nothing', there: false }
      if (now - (up.size ? cameAt : since) >= (up.size ? OWN_CLICK_MS : OWN_MOST_MS)) return { do: 'nothing', there: false }
      const was = last === null ? undefined : up.get(last)
      if (missed && was) [was.missed, was.from] = [was.missed + 1, now]
      const next = still.filter(([, x]) => now >= x.from).sort(([, a], [, b]) => a.missed - b.missed || Number(known(b.app)) - Number(known(a.app)))[0]
      const ask = rouse.shift()
      if (!next || ask) return { do: 'look', in: next ? 0 : EVERY, ...(ask && { rouse: ask }) }
      last = next[0]
      next[1].from = now + CLICK_MS
      return { do: 'click', app: next[1].app, window: last }
    },
  }
}

/** What is typed at once: between two of these it is looked at whether the keyboard is still where the words go. Never half of an emoji, nor a letter without its accent; and a space goes with the word after it (press.swift, keysOf). */
export function piecesOf(text: string, most = 16): string[] {
  const out: string[] = []
  let now = ''
  for (const { segment } of new Intl.Segmenter().segment(text.replace(/[\r\n]+/g, ' '))) {
    if (now && now.length + segment.length > most) {
      const space = now.length > 1 && now.endsWith(' ')
      out.push(space ? now.slice(0, -1) : now)
      now = space ? ' ' : ''
    }
    now += segment
  }
  return now ? [...out, now] : out
}
