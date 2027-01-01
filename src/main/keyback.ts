import type { BrowserWindow } from 'electron'

// When a window of Mayorly's own last gave the keyboard back by itself: a panel closed, a move was over, the Ask window was
// shut. Whatever lies under it has the keyboard again then, and where that is a stream's page it says that it came to the
// front, though nobody came to it: Option+Q with the stream in front would put the desk straight back on the stream.
let at = -Infinity

/**
 * Called just before a window of ours lets go. One that has lost the keyboard already, to a click somewhere else, gives
 * nothing back. `took`: when it last asked for the keyboard, which a busy computer may not have given it yet.
 */
export function lettingGo(w: BrowserWindow | null | undefined, took = -Infinity, now = Date.now()): void {
  if (w && !w.isDestroyed() && (w.isFocused() || now - took < 600)) at = now
}

export const gaveBack = (): number => at
