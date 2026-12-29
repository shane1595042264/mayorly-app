import type { Source } from '../../../shared/import/apps'
import type { Connection, ticket } from '../../../shared/import/claim'
import type { ImportFile } from '../../../shared/import'

interface View {
  app: Source
  /** The card to return to when the browser gives up the focus. */
  welcome: boolean
  waiting: boolean
  files?: ImportFile[]
  note?: string
}

/** A sign-in belongs to the app, even while the deck and its card are closed. */
export class ImportSession {
  private view: View | null = null
  private listeners = new Set<() => void>()
  private stop?: () => void

  snapshot = () => this.view
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
  private show(view: View | null) {
    this.view = view
    this.listeners.forEach((f) => f())
  }

  clear = () => {
    this.stop?.()
    this.stop = undefined
    this.show(null)
  }

  start(connection: Connection, app: Source, pass: Awaited<ReturnType<typeof ticket>>, welcome: boolean) {
    if (!app.signIn || this.view?.waiting) return
    const pending = { app, welcome, waiting: true }
    const end = Date.now() + 600000
    let timer: ReturnType<typeof setTimeout>
    let code: string | undefined
    this.stop = () => {
      clearTimeout(timer)
      connection.cancel?.()
    }
    this.show(pending)
    const finish = (result: Pick<View, 'files' | 'note'>) => {
      if (this.view !== pending) return
      this.stop?.()
      this.stop = undefined
      this.show({ ...pending, waiting: false, ...result })
    }
    const failed = (error: unknown) => {
      if (this.view !== pending) return
      if (error instanceof Error && error.message === 'cancelled') return this.clear()
      finish({ note: 'Mayorly could not finish signing in. Try again or choose a file.' })
    }
    // A refusal or a failure to start can arrive before there is a callback code.
    const poll = async () => {
      if (this.view !== pending) return
      if (Date.now() >= end) return finish({ note: 'That sign-in expired. Try again.' })
      try {
        const text = await connection.claim(pass.verifier, code)
        if (this.view !== pending) return
        if (text === null) {
          timer = setTimeout(poll, 1400)
          return
        }
        const { error } = JSON.parse(text)
        finish(error ? { note: error } : { files: [{ name: app.name, text }] })
      } catch (e) { failed(e) }
    }
    try {
      const reply = connection.start(app.signIn, pass.challenge)
      reply?.then((receipt) => { code = receipt }, failed)
      timer = setTimeout(poll, 1400)
    } catch (e) { failed(e) }
  }
}

/** The desktop keeps one import across deck openings. Each phone sheet owns its own. */
export const deckImport = new ImportSession()
