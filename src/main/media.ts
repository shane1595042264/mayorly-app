import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import { AGENT_DIR } from './agents'
import { helpers } from './helpers'
import { log } from './log'
import SCRIPT from './media.ps1?raw'
import LINUX from './media-linux.sh?raw'

// The video you watch waits for an eye break (MAYOR-115), whatever plays it: a page in any browser, or a player. The
// system itself tells it to pause, as its media keys would, so no extension is needed. On a Mac a helper sends the word
// (busy.swift --media), which is also how Mayorly knows that what plays is a video; on Windows one hidden PowerShell
// (media.ps1). Only what it paused goes on again, and only if nobody has touched it since. It lives from shortly before
// a break to its end, and when Mayorly goes in the middle of one, its stdin ends and it lets the video go on by itself.
// A YouTube page with Mayorly's extension hears of the break as well (restline.ts): paused twice is paused.

export interface Media {
  /** A break is near: the helper starts, which takes Windows a few seconds. */
  warm(): void
  /** The screen went black: what plays waits. */
  on(): void
  /** The break is over and the sound is back: it goes on. */
  off(): void
  /** No break is near any more. */
  cool(): void
}

const macBin = () => (app.isPackaged ? join(process.resourcesPath, 'busy') : join(app.getAppPath(), 'build', 'mac', 'busy'))
const WINDOWS_SCRIPT = join(AGENT_DIR, 'media.ps1')

/** The helper of this system, or null when this build has none. */
export function startMedia(): ChildProcess | null {
  if (process.platform === 'linux') return spawn('/bin/sh', ['-c', LINUX], { detached: true, stdio: ['pipe', 'pipe', 'pipe'] })
  if (process.platform === 'darwin') return existsSync(macBin()) ? spawn(macBin(), ['--media', '--parent', String(process.pid)], { stdio: ['pipe', 'pipe', 'pipe'] }) : null
  if (process.platform !== 'win32') return null
  const text = SCRIPT.replace(/\r?\n/g, '\r\n')
  if (!existsSync(WINDOWS_SCRIPT) || readFileSync(WINDOWS_SCRIPT, 'utf8') !== text) writeFileSync(WINDOWS_SCRIPT, text)
  return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-InputFormat', 'None', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', WINDOWS_SCRIPT], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true })
}

export function pauser(spawnHelper: () => ChildProcess | null = startMedia): Media {
  let helper: ChildProcess | null = null
  /** The break has it paused, or has asked for it. */
  let asked = false
  /** One that cannot run will not run better a second later: tried again with the next break. */
  let failed = false
  const at = helpers.known('media', () => {
    failed = false
    at.rests()
  })

  const run = () => {
    if (helper || failed) return helper
    let c: ChildProcess | null = null
    try {
      c = spawnHelper()
    } catch (err) {
      const why = err instanceof Error ? err.message : String(err)
      log.warn('[eyes]', `what pauses a video cannot run: ${why}`)
      at.over(why)
    }
    if (!c) {
      failed = true
      return null
    }
    helper = c
    at.runs()
    let errors = ''
    c.stdin!.on('error', () => {})
    c.stderr!.on('data', (d: Buffer) => (errors = (errors + d.toString()).slice(-400)))
    createInterface({ input: c.stdout! }).on('line', (line) => {
      let says: { paused?: unknown; played?: unknown }
      try {
        says = JSON.parse(line)
      } catch {
        return
      }
      // The app's name and no more.
      if (typeof says.paused === 'string') log.info('[eyes]', `a video waits for the break: ${says.paused.slice(0, 80)}`)
      if (says.played === true) log.info('[eyes]', 'the video goes on')
    })
    let over = false
    const gone = (how: string) => {
      if (over) return
      over = true
      // Told to go, or not: only the one that is in use says why it went.
      if (helper !== c) return
      helper = null
      failed = true
      at.over(how)
      log.warn('[eyes]', `what pauses a video is gone: ${how}${errors.trim() ? `: ${errors.trim().replace(/\s+/g, ' ')}` : ''}`)
    }
    c.on('error', (err) => gone(err.message))
    c.on('exit', (code, signal) => gone(`it stopped (${code ?? signal})`))
    return c
  }
  /** The end of its stdin lets go of what it holds, and then of itself. */
  const go = () => {
    const c = helper
    helper = null
    if (c) at.rests()
    c?.stdin!.end()
  }
  return {
    warm: () => void run(),
    on() {
      if (asked) return
      asked = true
      run()?.stdin!.write('pause\n')
    },
    off() {
      if (asked) go()
      asked = false
      failed = false
    },
    cool() {
      if (asked) return
      go()
      failed = false
    },
  }
}
