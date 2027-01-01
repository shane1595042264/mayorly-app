// The extension as it was at each commit, packed for src/main/olderextension.fixture.ts: a new Mayorly has to get on with what
// people still have from the Chrome Web Store, and the tests run with exactly that. From the commits the store's versions were
// made of, never from files that changed since; the ones nobody has any more go.
//
//   node scripts/older-extension.mjs 723a35f7 53b7ea8c          the newest last
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const commits = process.argv.slice(2)
if (!commits.length) {
  console.log('Which commits? The ones the versions in the store were made of.')
  process.exit(2)
}
const at = (commit, file) => execFileSync('git', ['show', `${commit}:${file}`], { encoding: 'utf8', maxBuffer: 1 << 26 })
const rows = (text) => gzipSync(text, { level: 9 }).toString('base64').match(/.{1,160}/g).map((r) => `      '${r}',`).join('\n')
const folder = mkdtempSync(join(tmpdir(), 'older-'))
try {
  const all = []
  for (const commit of commits) {
    const file = join(folder, `${all.length}.mts`)
    writeFileSync(file, at(commit, 'src/main/extension.ts'))
    const { BACKGROUND, MANIFEST } = await import(pathToFileURL(file))
    all.push(`  {\n    version: '${MANIFEST.version}',\n    eye: open([\n${rows(at(commit, 'src/main/stream-eye.js'))}\n    ]),\n    background: open([\n${rows(BACKGROUND)}\n    ]),\n  },`)
    console.log(`${MANIFEST.version} from ${commit}`)
  }
  writeFileSync(new URL('../src/main/olderextension.fixture.ts', import.meta.url), `import { gunzipSync } from 'node:zlib'

// The extensions people may still have from the Chrome Web Store, each with its eye and its worker, packed: a new one takes hours
// to days to reach everybody, and until then a new Mayorly has to get on with these. Made by scripts/older-extension.mjs from the
// commits they were made of, never by hand. The newest is the last.

const open = (rows: string[]) => gunzipSync(Buffer.from(rows.join(''), 'base64')).toString('utf8')

export const IN_THE_STORE = [
${all.join('\n')}
]
`)
} finally {
  rmSync(folder, { recursive: true, force: true })
}
