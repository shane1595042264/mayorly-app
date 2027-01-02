import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { FeedbackReply, FeedbackSent } from '../shared/feedback'
import { makeOutbox, type LocalFeedback, type PendingFeedback } from '../shared/outbox'
import { replace } from './whole'

// The feedback of this computer on its way (shared/outbox.ts), in a file beside the save that only its owner can open.

/** What is waiting there. One that is there and could not be opened throws, since writing would lose it; one that makes no sense is lost already. */
function kept(file: string): PendingFeedback[] | null {
  if (!existsSync(file)) return null
  const text = readFileSync(file, 'utf8')
  try {
    return JSON.parse(text) as PendingFeedback[]
  } catch {
    return null
  }
}

/** The card waits briefly for a ticket. After that, or once the card closes, the pet answers instead. */
export function desktopFeedback(dir: string, send: (row: PendingFeedback) => Promise<FeedbackSent>, say: (text: string, oops?: boolean) => void) {
  const file = join(dir, 'feedback.json')
  const cards = new Map<string, (reply: FeedbackReply | Error) => void>()
  const outbox = makeOutbox({
    read: async () => kept(file),
    write: async (rows) => replace(file, JSON.stringify(rows), true, 0o600),
    send, newId: randomUUID, now: Date.now, later: (ms, fn) => setTimeout(fn, ms),
    said: (event) => {
      if (event.kind === 'trouble') return say(event.why, true)
      if (event.kind === 'changed' || event.kind === 'sending') return
      const answer = cards.get(event.id)
      if (event.kind === 'filed') {
        if (answer) answer({ key: event.key })
        else say(`Feedback filed as ${event.key}`)
      } else if (event.kind === 'waiting') answer?.({ waits: 'connection' })
      else if (answer) answer(new Error(event.why))
      else say('Your feedback could not be filed. Open Feedback, then History.', true)
    },
  })

  async function submit(d: LocalFeedback, replace?: string, saved?: (id: string) => void): Promise<FeedbackReply> {
    const id = await outbox.put(d, replace)
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => left(id), 3000)
      cards.set(id, (reply) => {
        clearTimeout(timer)
        cards.delete(id)
        if (reply instanceof Error) reject(reply)
        else resolve(reply)
      })
      saved?.(id)
    })
  }

  function left(id: string) {
    const offline = outbox.current().some((x) => !x.refused && x.failures > 0)
    cards.get(id)?.({ waits: offline ? 'connection' : 'sending' })
  }

  return {
    submit, left, wake: outbox.wake, discard: outbox.discard, pending: outbox.list,
  }
}
