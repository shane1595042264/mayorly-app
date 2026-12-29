import { spawn, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
import { log } from './log'
import SCRIPT from './mute.ps1?raw'
import LINUX from './mute-linux.sh?raw'

// The computer's sound, off while an eye break in force mode has the screen black (eyes.ts, MAYOR-90). A small helper
// holds it and not Mayorly, so that it comes back whatever happens: mute.swift on a Mac (built into the app's Resources
// by scripts/mac-watch.mjs), one hidden PowerShell on Windows (mute.ps1, written beside the AI watcher in ~/.mayorly).
// When Mayorly quits or falls over the helper's stdin ends, and it gives the sound back by itself. What is off by it
// stands in a file beside the save, which the helper keeps. While there is one something waits to be given back: both
// were cut off, as when the power goes, or headphones were put away in the middle of a break and are muted in there.

export interface Mute {
  /** A break is near: the helper starts, which takes Windows a few seconds. */
  warm(): void
  on(): void
  /** Gives back what is held. `then`: when the sound is back, or a moment later whatever became of it; at once where nothing was asked for. */
  off(then?: () => void): void
  /** The last break found no way to silence the output in use. */
  cannot(): boolean
}

/** The sound is back within a few ms; the end of a break waits no longer than this for it. */
const BACK_MS = 400
/** One that has said nothing for so long hangs. A first start on Windows, which builds it, is given its time. */
const HUNG_MS = process.platform === 'win32' ? 15_000 : 3000

const SAID: Record<string, string> = {
  muted: 'the sound is off meanwhile',
  before: 'the sound was off already',
  cannot: 'the sound stays on: this output has no mute',
  back: 'the sound is back',
  theirs: 'the sound was changed meanwhile, and stays so',
  away: 'an output that is off is not there to be given back; it is as soon as it can be',
}

const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'mute') : join(app.getAppPath(), 'build', 'mac', 'mute'))
const WINDOWS_SCRIPT = join(AGENT_DIR, 'mute.ps1')

/** How the helper for this system is started, or null when this build has none. */
export function helperOf(note: string, parent = process.pid): [string, string[], SpawnOptions] | null {
  if (process.platform === 'linux') return ['/bin/sh', ['-c', LINUX, 'mayorly-mute', note], { detached: true }]
  if (process.platform === 'darwin') return existsSync(macBin()) ? [macBin(), [note], {}] : null
  if (process.platform !== 'win32') return null
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(WINDOWS_SCRIPT) || readFileSync(WINDOWS_SCRIPT, 'utf8') !== text) writeFileSync(WINDOWS_SCRIPT, text)
  // Through cmd, or it would be gone with Mayorly and the sound stay off: what Node starts is in a job that Windows ends
  // together with it, and what that one starts is in none.
  const line = `powershell.exe -NoProfile -NonInteractive -InputFormat None -ExecutionPolicy Bypass -WindowStyle Hidden -File "${WINDOWS_SCRIPT}" "${note}" ${parent}`
  return [line, [], { shell: true, windowsHide: true }]
}

function start(note: string): ChildProcess | null {
  const how = helperOf(note)
  return how && spawn(how[0], how[1], { ...how[2], stdio: ['pipe', 'pipe', 'pipe'] })
}

interface Helper {
  proc: ChildProcess
  /** What waits for the sound to be back. */
  back: () => void
  /** It has said what became of the last off. */
  spoke: boolean
}

/** `note`: the file that says what is off. */
export function muter(note: string, spawnHelper: () => ChildProcess | null = () => start(note), hungMs = HUNG_MS): Mute {
  let helper: Helper | null = null
  let tries = 0
  let falls = 0
  /** The sound was asked off, and not back yet. */
  let asked = false
  let cannot = false
  const at = helpers.known('mute', () => {
    tries = falls = 0
    // Something is off yet: it gives that back as it starts. Otherwise the next break has it start.
    if (left()) helper ??= run()
    if (!helper) at.rests()
  })

  const left = () => existsSync(note)
  /** The helper goes once nothing is off by it. */
  const rest = () => {
    if (!helper || asked || left()) return
    helper.proc.stdin!.end()
    helper = null
    at.rests()
  }

  function run(): Helper | null {
    let proc: ChildProcess | null = null
    try {
      proc = spawnHelper()
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      log.warn('[eyes]', `the sound's helper cannot run: ${why}`)
      at.over(why)
    }
    if (!proc) return null
    at.runs()
    const h: Helper = { proc, back: () => {}, spoke: true }
    let errors = ''
    proc.stdin!.on('error', () => {})
    proc.stderr!.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-400)))
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      let says: { on?: string; off?: string }
      try {
        says = JSON.parse(line)
      } catch {
        return
      }
      const said = SAID[says.on ?? says.off ?? '']
      if (said) log.info('[eyes]', said)
      if (says.on) cannot = says.on === 'cannot'
      if (!says.off) return
      h.spoke = true
      h.back()
      if (helper === h) rest()
    })
    let over = false
    const gone = (how: string) => {
      if (over) return
      over = true
      if (errors.trim()) log.warn('[eyes]', `the sound's helper: ${errors.trim().replace(/\s+/g, ' ')}`)
      if (helper === h) {
        helper = null
        log.warn('[eyes]', `the sound's helper is gone: ${how}`)
        at[tries >= 3 || (left() && falls >= 3) ? 'over' : 'falls'](how)
        // With something still off: another gives it back. What three cannot, the next break or launch does.
        if (left() && falls < 3) setTimeout(() => (helper ??= run()), 5000 * falls++)
      }
      h.back()
    }
    // One that cannot be started says so here, and never exits.
    proc.on('error', (err) => gone(err.message))
    proc.on('exit', (code, signal) => gone(`it stopped (${code ?? signal})`))
    return h
  }
  if (left()) helper = run()

  /** Not again and again where it cannot run. */
  const ready = () => {
    if (!helper && tries < 3) {
      tries++
      helper = run()
    }
    return helper
  }
  return {
    warm: () => void ready(),
    on() {
      if (asked) return
      // Until it says otherwise: one that falls over before it answers has turned nothing off.
      cannot = true
      const h = ready()
      if (!h) return
      asked = true
      h.proc.stdin!.write('on\n')
    },
    off(then = () => {}) {
      const [h, was] = [helper, asked]
      asked = false
      tries = 0
      // Said every second while no break is on: only the end of one lets it try as often again.
      if (was) falls = 0
      if (!h || !was) {
        rest()
        return then()
      }
      let told = false
      const back = () => {
        if (told) return
        told = true
        clearTimeout(late)
        then()
      }
      const late = setTimeout(back, BACK_MS)
      h.back = back
      h.spoke = false
      h.proc.stdin!.write('off\n')
      setTimeout(() => {
        if (h.spoke || helper !== h) return
        log.warn('[eyes]', "the sound's helper does not answer; another is started")
        h.proc.kill('SIGKILL')
      }, hungMs)
    },
    cannot: () => cannot,
  }
}
