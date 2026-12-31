import type { NewsSection } from '../shared/notes'
import { releaseNews } from '../shared/updatenews'

type Fetch = (url: string, init: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>
const RELEASES = 'https://github.com/shane1595042264/mayorly-app/releases/download'

async function look(version: string, fetch: Fetch): Promise<NewsSection[] | null> {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return null
  // Three tries, including a slow body, and two short pauses fit in ten seconds.
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((done) => setTimeout(done, 500))
    const controller = new AbortController()
    const { signal } = controller
    const timeout = setTimeout(() => controller.abort(), 3000)
    try {
      const expired = new Promise<null>((done) => signal.addEventListener('abort', () => done(null)))
      const request = fetch(`${RELEASES}/v${version}/mayorly-news.json`, { cache: 'no-store', signal })
        .then(async (response) => response.ok ? releaseNews(await response.json(), version) : null)
      const sections = await Promise.race([request, expired])
      if (sections) return sections
    } catch {
      // The release may still be going up.
    } finally {
      clearTimeout(timeout)
    }
  }
  return null
}

/** Undefined while the shell waits. Each answer belongs only to the version it asked about. */
export function updateNews(fetch: Fetch) {
  const answers = new Map<string, NewsSection[] | null | undefined>()
  return {
    get: (version: string) => answers.get(version),
    async load(version: string) {
      if (answers.has(version)) return
      answers.set(version, undefined)
      answers.set(version, await look(version, fetch))
    },
  }
}
