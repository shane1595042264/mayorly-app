import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { app, BrowserWindow, dialog, shell, type MessageBoxOptions } from 'electron'
import { log } from './log'
import { installUpdates, NEWEST, NO_ANSWER, NO_UPDATES, type Updates } from './updates'

// A release that dies as it starts takes its updater with it: the first look for a newer version comes half a minute
// in, so nothing that is put right afterwards would ever reach that computer. So each start is written down beside
// the save (boot.json) and taken off again once the HUD has been up for 30 seconds. When two starts of one build were
// never taken off, the next one is safe mode: nothing of Mayorly runs but the updater and a small window that says so.
// Nothing here touches the save.

export interface BootKept {
  /** Which build it was: another one begins at none, since that is what puts it right. */
  build: string
  /** Its starts that never got as far as 30 seconds of HUD, the one now under way among them. */
  tries: number
}

/** Starts in a row that came to nothing before safe mode. */
export const BOOT_TRIES = 2
/** How long the HUD has to stay up for a start to count as a good one. */
export const BOOT_UP_MS = 30_000

/**
 * What this start is, and what is kept of it. The start after safe mode is an ordinary one again: whatever was wrong
 * may have passed (a full disk, a computer switched off twice as it came up), and nobody may be locked out of their
 * own list by a file. If it comes to nothing too, the one after it is safe mode again.
 */
export function bootStep(was: BootKept | null, build: string): { safe: boolean; kept: BootKept } {
  const tries = was?.build === build ? was.tries : 0
  const safe = tries >= BOOT_TRIES
  return { safe, kept: { build, tries: safe ? BOOT_TRIES - 1 : tries + 1 } }
}

/** What boot.json says, or null: none, or nothing that can be read. */
export function readBoot(raw: string): BootKept | null {
  try {
    const { build, tries } = JSON.parse(raw) as Partial<BootKept>
    return typeof build === 'string' && Number.isInteger(tries) && tries! >= 0 ? { build, tries: tries! } : null
  } catch {
    return null
  }
}

export interface BootGuard {
  /** The last two starts of this build came to nothing: safeMode, and no more. */
  safe: boolean
  /** This start is written down, so one that breaks off may start again by itself: the second in a row ends in safe mode, and never in a circle. */
  counted: boolean
  /** The HUD's page runs: this start is a good one 30 seconds from now. */
  loaded(): void
  /** The page went down again before that. */
  died(): void
  /** Mayorly goes, because somebody quit it or it updates: no failed start, if the HUD had come up. */
  left(): void
  /** This start counts for nothing either way: it only came to put an update in. */
  clear(): void
}

/** Begins at a launch, before anything that could go wrong. Never throws: a guard that kept an app from starting would be the fault it is there for. */
export function bootGuard(file: string, build: string): BootGuard {
  let was: BootKept | null = null
  try {
    was = readBoot(readFileSync(file, 'utf8'))
  } catch {
    // The first start, or the last one was a good one.
  }
  let { safe, kept } = bootStep(was, build)
  let counted = true
  try {
    writeFileSync(file, JSON.stringify(kept))
  } catch (err) {
    // Then nothing could take the count back either, and safe mode would be for good: Mayorly just starts.
    safe = counted = false
    log.warn('[boot]', `not counted: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (safe) log.warn('[boot]', `${BOOT_TRIES} starts came to nothing: safe mode`)
  else if (kept.tries > 1) log.warn('[boot]', 'the last start came to nothing')
  let timer: NodeJS.Timeout | null = null
  let done = false
  const died = () => {
    if (timer) clearTimeout(timer)
    timer = null
  }
  const clear = () => {
    died()
    done = true
    try {
      rmSync(file, { force: true })
    } catch (err) {
      log.warn('[boot]', `still counted: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return {
    safe,
    counted,
    loaded() {
      if (done) return
      timer ??= setTimeout(() => {
        clear()
        log.info('[boot]', 'up')
      }, BOOT_UP_MS)
    },
    died,
    left() {
      if (timer) clear()
    },
    clear,
  }
}

/** Where anybody can fetch the newest one by hand. */
export const DOWNLOAD_PAGE = 'https://github.com/shane1595042264/mayorly-app/releases/latest'
export const SAFE_TITLE = 'Mayorly did not start twice'
export const SAFE_BUTTONS = ['Download', 'Open data folder', 'Try again', 'Quit']
const LOOKING = 'Looking for a newer version. If there is one, it goes in by itself and Mayorly opens again.'
const FAILED = 'A newer version is here, but it did not go in. Download has it to put in by hand.'
/** What came of the look, as somebody needs it here: what it means for them, not only what was found. */
const cameOf = (said: string) =>
  said === NEWEST ? 'There is no newer version yet. While this is open, one is looked for every half hour and goes in by itself.'
  : said === NO_UPDATES ? 'This copy does not update itself. Download has the newest version.'
  : said === NO_ANSWER ? 'Could not look for a newer version. Are you online? While this is open, it is tried again every half hour.'
  : /on its way$/.test(said) ? `${said}. It goes in by itself and Mayorly opens again.`
  : `${said}.`

/** What safe mode does, apart from where: its test has a dialog of its own. */
export interface SafeParts {
  updates: Updates
  /** The question on the screen: which button, or null when it was taken down again by the signal. */
  ask(detail: string, signal: AbortSignal): Promise<number | null>
  download(): void
  folder(): void
  /** An ordinary start. */
  again(): void
  quit(): void
}

/** Says that Mayorly did not start, looks for a newer version meanwhile, and puts it in the moment it is there. */
export async function safeSteps(o: SafeParts): Promise<void> {
  let detail = LOOKING
  let up: AbortController | null = null
  let gone = false
  let talking = false
  const talk = async () => {
    if (talking) return
    talking = true
    while (!gone) {
      up = new AbortController()
      const answer = await o.ask(detail, up.signal)
      if (gone || answer === null) continue
      if (answer === 0) o.download()
      else if (answer === 1) o.folder()
      else {
        gone = true
        if (answer === 2) o.again()
        else o.quit()
      }
    }
    talking = false
  }
  const install = () => {
    if (gone) return
    gone = true
    up?.abort()
    void o.updates.install()
  }
  // Nothing of Mayorly runs, so there is nothing to put away first.
  o.updates.beforeInstall = null
  o.updates.onFailed = () => {
    gone = false
    detail = FAILED
    void talk()
  }
  o.updates.onReady(install)
  if (o.updates.ready()) return install()
  void o.updates.check().then((said) => {
    if (o.updates.ready()) return install()
    if (gone) return
    // The question is taken down and asked again with the new words.
    detail = cameOf(said)
    up?.abort()
  }, () => {})
  await talk()
}

/**
 * Safe mode on a real screen, instead of everything else Mayorly starts. Async, so that what goes wrong even here is a
 * line in the log and never a launch that broke off, which would start again.
 */
export async function safeMode(dataDir: string): Promise<void> {
  const updates = installUpdates(dataDir)
  const mac = process.platform === 'darwin'
  // On a Mac a dialog of no window holds everything up until it is answered, the update too, so it gets a small one to
  // hang from; and a place in the Dock, or a menu bar app's window would be lost behind the others.
  if (mac) app.setActivationPolicy('regular')
  const win = mac ? new BrowserWindow({ width: 460, height: 120, title: 'Mayorly', resizable: false, minimizable: false, fullscreenable: false, closable: false, backgroundColor: '#14110f' }) : null
  if (mac) app.focus({ steal: true })
  return safeSteps({
    updates,
    ask: async (detail, signal) => {
      const options: MessageBoxOptions = {
        type: 'warning',
        title: 'Mayorly',
        message: SAFE_TITLE,
        detail: `${detail}\n\nYour data is still there, in the data folder.`,
        buttons: SAFE_BUTTONS,
        defaultId: 0,
        cancelId: SAFE_BUTTONS.length - 1,
        noLink: true,
        signal,
      }
      const { response } = await (win ? dialog.showMessageBox(win, options) : dialog.showMessageBox(options))
      return signal.aborted ? null : response
    },
    download: () => void shell.openExternal(DOWNLOAD_PAGE),
    folder: () => void shell.openPath(dataDir),
    again: () => {
      app.relaunch()
      app.exit(0)
    },
    quit: () => app.exit(0),
  })
}
