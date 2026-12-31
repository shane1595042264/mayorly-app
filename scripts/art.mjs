// The founder's sprites into the app. Every art/<id>@1x.png in mayorly-assets (the folder beside this
// repo, or MAYORLY_ASSETS) that passes the art standard's validator is copied to
// src/renderer/src/assets/art/<id>.png, where src/renderer/src/lib/art.ts finds it by its id. A blank
// scaffold or a file that fails the standard is never copied, so the app keeps showing what it showed
// before (the plain tomato, the stock icon) until the drawing is real. The tomato also goes to
// build/tomato@1x.png, and the app's icons are made again from it (make-icon.mjs).
//
//   npm run art              copy once
//   npm run art -- --watch   copy on every save in Aseprite; `npm run web` at /?art shows it at once
//
// Copies bytes, nothing else: it never draws, scales or alters a pixel. The one thing it makes is the
// founder's font: once every letter the app needs is on his sheets (font.upper, font.lower, font.marks
// and font.digits), mayorly-assets' own lib/font.mjs makes a font file of their pixels as they are,
// kept as assets/art/font.mayorly.ttf (src/renderer/src/lib/ownFont.ts wears it).
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, watch, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const assets = resolve(process.env.MAYORLY_ASSETS ?? join(root, '..', 'mayorly-assets'))
const src = join(assets, 'art')
const out = join(root, 'src', 'renderer', 'src', 'assets', 'art')
const watching = process.argv.includes('--watch')

if (!existsSync(src)) {
  console.log(`No art at ${src}: clone mayorly-assets beside this repo, or set MAYORLY_ASSETS. The app keeps the art it has.`)
  process.exit(0)
}
const { validate } = await import(pathToFileURL(join(assets, 'lib', 'validate.mjs')).href)
// A canvas that is still only its base (a pet state's new canvas, the tomato placed to draw from)
// passes every rule but is not a drawing yet; older checkouts of mayorly-assets have no bases at all.
const baseLib = join(assets, 'lib', 'base.mjs')
const { isBaseOnly } = existsSync(baseLib) ? await import(pathToFileURL(baseLib).href) : { isBaseOnly: async () => false }
const fontLib = join(assets, 'lib', 'font.mjs')
const font = existsSync(fontLib) ? await import(pathToFileURL(fontLib).href) : null
const FONT = join(out, 'font.mayorly.ttf')
mkdirSync(out, { recursive: true })

const same = (a, b) => existsSync(b) && readFileSync(a).equals(readFileSync(b))
const time = () => new Date().toTimeString().slice(0, 8)

async function sync() {
  const { classes } = JSON.parse(readFileSync(join(assets, 'classes.json'), 'utf8'))
  const wanted = new Set()
  let changed = 0
  for (const f of readdirSync(src)) {
    const m = /^(.+)@1x\.png$/.exec(f)
    if (!m) continue
    const id = m[1]
    const slotFile = join(assets, 'slots', `${id}.json`)
    if (!existsSync(slotFile)) continue
    const slot = JSON.parse(readFileSync(slotFile, 'utf8'))
    const cls = classes[slot.class]
    // A sheet of letters is no sprite: its letters go into the font, below.
    if (!cls || cls.sheet || cls.section) continue
    const from = join(src, f)
    const bytes = new Uint8Array(readFileSync(from))
    const r = await validate(bytes, { ...cls, id, bays: slot.bays })
    // Not ready yet (a blank canvas, only its base, or a rule broken): the app keeps its last good copy, if any.
    if (!r.ok || (slot.base && (await isBaseOnly(bytes, slot, cls, assets)))) {
      if (existsSync(join(out, `${id}.png`))) wanted.add(id)
      continue
    }
    wanted.add(id)
    const to = join(out, `${id}.png`)
    if (same(from, to)) continue
    copyFileSync(from, to)
    changed++
    console.log(`${time()}  ${id}`)
    if (id === 'icon.tomato') {
      copyFileSync(from, join(root, 'build', 'tomato@1x.png'))
      execFileSync(process.execPath, [join(root, 'scripts', 'make-icon.mjs')], { cwd: root, stdio: 'inherit' })
    }
  }
  if (font) {
    const { glyphs, missing } = await font.loadFont(assets)
    // Not all of it yet, or no longer (a letter rubbed out to draw it again): the app keeps what it has.
    if (!missing.length) {
      const bytes = Buffer.from(font.buildFont(glyphs))
      if (!existsSync(FONT) || !readFileSync(FONT).equals(bytes)) {
        writeFileSync(FONT, bytes)
        changed++
        console.log(`${time()}  font.mayorly.ttf, ${glyphs.size} letters`)
      }
    }
  }
  // A drawing removed from mayorly-assets leaves the app too.
  for (const f of readdirSync(out)) {
    const id = f.replace(/\.png$/, '')
    if (f.endsWith('.png') && !wanted.has(id)) {
      rmSync(join(out, f))
      changed++
      console.log(`${time()}  ${id} removed`)
    }
  }
  return changed
}

const n = await sync()
if (!watching) {
  console.log(n ? `${n} sprite${n === 1 ? '' : 's'} copied into the app` : 'The app has every sprite already')
  process.exit(0)
}
console.log(`Watching ${src}. Save in Aseprite; npm run web shows it at http://localhost:5199/?art`)
let timer = null
watch(src, () => {
  clearTimeout(timer)
  // Aseprite writes a file in more than one step: wait for it to settle.
  timer = setTimeout(() => void sync().catch((err) => console.error(err.message)), 200)
})
