// The server going down, in order: no new request is taken, whoever is held waiting is answered, what is in flight is
// finished, and only then is the database let go of. A deploy sends SIGTERM and waits before it ends a server by force
// (drainingSeconds in .railway/railway.ts), a little longer than this gives itself.

/** Past this it goes, whatever still runs. */
export const STOP_MS = 10_000

/** What of Node's server is needed here. */
interface Listening { close(done: () => void): unknown; closeIdleConnections?: () => void }

export interface Going {
  /** Null while it is still waiting for the database, and takes nothing yet. */
  server: Listening | null
  /** Answers the requests held open, and holds no more (live.ts). */
  letGo(): void
  /** What works on its own finishes what it is at and begins nothing new (hooks.ts). */
  settle(): Promise<unknown>
  pool: { end(): Promise<unknown> }
  exit(code: number): void
}

export function goDown({ server, letGo, settle, pool, exit }: Going, code: number, ms = STOP_MS): void {
  setTimeout(() => exit(code), ms).unref()
  if (!server) return exit(code)
  const quiet = settle().catch(() => {})
  server.close(() => void quiet.then(() => pool.end()).catch(() => {}).then(() => exit(code)))
  letGo()
  // A connection answered after close() is kept open for its next request, seconds the server need not wait.
  setInterval(() => server.closeIdleConnections?.(), 200).unref()
}
