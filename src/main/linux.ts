import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { desktopEntry } from '../shared/linux'
import { log } from './log'

export function onLinuxPath(name: string, path = process.env.PATH ?? ''): string | null {
  for (const dir of path.split(':').filter(isAbsolute)) {
    const file = join(dir, name)
    try {
      accessSync(file, constants.X_OK)
      if (statSync(file).isFile()) return file
    } catch {
      // Try the next directory.
    }
  }
  return null
}

const entry = 'app.mayorly.desktop'
const loginDir = () => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'autostart')
const dataDir = () => process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share')

function put(dir: string, text: string) {
  const file = join(dir, entry)
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return
  mkdirSync(dir, { recursive: true })
  writeFileSync(file, text)
}

export function linuxLogin(on: boolean) {
  const dir = loginDir()
  try {
    if (on) put(dir, desktopEntry(process.env.APPIMAGE || process.execPath))
    else rmSync(join(dir, entry), { force: true })
  } catch (err) {
    log.warn('[login]', err)
  }
}

/** The image is mounted somewhere different each time. Only the outer file lasts. */
export function installImageEntry() {
  const image = process.env.APPIMAGE
  if (!image || existsSync(join('/usr/share/applications', entry))) return
  const data = dataDir()
  try {
    const icons = join(data, 'icons', 'hicolor', '512x512', 'apps')
    mkdirSync(icons, { recursive: true })
    copyFileSync(join(process.resourcesPath, 'mayorly.png'), join(icons, 'mayorly.png'))
    put(join(data, 'applications'), desktopEntry(image, false))
  } catch (err) {
    log.warn('[desktop]', err)
  }
}

/** An update on quit can rename the image without starting it again. Only change entries we wrote. */
export function imageMoved(next: string) {
  const old = process.env.APPIMAGE
  if (!old) return
  for (const login of [true, false]) {
    const dir = login ? loginDir() : join(dataDir(), 'applications')
    const file = join(dir, entry)
    try {
      if (existsSync(file) && readFileSync(file, 'utf8') === desktopEntry(old, login)) put(dir, desktopEntry(next, login))
    } catch (err) {
      log.warn('[desktop]', err)
    }
  }
}
