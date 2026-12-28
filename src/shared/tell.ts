import type { Action, Id } from '../core/index'
import { askSiri, talkOf, whereIs, type SiriShell, type SiriTalk } from './siri'
import { VOICE_START } from './voice'

// Asked for in one's own words, typed: "move the dentist to Friday", "how many coins do I have". It goes the way a
// command to Siri does (siri.ts), since it is said to Mayorly on purpose too: the commands by the book, a task by its
// name, and else what an AI of the person's own makes of it. The conversation is kept, so "undo" and an answer to what
// it asked back mean what came just before.

export interface Told {
  /** What Mayorly says to it: always something. */
  says: string
  /** Several tasks fit: which one. */
  options?: { id: Id; title: string; where: string }[]
  /** It is a question, and the next thing typed answers it. */
  asks?: true
  /** Something was done that "undo" takes back. */
  undoes?: true
}

export interface TellShell extends Omit<SiriShell, 'add'> {
  /** Puts a line in the lists as Capture does; `landed` hears how to take it back. */
  capture: (line: string, landed: (undo: Action[]) => void) => Promise<unknown>
}

/** So long after the last word the conversation is over: "undo" is about something new by then. */
const OVER_MS = 10 * 60_000

/** The last thing done, to tell whether there is a new one. */
const mark = (t: SiriTalk) => t.last && `${t.last.at} ${t.last.says}`

export function makeTell(shell: TellShell): (text: string, picked?: Id) => Promise<Told> {
  let talk: SiriTalk = VOICE_START
  let at = 0
  let n = 0
  /** One at a time: a second one waits for what the first comes to. */
  let queue: Promise<unknown> = Promise.resolve()
  const add = async (line: string) => {
    let undo: Action[] = []
    await shell.capture(line, (u) => { undo = u })
    return { undo, where: whereIs(shell.state(), undo) }
  }
  const one = async (text: string, picked?: Id): Promise<Told> => {
    if (shell.now() - at > OVER_MS) talk = VOICE_START
    const was = mark(talk)
    const r = await askSiri({ ...shell, add }, talk, picked ? { id: `t${++n}`, kind: 'switch', taskId: picked, text, picked: true } : { id: `t${++n}`, kind: 'say', text })
    // Through what is written down of it, as the phone keeps it: nothing in it may live on in another way.
    talk = talkOf(JSON.parse(JSON.stringify(r.talk)))
    at = shell.now()
    return {
      says: r.says,
      ...(r.options?.length ? { options: r.options.map((o) => ({ id: o.id, title: o.title, where: o.where })) } : {}),
      ...(r.asks ? { asks: true as const } : {}),
      ...(talk.last && mark(talk) !== was ? { undoes: true as const } : {}),
    }
  }
  return (text, picked) => {
    const done = queue.then(() => one(text, picked))
    queue = done.catch(() => {})
    return done
  }
}
