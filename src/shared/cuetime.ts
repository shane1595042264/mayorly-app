import { wallClock, type Entry, type Epoch, type LeisureItem, type MayorlyState, type Ms } from '../core/index'
import { segmentMs } from '../core/accounting'
import { intervalsIn } from '../core/logindex'

// A context switch rule with a time in it (pure): "stuck 20 minutes: read the hint", "after 2 hours: back to work", "at 3pm:
// call the bank". The rest of them are read by whoever is on the task as the moment comes; these know their moment, so the
// pet says them then, on the computer that runs the desk. Nothing switches by itself: a rule in words is a cue.

export type CueTime =
  /** So many minutes of time on it in this sitting; again after as many more where it says "every". */
  | { after: number; every?: true }
  /** A time of day, in minutes since midnight. */
  | { at: number }

const WORDS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty-five': 45, fifty: 50, sixty: 60, ninety: 90, half: 0.5 }
const NUMBER = String.raw`\d+(?:[.,]\d+)?|(?:${Object.keys(WORDS).sort((a, b) => b.length - a.length).join('|')})(?=\s)`
const LONG = new RegExp(String.raw`(?<![\p{L}\d.:])(?:(half) an? hours?|(${NUMBER})(\s+and a half)?(?:\s*|-)(?:more )?(h(?:(?:ou)?rs?)?|m(?:in(?:ute)?s?)?)(?![\p{L}])(?:\s*(?:and )?(?:(half)|(\d+)\s*m(?:in(?:ute)?s?)?(?![\p{L}])))?)`, 'giu')
const CHINESE = /(\d+|半|一|两|三)个?(半)?(小时|钟头|分钟)/u
/** What comes before a time that is none to wait for: "less than 20 minutes left", "5 minutes before the call". */
const BEFORE = /(?:\b(?:less than|under|only|within|last|in the last|for just)|不到|最后)\s*$/iu
const AFTERWARD = /^\s*(?:left|to go|remain|before|until|till|early|earlier|前|之前|剩)/iu
/** Where nothing parts the moment from what to do then, a time counts only behind one of these: "read the hint after 20 minutes", not "walk 5 minutes". */
const LEADS = /(?:\b(?:after|stuck|stuck for|stuck on it for|over|past|more than|longer than|every|it for|been|on it|spent)|超过|过了|卡了|每|每隔)\s*$/iu
const CLOCK = /(?:\b(?:at|when it(?:'s| is)|once it(?:'s| is)|past|after|around|by)\s+|^\s*)(?:(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)(?![\p{L}])|(\d{1,2}):(\d{2})(?!\d)|(noon|midday|midnight)\b)/iu

const kept = new Map<string, CueTime | null>()

/** The moment a rule names, or null where it names none. */
export function cueTime(text: string): CueTime | null {
  const had = kept.get(text)
  if (had !== undefined) return had
  if (kept.size > 500) kept.clear()
  const t = read(text)
  kept.set(text, t)
  return t
}

function read(text: string): CueTime | null {
  // The moment, then what to do: "stuck 20 minutes: read the hint". A colon inside a time parts nothing.
  const part = /^(.+?)(?:\s*(?<!\d):(?=\s|\p{L})|(?<=\d):(?=\s)|\s*[,;，；：]\s|\s*[，；：]|\s+(?:then|->|=>|→)\s)/iu.exec(text)
  const when = (part ? part[1] : text).trim()
  const clock = CLOCK.exec(when)
  if (clock) {
    const at = timeOf(clock)
    if (at !== null) return { at }
  }
  for (const m of when.matchAll(LONG)) {
    const [before, behind] = [when.slice(0, m.index), when.slice(m.index + m[0].length)]
    if (BEFORE.test(before) || AFTERWARD.test(behind)) continue
    if (!part && before.trim() && !LEADS.test(before)) continue
    const n = m[1] ? 0.5 : WORDS[m[2].toLowerCase()] ?? Number(m[2].replace(',', '.'))
    const min = Math.round((n + (m[3] ? 0.5 : 0)) * (m[1] || /^h/i.test(m[4]) ? 60 : 1) + (m[5] ? (/^h/i.test(m[4]) ? 30 : 0) : Number(m[6] ?? 0)))
    if (min >= 1 && min <= 24 * 60) return { after: min, ...(/\bevery\s*$/i.test(before) ? { every: true as const } : {}) }
  }
  const zh = CHINESE.exec(when)
  if (zh) {
    const [before, behind] = [when.slice(0, zh.index), when.slice(zh.index + zh[0].length)]
    if (BEFORE.test(before) || /^(?:前|之前)/.test(behind) || (!part && before.trim() && !LEADS.test(before) && !/^(?:后|以后|之后)/.test(behind))) return null
    const n = ({ 半: 0.5, 一: 1, 两: 2, 三: 3 } as Record<string, number>)[zh[1]] ?? Number(zh[1])
    const min = Math.round((n + (zh[2] ? 0.5 : 0)) * (zh[3] === '分钟' ? 1 : 60))
    if (min >= 1 && min <= 24 * 60) return { after: min, ...(/每(?:隔)?\s*$/.test(before) ? { every: true as const } : {}) }
  }
  return null
}

function timeOf(m: RegExpExecArray): number | null {
  if (m[6]) return /midnight/i.test(m[6]) ? 0 : 12 * 60
  const [h, min] = m[1] ? [Number(m[1]), Number(m[2] ?? 0)] : [Number(m[4]), Number(m[5])]
  if (min > 59 || (m[1] ? h < 1 || h > 12 : h > 23)) return null
  return (m[1] ? (h % 12) + (/^p/i.test(m[3]) ? 12 : 0) : h) * 60 + min
}

/** How it is said beside the rule: "said after 20 minutes on it". */
export function cueTimeSaid(c: CueTime): string {
  if ('at' in c) {
    const h = Math.floor(c.at / 60)
    return `said at ${h % 12 || 12}:${String(c.at % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
  }
  const [h, m] = [Math.floor(c.after / 60), c.after % 60]
  const long = [h && `${h} hour${h === 1 ? '' : 's'}`, m && `${m} minute${m === 1 ? '' : 's'}`].filter(Boolean).join(' and ')
  return c.every ? `said every ${long} on it` : `said after ${long} on it`
}

/** What was seen a look ago: when, and how long each thing had been on in its sitting. */
export interface CueWatch { at: Epoch; on: Record<string, Ms> }
/** A gap this long is a sleep, or a clock set anew: what went by meanwhile is not said late. */
const GAP_MS = 2 * 60_000

/** The rules whose moment came since the last look. Whoever runs the desk asks once a second; a held desk says nothing. */
export function cueStep(w: CueWatch | null, s: MayorlyState, now: Epoch): { watch: CueWatch; says: string[] } {
  const d = s.desk
  const b = d.block
  const id = b?.kind === 'leisure' ? b.leisureId : b?.entryId
  const sitting = d.sittingId
  const it: Pick<Entry | LeisureItem, 'cues'> | undefined = id ? (b?.kind === 'leisure' ? s.leisure : s.entries).find((x) => x.id === id) : undefined
  const timed = d.status === 'running' && d.heldAt === null && b && b.kind !== 'rest' ? (it?.cues ?? []).flatMap((text) => ((t) => (t ? [{ text, t }] : []))(cueTime(text))) : []
  const at = now
  if (!timed.length || !sitting || !id) return { watch: { at, on: w?.on ?? {} }, says: [] }
  const ms = intervalsIn(s, sitting).reduce((n, x) => n + ((x.kind === 'leisure' ? x.leisureId : x.kind === 'focus' ? x.entryId : null) === id ? segmentMs(x, now) : 0), 0)
  const key = `${sitting}:${id}`
  // Seen for the first time well into it (a relaunch): what is behind it was said then.
  const had = w?.on[key] ?? (ms < 5000 ? 0 : ms)
  const tz = s.settings.calendar.tz
  const live = !!w && now > w.at && now - w.at < GAP_MS
  const says = timed.filter(({ t }) => {
    if ('at' in t) {
      if (!live) return false
      const [a, z] = [wallClock(w.at, tz), wallClock(now, tz)]
      return a.d === z.d ? a.minutes < t.at && z.minutes >= t.at : z.minutes >= t.at && t.at < 2
    }
    const each = t.after * 60_000
    return t.every ? Math.floor(ms / each) > Math.floor(had / each) : had < each && ms >= each
  }).map((x) => x.text)
  // Only of this sitting and the one put aside; the rest is over.
  const on = Object.fromEntries([...Object.entries(w?.on ?? {}).filter(([k]) => k !== key).slice(-20), [key, ms]])
  return { watch: { at, on }, says }
}
