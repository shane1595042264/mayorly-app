import { android } from './android'
import { App as CapApp } from '@capacitor/app'
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { PhoneEngine } from './engine'
import { native, readText, removeFile, writeJson } from './platform'
import { onAgain } from './pocket'
import { widgetsOf } from './widgets'

// What the page and the parts of Mayorly outside it have between them (KeptPlugin.swift, Kept.swift): the sign-in and the
// AI keys, which are in the iPhone's keychain and no longer in a file, what the widgets and the share sheet go by, and
// what one of those asked to have opened. In a browser, and in an app from before all this, the two secrets stay files.

/** What is secret. Each was `<name>.json` in the app's Library folder. */
export type Secret = 'session' | 'ai'

interface KeptPlugin {
  /** No value where there is none. Rejects where the keychain could not be read. */
  get(o: { name: Secret }): Promise<{ value?: string }>
  put(o: { name: Secret; value: string }): Promise<void>
  remove(o: { name: Secret }): Promise<void>
  /** Drawn anew only where it is another than before. */
  widgets(o: { json: string }): Promise<void>
}
/** The files, as platform.ts has them. */
interface Files {
  /** Null only where there is none. */
  read(name: string): Promise<string | null>
  write(name: string, value: unknown): Promise<void>
  remove(name: string): Promise<void>
}

const Kept = registerPlugin<KeptPlugin>('Kept')
const here = (): boolean => native && Capacitor.isPluginAvailable('Kept')

/** iOS opens the keychain with the first unlock after a restart, and may have started Mayorly before that. */
const TRIES = [0, 300, 700, 1500]
const parsed = (text: string | null | undefined): unknown => {
  try {
    return JSON.parse(text ?? 'null')
  } catch {
    return null
  }
}

/**
 * The two secrets, in the keychain where there is one. A file that is there is the newer one: it is from before the
 * keychain, or was written because that would not take it. It moves over, and is deleted only once the keychain has
 * given back the very same. What is asked of one secret is done in the order it was asked.
 */
export function secretsOf(kept: () => Omit<KeptPlugin, 'widgets'> | null, files: Files, wait: (ms: number) => Promise<void>, sealedOnly = false) {
  const queue = new Map<Secret, Promise<unknown>>()
  const inTurn = <T>(name: Secret, job: () => Promise<T>): Promise<T> => {
    const done = (queue.get(name) ?? Promise.resolve()).then(job, job)
    queue.set(name, done.catch(() => {}))
    return done
  }
  const why = (err: unknown) => (err instanceof Error ? err.message : String(err))
  const move = async (k: Omit<KeptPlugin, 'widgets'>, name: Secret, value: string): Promise<void> => {
    await k.put({ name, value })
    if ((await k.get({ name })).value !== value) throw new Error('the keychain gave back something else')
    await files.remove(`${name}.json`)
  }
  const read = async (name: Secret): Promise<unknown> => {
    const k = kept()
    const text = sealedOnly ? null : await files.read(`${name}.json`).catch(() => null)
    const plain = parsed(text)
    if (!k) return plain
    if (text !== null && plain !== null) {
      await move(k, name, text).catch((err) => console.warn(`[kept] ${name} stays in its file for now:`, why(err)))
      return plain
    }
    for (const ms of TRIES) {
      if (ms) await wait(ms)
      try {
        return parsed((await k.get({ name })).value)
      } catch (err) {
        console.warn(`[kept] could not read ${name}:`, why(err))
      }
    }
    return null
  }
  const write = async (name: Secret, value: unknown): Promise<void> => {
    const k = kept()
    if (sealedOnly) {
      if (!k) throw new Error('Secure storage unavailable')
      return k.put({ name, value: JSON.stringify(value) })
    }
    if (!k) return files.write(`${name}.json`, value)
    try {
      await move(k, name, JSON.stringify(value))
    } catch (err) {
      // A sign-in that is lost at the next start is worse than one in a file, where all of them were until now.
      console.warn(`[kept] ${name} goes into its file:`, why(err))
      await files.write(`${name}.json`, value)
    }
  }
  const remove = async (name: Secret): Promise<void> => {
    await files.remove(`${name}.json`)
    await kept()?.remove({ name }).catch((err) => console.warn(`[kept] could not remove ${name}:`, why(err)))
  }
  return {
    read: <T>(name: Secret) => inTurn(name, () => read(name)) as Promise<T | null>,
    write: (name: Secret, value: unknown) => inTurn(name, () => write(name, value)),
    remove: (name: Secret) => inTurn(name, () => remove(name)),
  }
}

const secrets = secretsOf(() => (here() ? Kept : null), { read: (n) => readText(n), write: (n, v) => writeJson(n, v), remove: (n) => removeFile(n) }, (ms) => new Promise((done) => setTimeout(done, ms)), android)
export const readSecret = secrets.read
export const writeSecret = secrets.write
export const removeSecret = secrets.remove

/** Changes come in runs: what the widgets show is written once they rest. */
const REST_MS = 1_500

/**
 * Writes what the widgets go by: `soon` after a change, `now` as Mayorly leaves the front, and only what is another.
 * `moved` is another whenever somebody else may have written there meanwhile.
 */
export function widgetWriter(file: () => string, moved: () => string, write: (json: string) => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | null = null
  let written = ''
  const now = async () => {
    if (timer) clearTimeout(timer)
    timer = null
    const json = file()
    const is = `${moved()} ${json}`
    if (is === written) return
    written = is
    try {
      await write(json)
    } catch (err) {
      written = ''
      console.warn('[widgets]', err instanceof Error ? err.message : String(err))
    }
  }
  return { now, soon: () => void (timer ??= setTimeout(() => void now(), REST_MS)) }
}

/** What a widget was tapped for. */
export type Opened = { to: 'desk' | 'capture' } | { to: 'task'; id: string }
/** Out of the address it opens Mayorly with (HomeWidgets.swift). Null: none of ours. */
export function openedBy(url: string): Opened | null {
  const m = /^mayorly:\/\/(desk|capture|task)(?:\/([^/?#]+))?/i.exec(url)
  const to = m?.[1]?.toLowerCase()
  if (to === 'desk' || to === 'capture') return { to }
  if (to !== 'task' || !m?.[2]) return null
  try {
    return { to, id: decodeURIComponent(m[2]) }
  } catch {
    return null
  }
}

/** App says how something is opened (ui/App.tsx); what is asked before it is up waits. */
let opens: ((o: Opened) => void) | null = null
let asked: Opened | null = null
export const onOpened = (f: (o: Opened) => void): (() => void) => {
  opens = f
  if (asked) f(asked)
  asked = null
  return () => void (opens = null)
}
export const opened = (o: Opened) => (opens ? opens(o) : void (asked = o))

/** The widgets kept up to date, and heard when one is tapped. */
export function startWidgets(engine: PhoneEngine): void {
  if (!here() || engine.scratch) return
  // Behind a locked screen the server may have moved the desk, and the native part changed the widgets then (SiriDesk.swift).
  // So it may have while this page was closed (pocket.ts).
  let again = 0
  const moved = () => `${engine.state.pushes?.siri ?? ''} ${again}`
  const w = widgetWriter(() => JSON.stringify(widgetsOf(engine.state, Date.now(), engine.deviceId)), moved, (json) => Kept.widgets({ json }))
  engine.on(() => w.soon())
  onAgain(() => {
    again += 1
    void w.now()
  })
  document.addEventListener('visibilitychange', () => (document.visibilityState === 'hidden' ? void w.now() : w.soon()))
  void w.now()
  if (android) return // One listener gets the launch intent on Android (links.ts).
  // iOS holds the address back until somebody listens, so one that started Mayorly is heard too.
  void CapApp.addListener('appUrlOpen', ({ url }) => {
    const o = openedBy(url)
    if (o) opened(o)
  })
}
