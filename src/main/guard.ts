import { app, session } from 'electron'
import { isAbsolute, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { log } from './log'

// What a page of Mayorly's may not do, whichever window it is in: open a window of its own, go anywhere but to the app's
// own files, or ask for what no page of ours uses. Links go to the browser through bridge.openLink. So a title, an
// answer or a file dropped beside the deck never turns a window that may talk to Mayorly into somebody else's page.

const PAGES = join(import.meta.dirname, '../renderer')

/** Whether a window may go there: to a file of the app's pages, or, while it is being written, to the server that has them. */
export function mayGo(url: string, pages = PAGES, dev = process.env.ELECTRON_RENDERER_URL): boolean {
  try {
    const to = new URL(url)
    if (dev && to.origin === new URL(dev).origin) return true
    if (to.protocol !== 'file:' || to.host) return false
    const path = relative(pages, fileURLToPath(to))
    return !!path && !path.startsWith('..') && !isAbsolute(path)
  } catch {
    return false
  }
}

/** All that a page of ours asks for: to put text on the clipboard, as each Copy does. The microphone's page has a session, and an answer, of its own (voice/ears.ts). */
export const mayHave = (permission: string): boolean => permission === 'clipboard-sanitized-write'

/** Before the first window. A window that sends its links to the browser says so itself, after this (answer.ts). */
export function guardPages() {
  app.on('web-contents-created', (_e, page) => {
    page.setWindowOpenHandler(() => ({ action: 'deny' }))
    const stay = (e: { preventDefault(): void }, url: string) => {
      if (mayGo(url)) return
      e.preventDefault()
      // Where to is nobody's business, the log's included.
      log.warn('[guard]', `a page would have gone to ${/^[a-z][a-z0-9+.-]*:/i.exec(url)?.[0] ?? 'nowhere'}, and stays`)
    }
    page.on('will-navigate', (e) => stay(e, e.url))
    page.on('will-redirect', (e) => e.isMainFrame && stay(e, e.url))
    page.on('will-attach-webview', (e) => e.preventDefault())
  })
  session.defaultSession.setPermissionRequestHandler((_page, permission, done) => done(mayHave(permission)))
  session.defaultSession.setPermissionCheckHandler((_page, permission) => mayHave(permission))
}
