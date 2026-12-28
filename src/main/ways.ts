import { execFile } from 'node:child_process'
import { app, systemPreferences } from 'electron'
import { sayLike } from '../core/format'
import type { Settings } from '../core/model'
import { macLocale, macSays, waysOf, windowsSays, type SystemSays } from '../shared/clock'
import { log } from './log'

// What this computer was set to for a clock, a date and the first day of a week (shared/clock.ts reads it, pure). A
// page's Intl knows the language alone: 24-Hour Time and First day of week are switches of their own on a Mac, and
// Windows keeps all three beside the region. The shell asks, says it for itself and hands it to the pages.

const KEY = 'HKCU\\Control Panel\\International'

function askMac(): SystemSays {
  const get = <T extends 'boolean' | 'string' | 'dictionary'>(key: string, type: T) => systemPreferences.getUserDefault(key, type)
  return macSays({
    locale: macLocale(get('AppleLocale', 'string')) ?? (app.getSystemLocale() || null),
    force24: get('AppleICUForce24HourTime', 'boolean'), force12: get('AppleICUForce12HourTime', 'boolean'),
    first: get('AppleFirstWeekday', 'dictionary'), short: get('AppleICUDateFormatStrings', 'dictionary'),
  })
}

let says: SystemSays = {}
export const systemSays = (): SystemSays => says

/** The country this computer is set to, two letters. */
export const regionHere = (): string | null => app.getLocaleCountryCode() || null

/** Called as Mayorly starts, before anything is put into words. `changed`: what the pages are to hear of. */
export function startWays(changed: (says: SystemSays) => void): void {
  const take = (next: SystemSays) => {
    if (JSON.stringify(next) === JSON.stringify(says)) return
    says = next
    changed(says)
  }
  try {
    if (process.platform === 'darwin') {
      says = askMac()
      systemPreferences.subscribeLocalNotification('NSCurrentLocaleDidChangeNotification', () => take(askMac()))
    } else if (process.platform === 'win32') {
      says = app.getSystemLocale() ? waysOf(null, 'system', app.getSystemLocale()) : {}
      execFile('reg.exe', ['query', KEY], { timeout: 5000, windowsHide: true }, (err, out) => (err ? log.warn('[ways]', err.message) : take({ ...says, ...windowsSays(out) })))
    }
  } catch (e) {
    log.warn('[ways]', e instanceof Error ? e.message : String(e))
  }
}

/** Core says them so from here on: at the start, and whenever the setting or the system changes. */
export const speakLike = (clock: Settings['clock']): void => sayLike(waysOf(says, clock))
