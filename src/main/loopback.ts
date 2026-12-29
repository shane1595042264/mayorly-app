import { createServer } from 'node:http'

function page(title: string, body: string) {
  return `<!doctype html><meta charset="utf-8"><title>${title}</title><body style="margin:0;display:grid;place-items:center;height:100vh;background:#0b0d0e;color:#edf0f1;font:16px/1.4 system-ui"><div style="text-align:center"><h1 style="font-weight:600;font-size:20px;margin:0 0 8px">${title}</h1><p style="color:#9aa0a3;margin:0">${body}</p></div>`
}

interface Options {
  path: '/callback' | '/movein'
  /** Google returns this unchanged. Import codes are bound to the verifier at claim. */
  state?: string
  done: string
  wait: number
  signal?: AbortSignal
  open(port: number): Promise<void>
}

/** Listen on an unused local port for one browser reply, only until the user finishes or cancels. */
export function loopback({ path, state, done, wait, signal, open }: Options): Promise<string> {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      let url: URL
      try { url = new URL(req.url ?? '/', 'http://127.0.0.1') }
      catch { res.writeHead(400).end(); return }
      if (req.method !== 'GET' || url.pathname !== path) {
        res.writeHead(404).end()
        return
      }
      const err = url.searchParams.get('error')
      const code = url.searchParams.get('code')
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('Connection', 'close')
      res.setHeader('Content-Type', 'text/html; charset=utf-8')
      if (err || !code || (state && url.searchParams.get('state') !== state)) {
        res.writeHead(400).end(page('Sign-in did not complete', 'You can close this tab and try again from Mayorly.'))
        finish(new Error(err === 'access_denied' ? 'Sign-in was cancelled' : 'Sign-in did not complete'))
        return
      }
      res.end(page(done, 'You can close this tab.'))
      finish(null, code)
    })
    const cancel = () => finish(new Error('Sign-in was cancelled'))
    const timer = setTimeout(() => finish(new Error('Sign-in timed out')), wait)
    function finish(error: Error | null, code?: string) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', cancel)
      server.close()
      if (error) reject(error)
      else resolve(code!)
    }
    if (signal?.aborted) return cancel()
    signal?.addEventListener('abort', cancel)
    server.on('error', finish)
    server.listen(0, '127.0.0.1', () => {
      if (signal?.aborted) return cancel()
      const addr = server.address()
      if (!addr || typeof addr === 'string') return finish(new Error('Could not listen for sign-in'))
      void open(addr.port).catch(() => finish(new Error('Could not open the browser')))
    })
  })
}
