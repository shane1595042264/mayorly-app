import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Action } from '@core/index'
import { askSiri, siriFile, talkOf, whereIs, type SiriAnswer, type SiriCommand, type SiriFile, type SiriShell } from '../shared/siri'
import { VOICE_START, type Choice } from '../shared/voice'
import { freshAccount, signSiri } from './account'
import { addLine, pickTask, preferred, understand } from './ai'
import type { PhoneEngine } from './engine'
import { showDesk } from './live'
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
/** Its time to say which task a name nothing matches may mean. Siri waits nine seconds for all of it (SiriDesk.swift). */
const PICK_MS = 6_000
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
  done(o: { id: string; says: string; talk: string; options?: Choice[] }): Promise<void>
  /** The names changed: Siri reads the file again. */
  refresh(): Promise<void>
  openShortcuts(): Promise<void>
  /** command: one waits. moved: the server did one, and the account went on without this page. */
  addListener(event: 'command' | 'moved', fn: () => void): Promise<unknown>
}

export interface SiriDeps extends SiriShell {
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
  /** Asked too long ago to be done, but a line to add is one to keep whenever it comes. */
  const lateOne = async (c: Handed): Promise<SiriAnswer> => {
    let added = false
    const r = await askSiri({
      ...deps,
      act: () => {},
      pickTask: async () => null,
      understand: undefined,
      add: (line) => {
        added = true
        return deps.add(line)
      },
    }, VOICE_START, c)
    return added ? r : { says: LATE, talk: VOICE_START }
  }
  const all = async () => {
    let { commands, talk } = await deps.plugin.take()
    for (const c of commands) {
      if (answered.includes(c.id)) continue
      answered = [...answered, c.id].slice(-KEPT)
      await deps.fresh(c.sent ? SENT_MS : FRESH_MS)
      const there = deps.state().pushes?.siri === c.id
      if (c.sent && !there) deps.signed?.(c.id)
      const late = () => c.at !== undefined && deps.now() - c.at > LATE_MS
      let missed = false
      /** What an AI said to it, unless the phone was locked in the meantime. */
      const inTime = <A extends unknown[], R>(ask: ((...a: A) => Promise<R | null>) | undefined) => ask && (async (...a: A) => {
        const r = await ask(...a)
        missed ||= late()
        return missed ? null : r
      })
      // Done there, and how to take it back was lost with the answer: "undo" must not take back the one before.
      let r: SiriAnswer = there ? { says: 'Done', talk: VOICE_START } : late() ? await lateOne(c) : await askSiri({ ...deps, pickTask: inTime(deps.pickTask), understand: inTime(deps.understand) }, parsed(talk), c)
      if (missed) r = { says: LATE, talk: VOICE_START }
      // Done is done, though the phone could not write it down.
      await deps.saved().catch(() => {})
      // The server may have done another meanwhile, with this page busy: that one is what "undo" takes back.
      const since = (await deps.plugin.take()).talk
      talk = since === talk ? JSON.stringify(r.talk) : since
      await deps.plugin.done({ id: c.id, says: r.says, talk: talk ?? '', ...(r.options ? { options: r.options } : {}) })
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
    add: async (line) => {
      const undo = await addLine(line, FILE_MS)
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
    signed: signSiri,
    fresh: freshAccount,
    saved: () => engine.keep(),
  })
  let busy: Promise<void> = Promise.resolve()
  updateWaitsFor(() => busy)
  const drain = () => void (busy = take())
  void Siri.addListener('command', drain)
  const names = siriNames(() => siriFile(engine.state, engine.deviceId, deviceName, `${API_URL}/siri`, preferred()), (f) => writeJson(FILE, f), () => Siri.refresh())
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
  document.addEventListener('visibilitychange', () => void (document.visibilityState === 'visible' ? showDesk(engine.state, engine.deviceId) : names.now()))
}
