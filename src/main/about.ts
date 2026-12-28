import { ipcMain, powerMonitor } from 'electron'
import { IPC } from '../shared/bridge'
import { HELPERS, type HelperId } from '../shared/helpers'
import { helpers } from './helpers'
import type { Updates } from './updates'

// What Mayorly says about itself in Settings: whether it is the newest and what came of the last look (updates.ts), and
// which of its helper programs were given up, with a way to start one again (helpers.ts).

export function about(o: { updates: Updates; install(): unknown; send(channel: string, payload: unknown): void }) {
  const { updates } = o
  ipcMain.handle(IPC.updateGet, () => updates.view())
  ipcMain.handle(IPC.updateCheck, async () => {
    await updates.check()
    return updates.view()
  })
  ipcMain.on(IPC.updateInstall, () => void (updates.ready() && o.install()))
  updates.onView((v) => o.send(IPC.updateView, v))

  ipcMain.handle(IPC.helpersGet, () => helpers.list())
  ipcMain.on(IPC.helperAgain, (_e, id: unknown) => {
    if (typeof id === 'string' && Object.hasOwn(HELPERS, id)) helpers.again('asked for in Settings', id as HelperId)
  })
  helpers.onChange((all) => o.send(IPC.helpersView, all))
  helpers.watch()
  // A moment after, as whatever they read wakes up too.
  powerMonitor.on('resume', () => setTimeout(() => helpers.again('the computer woke'), 5_000))
}
