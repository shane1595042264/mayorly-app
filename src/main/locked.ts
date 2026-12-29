import { execFile } from 'node:child_process'
import { powerMonitor } from 'electron'

/**
 * Whether the screen is locked as Mayorly starts: an agent ships a build at night, an update installs itself. The
 * system tells an app only when that changes. Null when nothing says.
 */
export function lockedNow(): Promise<boolean | null> {
  // Windows says it to whoever asks; Electron on a Mac knows only what it was told, but the console's state has it.
  if (process.platform === 'win32') return Promise.resolve(powerMonitor.getSystemIdleState(60) === 'locked')
  if (process.platform === 'linux') return new Promise((done) => {
    execFile('loginctl', ['show-session', process.env.XDG_SESSION_ID || 'auto', '-p', 'LockedHint', '--value'], { timeout: 2500 },
      (err, out) => done(err ? null : loginLocked(out)))
  })
  if (process.platform !== 'darwin') return Promise.resolve(null)
  return new Promise((done) => {
    execFile('/usr/sbin/ioreg', ['-n', 'Root', '-d1', '-a'], { timeout: 5000 }, (err, out) => done(err ? null : consoleLocked(out)))
  })
}

/** Read off ioreg's property list. */
export function consoleLocked(plist: string): boolean | null {
  const says = /<key>IOConsoleLocked<\/key>\s*<(true|false)\/>/.exec(plist)
  return says && says[1] === 'true'
}

export function loginLocked(value: string): boolean | null {
  return value.trim() === 'yes' ? true : value.trim() === 'no' ? false : null
}

/** Linux has no Electron lock events. Never count a failed read as an unlock. */
export function watchLock(changed: (locked: boolean) => void, read = lockedNow): () => void {
  let last: boolean | null = null
  let stopped = false
  let timer: NodeJS.Timeout
  const poll = async () => {
    const locked = await read()
    if (stopped) return
    if (locked !== null && locked !== last) {
      last = locked
      changed(locked)
    }
    timer = setTimeout(poll, locked === null ? 30_000 : 3000)
  }
  void poll()
  return () => {
    stopped = true
    clearTimeout(timer)
  }
}
