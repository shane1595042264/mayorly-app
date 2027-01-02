import { agoLabel } from './ago'
import { FeedbackError, type FeedbackDraft, type FeedbackSent } from './feedback'

// Feedback on its way (MAYOR-216): it is written down on the device before anything is sent, so that closing the sheet, the
// app or the computer in the middle loses no word of it, and it goes again until the server has it. The server knows each by
// its id, so one that was filed while its answer got lost is no second ticket.

export interface LocalFeedback extends FeedbackDraft {
  /** Only use the session if it is still the one this was written under. */
  sender?: string
}

export interface PendingFeedback extends LocalFeedback {
  id: string
  failures: number
  tried?: number
  refused?: string
}

/** How one that waits stands, for the histories. */
export const pendingLine = (x: PendingFeedback, now: number): string =>
  x.tried === undefined ? 'waits for its turn' : `goes again by itself, tried ${agoLabel(x.tried, now)}`

export type FeedbackNotice =
  | { kind: 'changed' }
  | { kind: 'trouble'; why: string }
  | { kind: 'sending'; id: string }
  | { kind: 'waiting' | 'refused'; id: string; why: string }
  | { kind: 'filed'; id: string; key: string }

interface Device {
  read(): Promise<PendingFeedback[] | null>
  write(rows: PendingFeedback[]): Promise<void>
  send(row: PendingFeedback): Promise<FeedbackSent>
  now(): number
  later(ms: number, fn: () => void): void
  newId(): string
  said(event: FeedbackNotice): void
}

const delays = [5000, 30_000, 120_000, 600_000, 3_600_000]
const MOST = 20
const trouble = 'Could not save feedback. Try again.'
/** Nothing can be written down here: a full disk, or a file nobody can open. */
class NotKept extends Error {}
const isRow = (x: Partial<PendingFeedback> | null): x is PendingFeedback => !!x && typeof x.id === 'string' && !!x.id && typeof x.text === 'string' && Number.isInteger(x.failures) && x.failures! >= 0

/** One file per device. File changes take turns, so another Send never has to wait for the network. */
export function makeOutbox(d: Device) {
  let rows: PendingFeedback[] = []
  let loaded = false
  let sending: string | null = null
  let alarm = 0
  let waiting = false
  let tail = Promise.resolve()

  function turn<T>(fn: () => Promise<T>) {
    const run = tail.then(async () => {
      if (!loaded) {
        const saved = await d.read().catch(() => { throw new NotKept('Could not read saved feedback. Try again.') })
        // What makes no sense there can be sent by nobody, and must not stand in the way of the rest.
        rows = Array.isArray(saved) ? saved.filter(isRow) : []
        loaded = true
        d.said({ kind: 'changed' })
      }
      return fn()
    })
    tail = run.then(() => {}, () => {})
    return run
  }

  async function save(next: PendingFeedback[]) {
    try {
      await d.write(next)
    } catch {
      throw new NotKept(trouble)
    }
    rows = next
  }

  function retry(ms: number) {
    const mine = ++alarm
    waiting = true
    d.later(ms, () => { if (alarm === mine) wake() })
  }

  /** The oldest first; but one that failed before goes behind those that did not, or a single one nobody takes would hold up all the others. */
  function go() {
    if (sending || waiting) return
    const first = rows.filter((x) => !x.refused).sort((a, b) => a.failures - b.failures)[0]
    if (!first) return
    sending = first.id
    d.said({ kind: 'sending', id: first.id })
    void deliver(first)
  }

  async function deliver(first: PendingFeedback) {
    const { id, failures } = first
    const tried = d.now()
    let result: FeedbackNotice
    try {
      const { key } = await d.send(first)
      if (!key) throw new FeedbackError('No answer in time', true)
      result = { kind: 'filed', id, key }
    } catch (err) {
      const refused = err instanceof FeedbackError && !err.again
      result = { kind: refused ? 'refused' : 'waiting', id, why: err instanceof FeedbackError ? err.message : 'The server could not be reached' }
    }
    // If the disk is full, retry just the write. A restart can safely ask for the same id again.
    const finish = () => turn(async () => {
      const next = result.kind === 'filed' ? rows.filter((x) => x.id !== id)
        : rows.map((x) => x.id === id ? { ...x, tried, failures: failures + 1, refused: result.kind === 'refused' ? result.why : undefined } : x)
      await save(next)
      sending = null
      if (result.kind === 'waiting') retry(delays[Math.min(failures, delays.length - 1)])
      d.said(result)
      go()
    }).catch(() => {
      d.said({ kind: 'trouble', why: trouble })
      d.later(5000, finish)
    })
    await finish()
  }

  function wake() {
    void turn(async () => now()).catch((err: Error) => {
      d.said({ kind: 'trouble', why: err.message })
      retry(5000)
    })
  }

  function now() {
    alarm++
    waiting = false
    go()
  }

  /** With nowhere to write it down it goes there and then, as it did before there was an outbox, or whoever wrote it hears why not. */
  async function straight(draft: LocalFeedback) {
    const id = d.newId()
    const { key } = await d.send({ ...draft, id, failures: 0 })
    d.said({ kind: 'filed', id, key })
    return id
  }

  function without(id: string) {
    if (!rows.some((x) => x.id === id && x.refused)) throw new Error('That feedback is no longer here.')
    return rows.filter((x) => x.id !== id)
  }

  return {
    wake,
    current: () => rows,
    sending: () => sending,
    list: () => turn(async () => rows),
    put: (draft: LocalFeedback, replace?: string) => turn(async () => {
      const keep = replace ? without(replace) : rows
      if (keep.length >= MOST) throw new Error(`${MOST} items of feedback are waiting. Try again when one has gone.`)
      const id = d.newId()
      await save([...keep, { ...draft, id, failures: 0 }])
      d.said({ kind: 'changed' })
      // Somebody is there: it is tried at once, whatever an older one is waiting for.
      now()
      return id
    }).catch((err: unknown) => {
      if (err instanceof NotKept) return straight(draft)
      throw err
    }),
    discard: (id: string) => turn(async () => {
      await save(without(id))
      d.said({ kind: 'changed' })
    }),
  }
}
