import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join, posix, sep } from 'node:path'
import { promisify } from 'node:util'
import { brotliCompress, constants, gzip } from 'node:zlib'
import type { Context, Hono } from 'hono'
import { mountDownloads } from './download.js'

// ---- The page's files ----

const TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  webp: 'image/webp', png: 'image/png', svg: 'image/svg+xml', woff2: 'font/woff2', woff: 'font/woff', ttf: 'font/ttf', wav: 'audio/wav', mp3: 'audio/mpeg', txt: 'text/plain; charset=utf-8',
}
/** Worth packing; pictures, fonts and sounds are packed already. */
const PACKS = new Set(['html', 'js', 'css', 'json', 'webmanifest', 'svg', 'txt'])
const squeeze = { br: (b: Buffer) => promisify(brotliCompress)(b, { params: { [constants.BROTLI_PARAM_QUALITY]: 7 } }), gzip: (b: Buffer) => promisify(gzip)(b) }

interface File { body: Buffer; type: string; tag: string; packs: boolean; packed: Partial<Record<'br' | 'gzip', Promise<Buffer>>> }
export type Files = Map<string, File>

const fileOf = (name: string, body: Buffer): File => {
  const ext = name.slice(name.lastIndexOf('.') + 1)
  return { body, type: TYPES[ext] ?? 'application/octet-stream', tag: `"${createHash('sha256').update(body.toString('latin1')).digest('hex').slice(0, 20)}"`, packs: PACKS.has(ext), packed: {} }
}

/** Everything in the folder by its path, read once at start; empty where there is none (a server run from the repository). */
export function readFiles(dir: string): Files {
  const files: Files = new Map()
  let names: string[] = []
  try {
    names = readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => join(f.parentPath, f.name).slice(dir.length + 1).split(sep).join(posix.sep))
  } catch {
    return files
  }
  for (const name of names) files.set(name, fileOf(name, readFileSync(join(dir, name))))
  return files
}

export async function send(c: Context, name: string, f: File, policy: string) {
  c.header('Content-Type', f.type)
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Referrer-Policy', 'no-referrer')
  c.header('Content-Security-Policy', policy)
  c.header('Cross-Origin-Opener-Policy', 'same-origin')
  c.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  // Vite names what is under assets/ by what is in it, so that never changes; the rest is asked about each time.
  c.header('Cache-Control', name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  c.header('ETag', f.tag)
  c.header('Vary', 'Accept-Encoding')
  if (c.req.header('if-none-match')?.replace(/^W\//, '') === f.tag) return c.body(null, 304)
  const takes = c.req.header('accept-encoding') ?? ''
  const how = !f.packs ? null : /\bbr\b/.test(takes) ? 'br' : /\bgzip\b/.test(takes) ? 'gzip' : null
  if (!how) return c.body(new Uint8Array(f.body))
  c.header('Content-Encoding', how)
  return c.body(new Uint8Array(await (f.packed[how] ??= squeeze[how](f.body))))
}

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
${head}<link rel="stylesheet" href="/site/reading.css"></head>
<body><main>${body}</main></body></html>`

function readingStyle(files: Files) {
  const faces = [500, 600].map((weight) => {
    const name = [...files.keys()].find((s) => s.startsWith(`assets/barlow-condensed-latin-${weight}-normal-`) && s.endsWith('.woff2'))
    return name ? `@font-face { font-family: 'Barlow Condensed'; font-weight: ${weight}; font-display: swap; src: url('/site/${name}') format('woff2'); }` : ''
  })
  return `${faces.join('\n')}
:root { color-scheme: light dark; --bg: #fdcbb0; --text: #2e222f; --muted: #6b3e75; --accent: #7a3045; }
@media (prefers-color-scheme: dark) { :root { --bg: #2e222f; --text: #fdcbb0; --muted: #edf0f1; --accent: #fbb954; } }
body { margin: 0; background: var(--bg); color: var(--text); font: 500 20px/1.5 'Barlow Condensed', sans-serif; }
main { max-width: 62ch; margin: 0 auto; padding: 48px 20px 80px; overflow-wrap: anywhere; }
h1, h2, h3, strong { font-weight: 600; }
h1 { font-size: clamp(42px, 7vw, 72px); line-height: 1; letter-spacing: -.02em; margin: 0 0 24px; }
h2 { font-size: 32px; line-height: 1.1; margin: 40px 0 12px; }
.lede, footer { color: var(--muted); }
a { color: var(--accent); text-underline-offset: .16em; }
ul { padding-left: 22px; }
nav { display: flex; gap: 18px; flex-wrap: wrap; margin-top: 28px; }
footer { margin-top: 56px; }
main .button { color: var(--bg); font: inherit; font-weight: 600; border-radius: 0; }
main .card, main .choice > *, main input[type=text] { border-radius: 0; }
main .small { font-size: 18px; }
:focus-visible { outline: 4px solid var(--accent); outline-offset: 4px; }`
}

/** What the home page says that Premium costs (src/site/index.html), and what it says as long as nobody can buy it (sale.ts). */
export const COSTS = 'The parts with an AI in them are Premium, $5 a month, and you can end it any day.'
export const UNSOLD = 'The parts with an AI in them are to become Premium, $5 a month. That is not on sale yet, and until it is they are free too.'

const welcome = "try { if (!location.search && localStorage.getItem('mayorly.welcome')) location.replace('/app/') } catch {}"
const hash = createHash('sha256').update(welcome).digest('base64')
const homePolicy = [
  "default-src 'none'", `script-src 'self' 'sha256-${hash}'`, "style-src 'self'", "font-src 'self'", "img-src 'self'",
  "base-uri 'none'", "frame-ancestors 'none'", "form-action 'none'",
].join('; ')

/** What a page that is only read may do: show itself. */
const READING = "default-src 'none'; style-src 'self'; font-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"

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

/** `at`: the server's own address; `web`: the one people type (hosts.ts); `onSale`: whether Premium can be bought (sale.ts). */
export function mountSite(app: Hono<any>, at: string, web = at, dir = join(process.cwd(), 'home'), onSale: () => boolean = () => true) {
  const files = readFiles(dir)
  const css = readingStyle(files)
  mountDownloads(app)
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
    `<script>${welcome}</script>
<meta name="description" content="${ABOUT}">
<meta property="og:title" content="Mayorly"><meta property="og:description" content="${ABOUT}"><meta property="og:type" content="website">
<meta property="og:url" content="${web}/"><meta property="og:image" content="${web}/app/icon-512.png"><meta name="twitter:card" content="summary">
`,
  )
  const index = files.get('index.html')
  const unsold = index && fileOf('index.html', Buffer.from(index.body.toString('utf8').replace(COSTS, UNSOLD)))
  app.get('/', (c) => {
    if (index) return send(c, 'index.html', onSale() ? index : unsold!, homePolicy)
    c.header('Content-Security-Policy', homePolicy)
    return c.html(home)
  })
  app.get('/site/reading.css', (c) => c.body(css, 200, { 'Content-Type': 'text/css; charset=utf-8', 'Cache-Control': 'no-cache' }))
  app.get('/site/*', (c) => {
    const name = c.req.path.slice('/site/'.length)
    const file = files.get(name)
    return file ? send(c, name, file, homePolicy) : c.notFound()
  })
  const read = (html: string) => (c: Context) => {
    c.header('Content-Security-Policy', READING)
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'no-referrer')
    return c.html(html)
  }
  app.get('/privacy', read(policy))
  app.get('/terms', read(terms))
  const security = securityTxt(at, Date.now())
  app.get('/.well-known/security.txt', (c) => c.text(security))
}
