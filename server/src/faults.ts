import type { EventEmitter } from 'node:events'

// What goes wrong where no request is there to hear of it.

/** Since this process started: promises that failed with nobody waiting for them. In GET /health/deep. */
export const faults = { rejections: 0 }

/**
 * A promise nobody waited for that fails is logged and counted, and the server goes on: some timer's work was lost,
 * and every request is whole. An error nothing caught is another thing: what was half done then nobody knows, so the
 * server says what it was and stops, and Railway starts a new one.
 */
export function watchFaults(proc: Pick<EventEmitter, 'on'>, stop: (why: string, code: number) => void) {
  proc.on('unhandledRejection', (err) => {
    faults.rejections++
    console.error('[api] a promise nobody waited for failed:', err)
  })
  proc.on('uncaughtException', (err) => {
    console.error('[api] an error nothing caught:', err)
    stop('uncaught error', 1)
  })
}
