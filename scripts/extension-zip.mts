// The Mayorly extension for the Chrome Web Store and for anyone to download: the same files the app
// writes, with no token and with the icons
// (the extension asks the app on this computer for it at /pair). Every release attaches it as
// mayorly-chrome-extension.zip, and shanejli.com/mayorly/download/extension sends people there.
// The Chrome Web Store's copy carries its version in its name (mayorly-chrome-extension-store-1.13.0.zip),
// so the file picked for an upload says which version it is.
//
//   node --experimental-strip-types scripts/extension-zip.mts [out.zip]    (and out-store-<version>.zip, for the store)
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { extensionFiles, ICON_SIZES, MANIFEST } from '../src/main/extension.ts'

const out = resolve(process.argv[2] ?? 'dist/mayorly-chrome-extension.zip')
const eye = readFileSync(new URL('../src/main/stream-eye.js', import.meta.url), 'utf8')
const dir = join(mkdtempSync(join(tmpdir(), 'mayorly-ext-')), 'mayorly-chrome-extension')
mkdirSync(dir, { recursive: true })
for (const [name, text] of Object.entries(extensionFiles(eye, '', true))) writeFileSync(join(dir, name), text)
mkdirSync(join(dir, 'icons'))
for (const n of ICON_SIZES) copyFileSync(new URL(`../build/extension/icon${n}.png`, import.meta.url), join(dir, 'icons', `${n}.png`))
mkdirSync(resolve(out, '..'), { recursive: true })
rmSync(out, { force: true })
// The folder itself goes in the zip, so unzipping makes one folder to pick in Load unpacked.
execFileSync('zip', ['-qr', '-X', out, 'mayorly-chrome-extension'], { cwd: resolve(dir, '..') })
// The Chrome Web Store wants manifest.json at the top of its zip: the same files, flat, beside it.
const store = out.replace(/\.zip$/, `-store-${MANIFEST.version}.zip`)
rmSync(store, { force: true })
execFileSync('zip', ['-qr', '-X', store, '.'], { cwd: dir })
console.log(out)
console.log(store)
