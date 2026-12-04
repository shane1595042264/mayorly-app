// The deck's feedback card, asked for from outside it: the tray's Send feedback, or a
// screenshot taken while the deck is open (src/main/screenshots.ts). Like deckTab.ts, a request
// waits until the deck is there to take it.

export interface FeedbackAsk {
  shot: string | null
}

let pending: FeedbackAsk | null = null
const subs = new Set<(ask: FeedbackAsk) => void>()

export function requestFeedback(shot: string | null = null) {
  pending = { shot }
  for (const f of subs) f(pending)
}

export function takeFeedback(): FeedbackAsk | null {
  const a = pending
  pending = null
  return a
}

export function onFeedback(fn: (ask: FeedbackAsk) => void): () => void {
  subs.add(fn)
  return () => void subs.delete(fn)
}
