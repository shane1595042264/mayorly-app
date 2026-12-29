import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Hono } from 'hono'

// Mayorly's public pages, on the API's own domain: the home page, the terms, which Stripe's pages link to, and the privacy
// policy that Google's consent screen and App Store Connect link to. They are site/terms.md and site/privacy.md, the one
// copy in the repository, rendered here from its few kinds of markdown (headings, paragraphs,
// lists, bold, italics). Read once at start; the Dockerfile copies site/ next to dist/.

const REPO = 'https://github.com/shane1595042264/mayorly-app'
// The Friends group's public link in TestFlight: anyone with it installs the iPhone app.
const TESTFLIGHT = 'https://testflight.apple.com/join/zCGbjPGd'

const ABOUT = 'The only to-do app you will ever need. What there is to do, when, and one timer for the thing you are on.'

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const inline = (s: string) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.+?)\*/g, '<em>$1</em>')
    .replace(/`(.+?)`/g, '<code>$1</code>')

/** The markdown of the policy as HTML: headings, paragraphs, lists, bold, italics, code. */
export function markdownToHtml(md: string): string {
  const out: string[] = []
  for (const block of md.split(/\n\s*\n/)) {
    const lines = block.trim().split('\n')
    if (!lines[0]) continue
    if (lines.every((l) => l.startsWith('- '))) {
      out.push('<ul>' + lines.map((l) => `<li>${inline(l.slice(2))}</li>`).join('') + '</ul>')
      continue
    }
    const h = /^(#{1,3}) (.*)$/.exec(lines[0])
    if (h && lines.length === 1) {
      out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`)
      continue
    }
    out.push(`<p>${inline(lines.join(' '))}</p>`)
  }
  return out.join('\n')
}

/** `head`: what else a page says of itself. */
export const page = (title: string, body: string, head = '') => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<link rel="icon" type="image/png" href="/favicon.ico">
${head}<style>
:root { color-scheme: light dark; --bg: #faf8f5; --text: #1d1b19; --muted: #6b655f; --accent: #d2452f; }
@media (prefers-color-scheme: dark) { :root { --bg: #161412; --text: #ece7e1; --muted: #a39b93; --accent: #ef6a52; } }
body { margin: 0; background: var(--bg); color: var(--text); font: 17px/1.6 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
main { max-width: 680px; margin: 0 auto; padding: 48px 20px 80px; }
h1 { font-size: 34px; line-height: 1.2; margin: 0 0 12px; }
h2 { font-size: 21px; margin: 36px 0 8px; }
p, li { color: var(--text); }
.lede { color: var(--muted); font-size: 19px; }
a { color: var(--accent); }
ul { padding-left: 22px; }
nav { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 28px; }
footer { margin-top: 56px; color: var(--muted); font-size: 14px; }
</style></head>
<body><main>${body}</main></body></html>`

function readSite(file: string, title: string): string {
  for (const dir of [join(process.cwd(), 'site'), join(process.cwd(), 'server', 'site')]) {
    try {
      return readFileSync(join(dir, file), 'utf8')
    } catch {
      // the next place
    }
  }
  return `# ${title}\n\nThis page could not be read. Open an issue in the Mayorly repository on GitHub.`
}

/** Where somebody who found a hole can say so (RFC 9116), in the words of SECURITY.md. It is good for most of a year from the last deploy on, so one that nobody looks after says so by itself. */
export const securityTxt = (at: string, from: number): string => [
  `Contact: ${REPO}/security/advisories/new`,
  `Expires: ${new Date(from + 330 * 86_400_000).toISOString().replace(/\.\d+Z$/, 'Z')}`,
  `Policy: ${REPO}/blob/main/SECURITY.md`,
  'Preferred-Languages: en',
  `Canonical: ${at}/.well-known/security.txt`,
].join('\n') + '\n'

/** `at`: the server's own address; `web`: the one people type (hosts.ts). */
export function mountSite(app: Hono<any>, at: string, web = at) {
  const written = (file: string, title: string) => page(title, markdownToHtml(readSite(file, title)) + `<footer><a href="/">Mayorly</a></footer>`)
  const policy = written('privacy.md', 'Mayorly privacy policy'), terms = written('terms.md', 'Mayorly terms')
  const home = page(
    'Mayorly',
    `<h1>Mayorly</h1>
<p class="lede">The only to-do app you will ever need. What there is to do, when, and one timer for the thing you are on.</p>
<p>Mayorly runs on Mac, Windows, Linux and iPhone, and in any browser. Everything stays on your device; signing in is optional and only syncs your devices.</p>
<nav>
  <a href="/app/">Open it in this browser</a>
  <a href="/app/?demo">Try it with sample tasks</a>
  <a href="${TESTFLIGHT}">Get it on iPhone (TestFlight)</a>
  <a href="${REPO}/releases/latest">Download for Mac, Windows and Linux</a>
  <a href="/privacy">Privacy policy</a>
  <a href="/terms">Terms</a>
  <a href="${REPO}/issues">Support</a>
</nav>
<footer>Questions or problems: open an issue on GitHub.</footer>`,
    // Somebody whose tasks are in this browser goes straight to them; ?about is this page all the same. The rest is what
    // stands beside the address where somebody passes it on.
    `<script>try { if (!location.search && localStorage.getItem('mayorly.welcome')) location.replace('/app/') } catch {}</script>
<meta name="description" content="${ABOUT}">
<meta property="og:title" content="Mayorly"><meta property="og:description" content="${ABOUT}"><meta property="og:type" content="website">
<meta property="og:url" content="${web}/"><meta property="og:image" content="${web}/app/icon-512.png"><meta name="twitter:card" content="summary">
`,
  )
  app.get('/', (c) => c.html(home))
  app.get('/privacy', (c) => c.html(policy))
  app.get('/terms', (c) => c.html(terms))
  const security = securityTxt(at, Date.now())
  app.get('/.well-known/security.txt', (c) => c.text(security))
}
