import type { MayorlyState } from '../core/index'
import type { VoiceBoard } from './bridge'
import { taskColor } from './pulse'
import { inWords, romanAt } from './numbers'
import { WINDOW_MS, type Choice, type VoiceReply } from './voice'

// What the answer to something said looks like (MAYOR-82): choices, a question and a line big enough to read from
// across the room, what was done in a few words beside the pet, and how a question is asked out loud (MAYOR-88). Pure.

/** An answer in a line stays this long, and longer the more there is to read. */
const LINE_MS = 3_500

export function boardOf(s: MayorlyState, now: number, kind: VoiceBoard['kind'], says: string, options: Choice[] = [], ms = WINDOW_MS): VoiceBoard {
  return { kind, says, options: options.map((c) => ({ title: c.title, where: c.where, color: taskColor(s, c.id) })), until: now + ms, ms }
}

/** Nobody listens to more of a title than this, in words; and as many as this where two begin with the same ones. */
const FEW = 6
const MORE = 14
/** Of one line alone, which ends in its day and its time, nearly all is said. */
const ONE = 22
/** A title is not cut off behind one of these. */
const HANGS = /^(?:a|an|the|my|your|of|for|to|and|or|with|in|on|at|from|by|about|&|\+)$/i
/** What an English voice reads out letter by letter, or not at all: a link, a path, a picture, another script. */
const UNSAID = /(?<!\S)(?:https?:\/\/|www\.|~?\.?\/|\.(?=\p{L}))\S+|(?<!\S)(?:[\w-]+\.)+[a-z]{2,}\/\S*|[^\p{Script=Latin}\p{M}\p{N}\s'’&+%$€£.,:/-]+/gu

/**
 * What can be said of a line, as it is said; empty when that is nothing. A voice reads numbers well by itself, and knows
 * a unit only behind digits: 18 min left, 1.5 miles, 9:05. In words is only what it reads as something else: 12/8 as
 * "twelve eight", 1:1 as "one on one", GTA VI as "GTA 6".
 */
export const aloudOf = (line: string): string => {
  // A comma or a period behind closing marks is a breath, and stays one without them.
  const said = line.replace(/["“”»…]+(?=[.,:;!?])/g, '').replace(/;/g, ',').replace(/(?<=\p{L})#(?![\p{L}\p{N}])/gu, ' sharp').replace(/(?<=\S)@(?=\S)/g, ' at ')
  const words = said.replace(UNSAID, (x) => (/^[.!?]+$/.test(x) ? x : ' ')).split(/\s+/).filter((w) => /[\p{L}\p{N}&+]/u.test(w))
  return words.map((w, i) => {
    const [, word, end] = w.match(/^(.+?)([.,:!?]*)$/) ?? [w, w, '']
    if (word === '1:1') return `one on one${end}`
    const [, a, b] = word.match(/^(\d{1,2})\/(\d{1,2})$/) ?? []
    if (a) return `${inWords(+a)} ${inWords(+b)}${end}`
    const n = i > 0 && /^[IVX]+$/.test(word) ? romanAt(word.toLowerCase(), i, words) : null
    return n === null ? w : `${n}${end}`
  }).join(' ')
}

/** Titles as they are said, cut short to `least` words, but no two to the same ones where more of them tells them apart; empty for one that cannot be said. */
export function titlesAloud(titles: string[], least = FEW): string[] {
  const all = titles.map((t) => aloudOf(t).split(' ').filter(Boolean))
  const cut = (words: string[], most: number) => {
    let n = Math.min(words.length, most)
    while (n > 1 && n < words.length && HANGS.test(words[n - 1])) n--
    return words.slice(0, n).join(' ').replace(/[,.:/-]+$/, '')
  }
  let most = least
  while (most < MORE && all.some((a, i) => all.some((b, j) => j < i && cut(a, most) === cut(b, most) && a.join(' ') !== b.join(' ')))) most++
  return all.map((words) => cut(words, most))
}

/** The questions with a title in them, which is said as any other is. */
const ABOUT = /^(Did you mean|Clear|Switch to|Add|Not on your list\. Start) (["“]?)(.+?)["”]?\?$/s
/** What none of the commands begins with. */
const ASKS = /^(?:Which|Did you|Not on|Ask)\b/
/** What an AI asks back when a longer request leaves something open, as it is said; one that begins otherwise might be a command to another computer. */
const OPEN = /^(?:Which|What|When|Where|Who|How|Should|Shall|Do|Does|Did|Is|Are)\b/i
/** What it reads back before it goes to somebody is said whole; the marks around it are not. */
const readBack = (says: string): string | null => ((x) => x && `${x[1]}: ${aloudOf(x[2])}`)(says.match(/^(Send this to [^:]+): "(.+)"\?$/s))
/** The words of ours that a question about a change begins with; the rest are names, "IEM 12/8: due Fri", and days. */
const OURS = /^(?:Pause|Start|Skip|Take|End|Stop|Ask|Undo|Switch|Add|Put|Clear|Open|Bring|Empty|Delete|Move|Work|Make|Sell|Buy|Give|Call|Turn|Do|Go|Send)\b/
/** A question as it is said. "Pause?" is a command to another computer that listens in the room and hears it, word for word: "Did you mean, pause?" is none. */
const question = (says: string): string => {
  const [, asks, , title] = says.match(ABOUT) ?? []
  const said = title === undefined ? says : `${asks} ${titlesAloud([title], ONE)[0] || 'that one'}?`
  return ASKS.test(said) ? said : `Did you mean, ${OURS.test(said) ? said[0].toLowerCase() + said.slice(1) : said}`
}

/** Choices as they are said behind their numbers: where two sound the same, each with where it lives, and only the number where that is the same as well. */
function choicesAloud(options: Choice[]): string[] {
  const titles = titlesAloud(options.map((c) => c.title))
  const alike = (all: string[], i: number) => all.some((x, j) => j !== i && x && x.toLowerCase() === all[i].toLowerCase())
  const placed = titles.map((t, i) => (t && alike(titles, i) ? [t, aloudOf(options[i].where)].filter(Boolean).join(', ') : t))
  return placed.map((t, i) => (alike(placed, i) ? '' : t))
}

const COUNT = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

export interface Shown {
  board: VoiceBoard | null
  caption: string | null
  /** The same out loud, one piece after another: of choices the question first, then each with its number. */
  aloud: string[]
  /** What is to be read before a question, which is an answer and no part of it. */
  before?: string
}

/**
 * What one reply shows. `small`: only the pet says it, since a game is on the screen or the computer that runs the
 * desk has shown it already; choices come up big all the same, or nobody could choose.
 */
export function showing(r: VoiceReply, s: MayorlyState, now: number, small: boolean): Shown | null {
  if (r.kind === 'none' || r.kind === 'clerk' || r.kind === 'ask' || r.kind === 'hush' || r.kind === 'own' || r.kind === 'window') return null
  // Of one alone: Did you mean 1:1 with Mike?
  if (r.kind === 'choose' && r.options.length === 1) return { board: boardOf(s, now, 'confirm', r.says), caption: null, aloud: [question(r.says)] }
  if (r.kind === 'choose') return { board: boardOf(s, now, 'choose', r.says, r.options), caption: null, aloud: ['Which one?', ...choicesAloud(r.options).map((t, i) => `${COUNT[i] ?? i + 1}${t ? `, ${t}` : ''}.`)] }
  const says = r.says ?? ''
  if (r.kind === 'confirm') return { board: boardOf(s, now, 'confirm', says, [], r.ms), caption: null, aloud: [readBack(says) ?? question(says)] }
  if (r.kind === 'asks') return { board: boardOf(s, now, 'ask', [...(r.each ?? [r.shown]), says].filter(Boolean).join('\n'), [], r.ms), ...(r.shown ? { before: aloudOf(r.shown) } : {}), caption: null, aloud: r.waits ? [] : [((x) => (OPEN.test(x) ? x : `Tell me: ${x}`))(aloudOf(says) || 'which one')] }
  const aloud = aloudOf(says)
  // What was done to the desk hits the screen by itself (impact.ts); what a longer request changed only shows here. With a question up it stays beside the pet.
  if ((r.kind === 'act' && !r.wide) || ('keeps' in r && r.keeps) || small) return { board: null, caption: says || null, aloud: aloud ? [aloud] : [] }
  // All of it is seen: a name that was misheard behind "and 5 more" would be seen nowhere.
  const all = r.kind === 'act' && r.each?.length ? r.each.join('\n') : says
  return { board: boardOf(s, now, 'line', all, [], LINE_MS + 40 * all.length), caption: null, aloud: aloud ? [aloud] : [] }
}
