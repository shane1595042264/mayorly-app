// A crash report: what of an error may leave the device it happened on. Pure, and the same on every platform.
//
// An error says more than where it was. Its message quotes what it choked on, which may be a task's name, and a path
// has the person's name in it. So a report is made of what is code and of nothing else: the kind of error, and of the
// stack only the frames, each by the function's name, the file's last name and the line. The version, the commit and
// the system say which code that was. The server (server/src/crash.ts) reads what it is sent with the same frame reader
// and throws the rest away once more.

export type CrashPlatform = 'mac' | 'windows' | 'linux' | 'ios' | 'android' | 'web'

export interface CrashReport {
  version: string
  commit: string
  platform: CrashPlatform
  /** The kind: `TypeError`, `RenderProcessGone`. One word. */
  name: string
  /** A frame a line, as Chromium writes them. '' where the system itself ended it and there is none. */
  stack: string
}

/** What a device answered to sending them: asked at the next one, every one goes, none does. */
export type CrashConsent = 'ask' | 'always' | 'never'

/** What became of one that was handed over: it goes out, it waits for a yes or for the network, or nothing is sent from here. */
export type CrashWord = 'sent' | 'waits' | 'off'

export const FRAMES_MOST = 30
/** Of an error that says which parts of the screen it was in as well, so many frames are its own. */
const OWN_FRAMES = 20

const PART = String.raw`(?:<anonymous>|[A-Za-z_$#][\w$#]*)`
/** A function as code names it: `Engine.run`, `new Store`, `async Object.<anonymous>`. Never a phrase. */
const FUNCTION = new RegExp(`^(?:async )?(?:new )?${PART}(?:\\.${PART}){0,5}$`)
/** WebKit's names for what runs in no function. */
const NO_FUNCTION = /^(?:|(?:global|module|eval) code)$/
const FILE = /^[\w.@+-]{1,80}\.(?:[cm]?js|jsx|tsx?|html)$/
/** Node's own files are named without an ending: `node:internal/process/task_queues`. */
const NODE = /^node:[\w/]{1,80}$/

/** `file:///Users/pat/x/out/main/index.js:12:34` as `index.js:12:34`; null for what is no place in a file. */
function placeOf(where: string): string | null {
  if (where === '<anonymous>' || where === '[native code]' || where === 'native') return 'native'
  const m = /^(.*?):(\d{1,9})(?::(\d{1,9}))?$/.exec(where.trim())
  if (!m) return null
  const file = NODE.test(m[1]) ? m[1] : m[1].split(/[?#]/)[0].split(/[\\/]/).pop() ?? ''
  return FILE.test(file) || NODE.test(file) ? `${file}:${m[2]}${m[3] ? `:${m[3]}` : ''}` : null
}

/** One line of a stack, as Chromium and Node write it or as WebKit does, cut to what is code. Null for any other line: a message, above all. */
export function readFrame(line: string): { fn: string | null; place: string } | null {
  const text = line.trim().slice(0, 1_000)
  const v8 = /^at (?:(.*?) \((.*)\)|(.*))$/.exec(text)
  const webkit = v8 ? null : /^([^@]*)@(.*)$/.exec(text)
  const where = v8 ? v8[2] ?? v8[3] : webkit?.[2]
  const place = where === undefined ? null : placeOf(where)
  if (!place) return null
  // `Object.save [as onClick]`: the first of the two is what the code calls it.
  const name = (v8 ? v8[1] ?? '' : webkit![1]).replace(/ \[as .*\]$/, '')
  if (FUNCTION.test(name)) return { fn: name.slice(0, 120), place }
  // An address in a message has an @ too: in WebKit's lines what stands before it is a name, or it is no frame.
  return v8 || NO_FUNCTION.test(name) ? { fn: null, place } : null
}

/**
 * A stack with its message taken off. Chromium puts the message before the frames, and one of several lines may have
 * one that reads like a frame.
 */
function without(message: string, stack: string): string {
  const head = /^[\w$.]{1,80}(?: \[\w{1,60}\])?: /.exec(stack)?.[0]
  return head && message && stack.startsWith(message, head.length) ? stack.slice(head.length + message.length) : stack
}

const framesOf = (stack: string, most: number) =>
  stack.split('\n').map(readFrame).filter((f) => f !== null).slice(0, most).map((f) => (f.fn ? `at ${f.fn} (${f.place})` : `at ${f.place}`))

/** One word that ends no sentence. */
const KIND = /^[A-Z][A-Za-z0-9]{0,59}$/
/** What a system says went wrong, as Node names it: ENOSPC, EACCES. A plain Error is all such a one is called. */
const CODE = /^E[A-Z0-9]{2,20}$/

/** Whatever was thrown, read without trusting it: any of these may be missing, or throw itself. */
function said(of: unknown, key: 'name' | 'message' | 'stack' | 'code'): string {
  try {
    const v = (of as Record<string, unknown> | null | undefined)?.[key]
    return typeof v === 'string' ? v : ''
  } catch {
    return ''
  }
}

function kindOf(error: unknown): string {
  const [name, code] = [said(error, 'name'), said(error, 'code')]
  if (name === 'Error' && CODE.test(code)) return code
  return KIND.test(name) ? name : 'Error'
}

export interface Build { version: string; commit: string }

/**
 * An error as a report. `within`: the parts of the screen it was in, as React writes them, which look like frames and
 * are read as ones.
 */
export function crashReport(error: unknown, build: Build, platform: CrashPlatform, within = ''): CrashReport {
  const own = framesOf(without(said(error, 'message'), said(error, 'stack')), within ? OWN_FRAMES : FRAMES_MOST)
  return { version: build.version, commit: build.commit, platform, name: kindOf(error), stack: [...own, ...framesOf(within, FRAMES_MOST - own.length)].join('\n') }
}

/** One that no error was thrown for: a page or a helper the system ended, or one that hangs. `what` is the kind, `where` a name out of our own code. */
export function goneReport(what: string, where: string, build: Build, platform: CrashPlatform): CrashReport {
  return crashReport({ name: what, stack: `at ${where} (index.html:1)` }, build, platform)
}

const PLATFORMS: readonly string[] = ['mac', 'windows', 'linux', 'ios', 'android', 'web']

/** A report as it came from somewhere else, a page or a file: made again out of what it holds, or null when it is none. */
export function readReport(raw: unknown): CrashReport | null {
  const r = raw as Partial<Record<keyof CrashReport, unknown>> | null
  if (!r || typeof r !== 'object') return null
  const { version, commit, platform, name, stack } = r
  if (typeof version !== 'string' || !/^\d{1,5}(\.\d{1,7}){1,3}$/.test(version)) return null
  if (typeof platform !== 'string' || !PLATFORMS.includes(platform)) return null
  return {
    version,
    commit: typeof commit === 'string' && /^[0-9a-f]{7,40}\+?$/i.test(commit) ? commit : '',
    platform: platform as CrashPlatform,
    name: typeof name === 'string' && KIND.test(name) ? name : 'Error',
    stack: framesOf(typeof stack === 'string' ? stack : '', FRAMES_MOST).join('\n'),
  }
}

/** The same crash again: the same kind in the same place of the same version, however the app came there. */
export const sameCrash = (a: CrashReport, b: CrashReport): boolean => a.version === b.version && a.name === b.name && top(a) === top(b)
const top = (r: CrashReport) => r.stack.split('\n').slice(0, 5).join('\n')

const SYSTEMS: Record<CrashPlatform, string> = { mac: 'macOS', windows: 'Windows', linux: 'Linux', ios: 'iPhone', android: 'Android', web: 'a browser' }

/** All a report holds, to be read by the person it came from, or copied: what they see is what goes out. */
export function crashText(r: CrashReport): string {
  return [`Mayorly ${r.version}${r.commit ? ` (${r.commit})` : ''}, ${SYSTEMS[r.platform]}`, r.name, ...(r.stack ? r.stack.split('\n').map((l) => `  ${l}`) : ['  no place in the code'])].join('\n')
}
