import { android } from './android'
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'

// What the phone keeps on disk: JSON files in the app's Library folder (backed up with the
// phone, never shown to the person). The same calls work in a browser for development, where
// Capacitor keeps them in IndexedDB. A write goes to a temporary file first and is then renamed
// over the old one, so a crash mid-write never leaves half a save.

const DIR = Directory.Library
const ROOT = 'mayorly'

export { android }
export const native = Capacitor.isNativePlatform()
export const platformName = Capacitor.getPlatform() // 'ios', 'android' or 'web'
export const API_URL: string = __API_URL__
/** Mayorly in a browser, served by the API itself (web.ts), rather than in the iPhone's app or its preview. */
export const web: boolean = typeof __WEB__ !== 'undefined' && __WEB__
/** What a sentence calls the thing in front of you. */
export const thisDevice = web ? 'this browser' : android ? 'this phone' : 'this iPhone'
export const onThisDevice = web ? 'in this browser' : `on ${thisDevice}`

/** A name may have a folder in front of it: `copies/day-2026-12-28.json`. */
const folderOf = (name: string) => name.slice(0, name.lastIndexOf('/') + 1)
const fileOf = (name: string) => name.slice(name.lastIndexOf('/') + 1)

/** What is in a file, null only when there is no such file: one that is there and could not be read throws. */
export async function readText(name: string): Promise<string | null> {
  try {
    const r = await Filesystem.readFile({ path: `${ROOT}/${name}`, directory: DIR, encoding: Encoding.UTF8 })
    return typeof r.data === 'string' ? r.data : await r.data.text()
  } catch (err) {
    // What iOS says of a missing file comes in the phone's language and from several places, so the folder is asked.
    await Filesystem.mkdir({ path: ROOT, directory: DIR, recursive: true }).catch(() => {})
    const there = (await listFiles(folderOf(name)).catch((e) => { if (folderOf(name)) return []; throw e })).some((f) => f.name === fileOf(name))
    if (!there) return null
    throw err
  }
}

/** The same as JSON, for what may be lost: null too when it could not be read. The save goes by savefile.ts. */
export async function readJson<T>(name: string): Promise<T | null> {
  try {
    return JSON.parse((await readText(name)) ?? 'null') as T | null
  } catch {
    return null
  }
}

export async function writeJson(name: string, value: unknown): Promise<void> {
  const data = JSON.stringify(value)
  const tmp = `${ROOT}/${folderOf(name)}.${fileOf(name)}.tmp`
  await Filesystem.writeFile({ path: tmp, data, directory: DIR, encoding: Encoding.UTF8, recursive: true })
  await Filesystem.rename({ from: tmp, to: `${ROOT}/${name}`, directory: DIR, toDirectory: DIR })
}

/** The files of a folder of ours, '' for all of them, with when each was written. Throws when it is not there. */
export async function listFiles(folder: string): Promise<{ name: string; at: number }[]> {
  const { files } = await Filesystem.readdir({ path: `${ROOT}/${folder}`.replace(/\/$/, ''), directory: DIR })
  return files.filter((f) => f.type === 'file').map((f) => ({ name: f.name, at: f.mtime }))
}

export const copyFile = async (from: string, to: string): Promise<void> => void (await Filesystem.copy({ from: `${ROOT}/${from}`, to: `${ROOT}/${to}`, directory: DIR, toDirectory: DIR }))
export const renameFile = (from: string, to: string): Promise<void> => Filesystem.rename({ from: `${ROOT}/${from}`, to: `${ROOT}/${to}`, directory: DIR, toDirectory: DIR })

export async function removeFile(name: string): Promise<void> {
  await Filesystem.deleteFile({ path: `${ROOT}/${name}`, directory: DIR }).catch(() => {})
}

/**
 * A 106-bit hash of a string: two cyrb53 runs with different seeds. Only ever compared on this
 * phone (has the state changed since it last matched the server), so it need not match the
 * desktop's sha1, and it is synchronous, which crypto.subtle is not.
 */
export function hash(text: string): string {
  const run = (seed: number) => {
    let h1 = 0xdeadbeef ^ seed
    let h2 = 0x41c6ce57 ^ seed
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i)
      h1 = Math.imul(h1 ^ c, 2654435761)
      h2 = Math.imul(h2 ^ c, 1597334677)
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0')
  }
  return run(1) + run(2)
}

/** What the desk calls this device when it runs here: shown on the computers as where it is running. */
export const deviceName = web ? browserName(navigator.userAgent) : android ? 'Android' : /iPad/.test(navigator.userAgent) ? 'iPad' : /iPhone/.test(navigator.userAgent) ? 'iPhone' : 'Phone'

/** Such as `Chrome on Linux`. */
export function browserName(ua: string): string {
  const name = /Edg/.test(ua) ? 'Edge' : /OPR/.test(ua) ? 'Opera' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'a browser'
  const on = /iPhone/.test(ua) ? 'an iPhone' : /iPad/.test(ua) ? 'an iPad' : /Android/.test(ua) ? 'Android' : /CrOS/.test(ua) ? 'a Chromebook' : /Windows/.test(ua) ? 'Windows' : /Mac OS/.test(ua) ? 'a Mac' : /Linux/.test(ua) ? 'Linux' : ''
  return on ? `${name} on ${on}` : name
}
