import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
import { log } from './log'
import SCRIPT from './speak.ps1?raw'

// The voice Mayorly asks its questions with (MAYOR-88): the computer's own, made on it, with nothing sent anywhere. It
// comes as sound and is not played here: the microphone's page plays it, which has to know every sample of it to take it
// out of what it hears (renderer/src/mic/talk.ts). A small helper makes it, kept running while voice listens: the first
// words of a voice take a second, the next ones a moment. speak.swift on a Mac (built into the app's Resources by
// scripts/mac-watch.mjs), one hidden PowerShell on Windows (speak.ps1, written beside the AI watcher in ~/.mayorly).

/** Something said, as sound. */
export interface Piece { rate: number; sound: Int16Array }

export interface Speaker {
  /** Whether it may have to say something: the helper runs meanwhile. */
  ready(on: boolean): void
  /** This as sound; null when it cannot be had. */
  say(text: string): Promise<Piece | null>
  /** The voice it is said in, and whether that is one of the plain ones a computer comes with; null until known. */
  voice(): { name: string; plain: boolean } | null
}

/** What one asks first, as good as always: had before anybody waits for it, and the voice is awake then. */
export const FIRST = 'Which one?'
/** The same tasks are asked about again and again. */
const KEPT = 40
/** A voice's first words on a busy computer took four seconds. */
const LATE_MS = 6_000
const FALLS = 3

const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'speak') : join(app.getAppPath(), 'build', 'mac', 'speak'))
const WINDOWS_SCRIPT = join(AGENT_DIR, 'speak.ps1')

/** The helper for this system, or null when this build has none. It is gone when its stdin is closed. */
function start(): ChildProcess | null {
  if (process.platform === 'darwin') return existsSync(macBin()) ? spawn(macBin(), [], { stdio: ['pipe', 'pipe', 'pipe'] }) : null
  if (process.platform !== 'win32') return null
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(WINDOWS_SCRIPT) || readFileSync(WINDOWS_SCRIPT, 'utf8') !== text) writeFileSync(WINDOWS_SCRIPT, text)
  // -InputFormat None: or PowerShell reads its input itself, and takes every other line from the script.
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', WINDOWS_SCRIPT], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
}

/** The sound in a WAV file, one channel of 16 bits; null when it holds something else. */
export function fromWav(b: Buffer): Piece | null {
  if (b.length < 12 || b.toString('latin1', 0, 4) !== 'RIFF') return null
  let rate = 0
  for (let at = 12; at + 8 <= b.length;) {
    const [id, n] = [b.toString('latin1', at, at + 4), b.readUInt32LE(at + 4)]
    if (id === 'fmt ') {
      if (b.readUInt16LE(at + 8) !== 1 || b.readUInt16LE(at + 10) !== 1 || b.readUInt16LE(at + 22) !== 16) return null
      rate = b.readUInt32LE(at + 12)
    }
    if (id === 'data') return rate ? { rate, sound: pcm(b.subarray(at + 8, Math.min(b.length, at + 8 + n))) } : null
    at += 8 + n + (n % 2)
  }
  return null
}
const pcm = (b: Buffer): Int16Array => Int16Array.from({ length: b.length >> 1 }, (_, i) => b.readInt16LE(i * 2))

/** One line of the helper's: the voice it has, or what it made of something. */
type Line = { voice?: string; plain?: boolean; id?: number; rate?: number; sound?: string; wav?: string; error?: string }

export function speaker(spawnHelper: () => ChildProcess | null = start, lateMs = LATE_MS): Speaker {
  let helper: ChildProcess | null = null
  let wanted = false
  let falls = 0
  /** Since when it has been asked and has not said a thing. */
  let mute: number | null = null
  let ids = 0
  const at = helpers.known('talk', () => {
    falls = 0
    if (wanted) run()
    else at.rests()
  })
  let voice: { name: string; plain: boolean } | null = null
  const waiting = new Map<number, (p: Piece | null) => void>()
  const kept = new Map<string, Promise<Piece | null>>()

  function heard(line: string) {
    let m: Line
    try {
      m = JSON.parse(line)
    } catch {
      return
    }
    if (m.voice !== undefined) {
      if (voice && voice.name !== m.voice) kept.clear()
      if (voice?.name !== m.voice) log.info('[voice]', `speaks with ${m.plain ? 'the voice this computer came with' : 'a better voice than this computer came with'}`)
      voice = { name: m.voice, plain: m.plain === true }
    }
    if (m.id === undefined) return
    if (m.error) log.warn('[voice]', `its own voice failed: ${m.error.replace(/\s+/g, ' ').slice(0, 200)}`)
    const p = m.wav ? fromWav(Buffer.from(m.wav, 'base64')) : m.sound && m.rate ? { rate: m.rate, sound: pcm(Buffer.from(m.sound, 'base64')) } : null
    mute = null
    if (p) falls = 0
    waiting.get(m.id)?.(p)
  }
  function run() {
    if (helper || falls >= FALLS) return
    let h: ChildProcess | null = null
    try {
      h = spawnHelper()
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      log.warn('[voice]', `its own voice cannot run: ${why}`)
      at.over(why)
    }
    if (!h) return void (falls = FALLS)
    helper = h
    at.runs()
    mute = null
    let errors = ''
    h.stdin!.on('error', () => {})
    h.stderr!.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-400)))
    createInterface({ input: h.stdout! }).on('line', (line) => helper === h && heard(line))
    const gone = (how: string) => {
      if (helper !== h) return
      helper = null
      falls++
      at[falls >= FALLS ? 'over' : 'falls'](how)
      log.warn('[voice]', `its own voice is gone: ${how}${errors.trim() ? `, ${errors.trim().replace(/\s+/g, ' ')}` : ''}`)
      for (const done of [...waiting.values()]) done(null)
    }
    h.on('error', (err) => gone(err.message))
    h.on('exit', (code, signal) => gone(`it stopped (${code ?? signal})`))
    // Made anew: it wakes the voice, which only then is quick.
    kept.delete(FIRST)
    void say(FIRST)
  }
  function ask(text: string): Promise<Piece | null> {
    run()
    if (!helper) return Promise.resolve(null)
    const id = ++ids
    // Nothing but ASCII: a PowerShell reads its input in whatever code page the computer has.
    const line = JSON.stringify({ id, text }).replace(/[^\x20-\x7e]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)
    return new Promise((yes) => {
      const done = (p: Piece | null) => {
        clearTimeout(late)
        waiting.delete(id)
        yes(p)
      }
      const late = setTimeout(() => {
        done(null)
        // Nothing for twice as long as anything may take: it hangs. Another is started for the next words, as after a fall.
        if (mute !== null && Date.now() - mute >= 2 * lateMs) helper?.kill()
      }, lateMs)
      waiting.set(id, done)
      mute ??= Date.now()
      helper!.stdin!.write(`${line}\n`)
    })
  }
  function say(text: string): Promise<Piece | null> {
    const had = kept.get(text)
    kept.delete(text)
    const made = had ?? ask(text).then((p) => {
      // What failed is tried again the next time.
      if (!p) kept.delete(text)
      return p
    })
    kept.set(text, made)
    if (kept.size > KEPT) kept.delete(kept.keys().next().value!)
    return made
  }

  return {
    ready(on) {
      if (on === wanted) return
      wanted = on
      if (on) return run()
      // One that was given up is not well for being needed no longer.
      if (falls < FALLS) at.rests()
      falls = 0
      const h = helper
      helper = null
      for (const done of [...waiting.values()]) done(null)
      h?.stdin!.end()
    },
    say,
    voice: () => voice,
  }
}
