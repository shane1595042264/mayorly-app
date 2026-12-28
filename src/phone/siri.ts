import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Action } from '@core/index'
import { askSiri, siriFile, talkOf, whereIs, type SiriAnswer, type SiriCommand, type SiriFile, type SiriShell } from '../shared/siri'
import { VOICE_START, type Choice } from '../shared/voice'
import { freshAccount, signSiri } from './account'
import { addLine, longer, pickTask, preferred, understand } from './ai'
import { loudOn, onAlarmLeave } from './alarmkit'
import type { PhoneEngine } from './engine'
import { submitFeedback } from './feedback'
import { forced, onForce } from './force'
import { showDesk } from './live'
import { placesHere } from './places'
import { API_URL, deviceName, native, writeJson } from './platform'
import { actAll, current } from './store'
import { updateWaitsFor } from './updater'

// Siri, as the page has her (MAYOR-83). With Mayorly in front, a command she was given comes here and is answered as a
// tap is, with its sound and the timer coming up (SiriDesk.swift hands it over). Behind a locked screen no page runs:
// the native part sends it to the server, which does the same as this phone (server/src/siri.ts), or opens Mayorly when
// that cannot be reached. For that the page keeps one small file up to date: where to send it, this phone's settings,
// and the tasks, whose names are the ones Siri knows.

const FILE = 'siri.json'
/** The account may have moved on a computer meanwhile: asked for first, for this long at most. */
const FRESH_MS = 1_500
/** And for this long when the server may have done the command already: done here as well, "switch" would be undone by it. */
const SENT_MS = 5_000
/** The clerk's time to file a line before Siri says it is added; it goes on, and moves the line when it is done. */
const FILE_MS = 5_000
/** Its time to say which task a name nothing matches may mean. */
const PICK_MS = 6_000
/** Siri waits so long for an answer once a command was taken (`answer` in SiriDesk.swift), less the way back. A longer request has what is left of it. */
const ANSWER_MS = 13_000
/** And with what an AI made of it there is still something to do. */
const LAST_MS = 1_000
/** Locked in the middle of a command, the page goes on with it when Mayorly is next opened. By then nobody wants the desk moved. */
const LATE_MS = 60_000
const LATE = 'That was a while ago. Ask again'
/** Changes to the desk come in runs: the names are written once they rest. */
const REST_MS = 1_500

/** A command as the native part hands it over. */
export interface Handed extends SiriCommand {
  /** When it was asked. */
  at?: number
  /** It went to the server, which did not answer in time: it may have been done there. */
  sent?: boolean
}

export interface SiriPlugin {
  /** What waits, oldest first, and the conversation so far. A command stays until it is done, so a page that reloads loses none. */
  take(): Promise<{ commands: Handed[]; talk?: string }>
  done(o: { id: string; says: string; talk: string; options?: Choice[]; asks?: boolean }): Promise<void>
  /** The names changed: Siri reads the file again. */
  refresh(): Promise<void>
  openShortcuts(): Promise<void>
  /** command: one waits. moved: the server did one, and the account went on without this page. */
  addListener(event: 'command' | 'moved', fn: () => void): Promise<unknown>
}

export interface SiriDeps extends Omit<SiriShell, 'more' | 'add'> {
  /** A line in the lists; the clerk has so many ms to file it before that is said. */
  add: (line: string, ms: number) => ReturnType<SiriShell['add']>
  /** What a longer request comes to, in so many ms. */
  more?: <T>(q: { system: string; prompt: string }, read: (text: string) => T | null, ms: number) => Promise<T | null>
  plugin: SiriPlugin
  /** The account as it is by now, waited for this long at most. */
  fresh(ms: number): Promise<unknown>
  /** The state is on the phone's disk. */
  saved(): Promise<void>
  /** The next push says that this command was done here: the server, which may still be at it, then does it no more. */
  signed?(id: string): void
}

/** What this run has answered: a page asked twice, by the event and by coming to the front, does a command once. */
const KEPT = 50

/** Carries out what waits, one at a time, each time it is called. */
export function siriTaker(deps: SiriDeps): () => Promise<void> {
  let queue: Promise<void> = Promise.resolve()
  let answered: string[] = []
  const parsed = (talk: string | undefined) => {
    try {
      return talkOf(talk ? JSON.parse(talk) : null)
    } catch {
      return talkOf(null)
    }
  }
  /** Asked too long ago to be done, but a line to add is one to keep whenever it comes. An alarm answered says itself when it was for. */
  const lateOne = async (c: Handed): Promise<SiriAnswer> => {
    let added = false
    const r = await askSiri({
      ...deps,
      act: () => {},
      pickTask: async () => null,
      understand: undefined,
      more: undefined,
      tellMakers: undefined,
      add: (line) => {
        added = true
        return deps.add(line, FILE_MS)
      },
    }, VOICE_START, c)
    return added ? r : { says: LATE, talk: VOICE_START }
  }
  const all = async () => {
    let { commands, talk } = await deps.plugin.take()
    const until = deps.now() + ANSWER_MS
    for (const c of commands) {
      if (answered.includes(c.id)) continue
      answered = [...answered, c.id].slice(-KEPT)
      await deps.fresh(c.sent ? SENT_MS : FRESH_MS)
      const there = deps.state().pushes?.siri === c.id
      if (c.sent && !there) deps.signed?.(c.id)
      const late = () => c.at !== undefined && deps.now() - c.at > LATE_MS
      let missed = false
      /** What an AI said to it, unless the phone was locked in the meantime. */
      const timely = <R>(r: R | null): R | null => ((missed ||= late()) ? null : r)
      const { pickTask, understand, more } = deps
      const shell: SiriShell = {
        ...deps,
        pickTask: pickTask && (async (words, options) => timely(await pickTask(words, options))),
        understand: understand && (async (room) => timely(await understand(room))),
        more: more && (async (q, read) => timely(await more(q, read, Math.max(0, until - deps.now() - LAST_MS)))),
        // The AI has had its time by then: the clerk files the line in what is left of it, and goes on by itself.
        add: (line) => deps.add(line, Math.min(FILE_MS, Math.max(LAST_MS, until - deps.now()))),
      }
      // Done there, and how to take it back was lost with the answer: "undo" must not take back the one before.
      let r: SiriAnswer = there ? { says: 'Done', talk: VOICE_START } : late() && c.kind !== 'ring' ? await lateOne(c) : await askSiri(shell, parsed(talk), c)
      if (missed) r = { says: LATE, talk: VOICE_START }
      // Done is done, though the phone could not write it down.
      await deps.saved().catch(() => {})
      // The server may have done another meanwhile, with this page busy: that one is what "undo" takes back.
      const since = (await deps.plugin.take()).talk
      talk = since === talk ? JSON.stringify(r.talk) : since
      await deps.plugin.done({ id: c.id, says: r.says, talk: talk ?? '', ...(r.options ? { options: r.options } : {}), ...(r.asks ? { asks: true } : {}) })
    }
  }
  return () => (queue = queue.then(all).catch((err) => console.warn('[siri]', err instanceof Error ? err.message : String(err))))
}

/** Keeps the file up to date: `soon` after a change, `now` as the app leaves the front. Only what changed is written, and Siri told only of names. */
export function siriNames(file: () => SiriFile, write: (f: SiriFile) => Promise<void>, refresh: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let written = ''
  let names = ''
  const now = async () => {
    if (timer) clearTimeout(timer)
    timer = null
    const f = file()
    const is = JSON.stringify(f)
    if (is === written) return
    written = is
    try {
      await write(f)
      const list = JSON.stringify(f.tasks)
      if (list === names) return
      names = list
      await refresh()
    } catch (err) {
      written = ''
      console.warn('[siri] could not write the names:', err instanceof Error ? err.message : String(err))
    }
  }
  return {
    now,
    soon: () => void (timer ??= setTimeout(() => void now(), REST_MS)),
    /** The native part wrote the server's names there since. */
    forget: () => void (written = names = ''),
  }
}

const Siri = registerPlugin<SiriPlugin>('Siri')

/** This build has Siri: the iPhone app from the version that brought her. */
export const siriAvailable = (): boolean => native && Capacitor.isPluginAvailable('Siri')
export const openShortcuts = (): Promise<void> => Siri.openShortcuts()

export function startSiri(engine: PhoneEngine): void {
  if (!siriAvailable()) return
  const take = siriTaker({
    plugin: Siri,
    state: current,
    now: Date.now,
    act: (actions: Action[]) => actAll(actions),
    // An alarm that was answered is no act of a person's at the desk.
    aside: (actions) => actions.forEach((a) => engine.dispatch(a)),
    add: async (line, ms) => {
      const undo = await addLine(line, ms)
      return { undo, where: whereIs(current(), undo) }
    },
    // As it stands when she is asked: a key may come over from a computer, and the setting may be turned off. Then no
    // AI is asked anything, for a name as little as for a sentence.
    get pickTask() {
      return current().settings.voice.any ? (words: string, options: Choice[]) => pickTask(words, options, PICK_MS) : undefined
    },
    get understand() {
      return current().settings.voice.any ? understand() : undefined
    },
    get more() {
      return current().settings.voice.any ? longer() : undefined
    },
    tellMakers: (text) => submitFeedback(text, null).then(() => null, (err: unknown) => (err instanceof Error ? err.message : String(err))),
    signed: signSiri,
    fresh: freshAccount,
    saved: () => engine.keep(),
  })
  let busy: Promise<void> = Promise.resolve()
  updateWaitsFor(() => busy)
  const drain = () => void (busy = take())
  void Siri.addListener('command', drain)
  const names = siriNames(() => siriFile(engine.state, engine.deviceId, deviceName, `${API_URL}/siri`, preferred(), forced(Date.now()), { ...(loudOn() ? { loud: true } : {}), ...(placesHere() ? { places: true } : {}) }), (f) => writeJson(FILE, f), () => Siri.refresh())
  // The server moved the account on behind this page's back, and the native part set what rings, what the lock screen
  // shows and the names. The first two are set again once the account tells this page of the command (live.ts, alarms.ts),
  // though the desk may be back where it last saw it by then, and not before: out of reach, what Siri set is right.
  void Siri.addListener('moved', () => {
    names.forget()
    void freshAccount(FRESH_MS).then(() => names.soon())
  })
  drain()
  void names.now()
  engine.on(() => names.soon())
  onForce(() => names.soon())
  onAlarmLeave(() => names.soon())
  document.addEventListener('visibilitychange', () => void (document.visibilityState === 'visible' ? showDesk(engine.state, engine.deviceId) : names.now()))
}
