import { execFile, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { onLinuxPath } from './linux'
import { shell } from 'electron'

/**
 * Opens a page in Chrome, where the Mayorly extension goes, whatever the default browser is; in the
 * default browser on a computer without Chrome. Says which it was.
 */
export function openInChrome(url: string): Promise<'chrome' | 'default'> {
  const fallback = async () => {
    await shell.openExternal(url)
    return 'default' as const
  }
  if (process.platform === 'darwin') {
    return new Promise((done, fail) => {
      execFile('/usr/bin/open', ['-b', 'com.google.Chrome', url], (err) => (err ? fallback().then(done, fail) : done('chrome')))
    })
  }
  const exe = process.platform === 'win32' ? chromeExe() : onLinuxPath('google-chrome') ?? onLinuxPath('google-chrome-stable') ?? onLinuxPath('chromium') ?? onLinuxPath('chromium-browser')
  if (!exe) return fallback()
  return new Promise((done, fail) => {
    const c = spawn(exe, [url], { detached: true, stdio: 'ignore' })
    c.once('error', () => fallback().then(done, fail))
    c.once('spawn', () => {
      c.unref()
      done('chrome')
    })
  })
}

/** Where Chrome's setup puts it on Windows: for everyone, or for this user alone. */
function chromeExe(): string | null {
  for (const root of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA]) {
    if (!root) continue
    const exe = join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')
    if (existsSync(exe)) return exe
  }
  return null
}
