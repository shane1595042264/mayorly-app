import type { AnswerBit, Answered, Question } from './ai/answer'
import { answerAloud } from './said'
import { asQuestion } from './triggers'
import { dayKey, wallClock } from './windows'

// Ask AI (MAYOR-89): a question the person puts to an AI of their own, out loud ("ask AI, how far is the sun?") or typed
// in the window that shows the answer, and what they ask after it. Only its words go out, with what was asked before it in
// that window, and nothing that is in Mayorly. Nothing of it is written to disk: with the window it is gone.
//
// Who is asked, and how, is ai/service.ts and ai/answer.ts; the window is main/answer.ts and hud/Answer.tsx.

export interface AskTurn {
  id: number
  question: string
  /** What there is of the answer so far, in Markdown. */
  answer: string
  /** Asked and nothing back yet; looking something up; writing; or over, for better or worse. */
  at: 'asks' | 'looks' | 'writes' | 'done'
  /** Who answers, "Claude Sonnet 5.6". */
  model: string | null
  sources: { url: string; title: string }[]
  /** Search suggestions Google wants shown beside an answer of its own, as they came. */
  html: string | null
  /** Why there is no answer, or none past here. */
  why: string | null
}

export interface AskView {
  turns: AskTurn[]
  /** The last answer is being read out loud, could be, or cannot: nothing here has a voice while voice does not listen. */
  says: 'now' | 'can' | 'cannot'
  /** There is an AI key to ask with. */
  keys: boolean
  /** How big its text is, and whether it may make a sound. */
  text: number
  sound: boolean
}

/** What is asked so long after the last answer is about something else. */
export const FOLLOWS_MS = 10 * 60_000
/** So much of what went before goes along with a question. */
const BEFORE = 6
const BEFORE_CHARS = 4_000
const SOURCES = 6
/** The window is told no more often while an answer is written. */
const SHOW_MS = 50

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** What the AI is told: how to answer, and what day it is. */
export function askSystem(now: number, tz: string, web: boolean): string {
  const w = wallClock(now, tz)
  return `Somebody at their computer asks you this out loud. The words come from speech recognition, so one may be misheard: go by what they most likely meant. They read your answer in a small window from a few steps away, or have it read to them.

Answer first, in one to three short sentences and plain words. Say more only where the question asks for more, such as how something is done, a list or an explanation, and keep that short too. Simple Markdown only: paragraphs, lists, bold, code. No headings, no tables, no em dashes, no offer to go on, nothing about yourself. Answer in the language of the question. When you do not know, say so.

${web ? 'Look it up on the web when the answer may have changed since you were trained or you are not sure of it, and otherwise answer at once. Never say that you will look.' : 'You cannot look anything up. Say so where the answer may have changed since you were trained.'}

You see nothing of theirs: no screen, no files, no calendar. For what is in Mayorly, the app they ask you through (their tasks, its timer, its calendar), they ask it without saying "ask AI" first.

It is ${DAYS[w.weekday]}, ${dayKey(now, tz)}, ${String(Math.floor(w.minutes / 60)).padStart(2, '0')}:${String(w.minutes % 60).padStart(2, '0')}${tz ? ` (${tz})` : ''}.`
}

/** The question as it goes out: as it was heard, and the other way it was heard where the two differ. */
export const askWords = (words: string, or: string | null): string => (or && or.trim() && or.trim() !== words.trim() ? `${words}\n\n(It was also heard as: "${or.trim()}")` : words)

/** A model's id as its maker writes the name: claude-sonnet-5-6 is Claude Sonnet 5.6. */
export function modelName(id: string): string {
  const [maker, ...rest] = id.replace(/-(?:\d{8}|\d{4}-\d{2}-\d{2}|latest)$/, '').split('-')
  const words: string[] = []
  for (const w of rest) {
    if (/^\d+$/.test(w) && /^\d+(?:\.\d+)?$/.test(words.at(-1) ?? '')) words.push(`${words.pop()}.${w}`)
    else words.push(/^\d/.test(w) ? w : w[0]?.toUpperCase() + w.slice(1))
  }
  const name = { gpt: 'GPT', claude: 'Claude', gemini: 'Gemini', grok: 'Grok' }[maker] ?? maker
  return maker === 'gpt' ? `${name}-${words.join(' ')}` : [name, ...words].join(' ')
}

export interface AsksDeps {
  now(): number
  tz(): string
  how(): { with: 'quick' | 'better'; web: boolean }
  /** The rest of what the window goes by. */
  about(): { canSay: boolean; keys: boolean; text: number; sound: boolean }
  /** AiClerk.answer. */
  answer(q: Question, how: 'quick' | 'better', tell: (b: AnswerBit | { kind: 'by'; model: string }) => void, signal: AbortSignal): Promise<Answered & { model: string; ms: number }>
  /** What the window has to show now. */
  show(v: AskView): void
  /** It is over: what there is to say of it, or that there is none; `said`: its question was. */
  done(pieces: string[], said: boolean): void
  log(...a: unknown[]): void
}

export type Asks = ReturnType<typeof makeAsks>

export function makeAsks(o: AsksDeps) {
  /** `sent`: as it went to the AI. */
  let turns: (AskTurn & { sent: string; said: boolean })[] = []
  let run: { turn: (typeof turns)[number]; stop: AbortController } | null = null
  let says = false
  let n = 0
  let lastAt = -Infinity
  let due: ReturnType<typeof setTimeout> | null = null

  const view = (): AskView => {
    const { canSay, ...about } = o.about()
    // None of it may be for a voice: a command to type, a table, another script.
    const can = canSay && !run && !!last()?.pieces.length
    return { turns: turns.map(({ sent: _sent, said: _said, ...t }) => ({ ...t, sources: [...t.sources] })), says: says ? 'now' : can ? 'can' : 'cannot', ...about }
  }
  function show(soon = false) {
    if (soon) return void (due ??= setTimeout(() => show(), SHOW_MS))
    if (due) clearTimeout(due)
    due = null
    o.show(view())
  }

  function last(): { text: string; pieces: string[] } | null {
    const t = turns.findLast((x) => x.answer)
    return t ? { text: t.answer, pieces: answerAloud(t.answer) } : null
  }

  /** What is being answered gives way: what there is of it stays, and a question with nothing yet goes. */
  function end() {
    if (!run) return
    const { turn, stop } = run
    run = null
    stop.abort()
    if (turn.answer) turn.at = 'done'
    else turns = turns.filter((t) => t !== turn)
    lastAt = o.now()
  }

  async function start(turn: (typeof turns)[number]) {
    const mine = (run = { turn, stop: new AbortController() })
    show()
    const { with: how, web } = o.how()
    // Told as it is asked: without the web it must not say that it looks things up.
    const system = (web: boolean) => askSystem(o.now(), o.tz(), web)
    const before = turns.filter((t) => t !== turn && t.answer).slice(-BEFORE).map((t) => ({ question: t.sent, answer: t.answer.slice(0, BEFORE_CHARS) }))
    try {
      const r = await o.answer({ system, before, question: turn.sent, web }, how, (b) => {
        if (run !== mine) return
        if (b.kind === 'by') Object.assign(turn, { model: modelName(b.model), at: 'asks', answer: '', sources: [], html: null })
        else if (b.kind === 'looks') turn.at = 'looks'
        else if (b.kind === 'anew') turn.answer = ''
        else if (b.kind === 'source') {
          if (turn.sources.length < SOURCES) turn.sources.push({ url: b.url, title: b.title })
        } else if (b.kind === 'shown') turn.html = b.html
        else {
          turn.answer = (turn.answer + b.text).trimStart()
          if (turn.answer) turn.at = 'writes'
        }
        show(true)
      }, mine.stop.signal)
      if (run !== mine) return
      turn.why = { whole: null, long: 'It stops here: the answer got too long', refused: 'It stops here: it would not say more', lost: 'It broke off in the middle' }[r.end]
      o.log(`answered by ${r.model} in ${r.ms} ms, ${r.inputTokens} + ${r.outputTokens} tokens${r.searches ? `, ${r.searches} looked up` : ''}${r.end === 'whole' ? '' : `, ${r.end}`}`)
    } catch (err) {
      if (run !== mine) return
      const why = (err instanceof Error ? err.message : String(err)).trim().slice(0, 300)
      turn.why = turn.answer ? `It broke off: ${why}` : why
      o.log('no answer:', why)
    }
    run = null
    turn.at = 'done'
    lastAt = o.now()
    show()
    // Somebody who asked from across the room may not be looking.
    const pieces = answerAloud(turn.answer)
    o.done(turn.why ? [...pieces, turn.answer ? `${turn.why.split(':')[0]}.` : 'There is no answer. The window says why.'] : pieces, turn.said)
  }

  return {
    /** Asks this, going on from what was asked just before. `or`: the other way it was heard; `said`: out loud. */
    ask(words: string, or: string | null = null, said = false) {
      const question = asQuestion(words)
      if (!question) return
      end()
      if (o.now() - lastAt > FOLLOWS_MS) turns = []
      const turn = { id: ++n, question, sent: askWords(question, or && asQuestion(or)), said, answer: '', at: 'asks' as const, model: null, sources: [], html: null, why: null }
      turns.push(turn)
      void start(turn)
    },
    /** The last one once more, from its beginning. */
    again() {
      const last = turns.at(-1)
      if (!last || run) return
      Object.assign(last, { answer: '', at: 'asks', model: null, sources: [], html: null, why: null })
      void start(last)
    },
    /** Enough of it. */
    stop() {
      end()
      show()
    },
    /** The window is closed: nothing of it stays. */
    clear() {
      end()
      turns = []
      lastAt = -Infinity
      says = false
      if (due) clearTimeout(due)
      due = null
    },
    saying(on: boolean) {
      if (on === says) return
      says = on
      show()
    },
    view,
    busy: () => run !== null,
    /** The last answer: as it is copied, and as it is said. */
    last,
  }
}
