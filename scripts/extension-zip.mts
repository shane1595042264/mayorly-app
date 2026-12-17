// The Mayorly extension for anyone to download: the same files the app writes, with no token
// (the extension asks the app on this computer for it at /pair). Every release attaches it as
// mayorly-chrome-extension.zip, and shanejli.com/mayorly/download/extension sends people there.
//
//   node --experimental-strip-types scripts/extension-zip.mts [out.zip]
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { extensionFiles } from '../src/main/extension.ts'

const out = resolve(process.argv[2] ?? 'dist/mayorly-chrome-extension.zip')
const eye = readFileSync(new URL('../src/main/stream-eye.js', import.meta.url), 'utf8')
const dir = join(mkdtempSync(join(tmpdir(), 'mayorly-ext-')), 'mayorly-chrome-extension')
mkdirSync(dir, { recursive: true })
for (const [name, text] of Object.entries(extensionFiles(eye, ''))) writeFileSync(join(dir, name), text)
mkdirSync(resolve(out, '..'), { recursive: true })
rmSync(out, { force: true })
// The folder itself goes in the zip, so unzipping makes one folder to pick in Load unpacked.
execFileSync('zip', ['-qr', '-X', out, 'mayorly-chrome-extension'], { cwd: resolve(dir, '..') })
console.log(out)
