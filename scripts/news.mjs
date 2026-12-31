// node scripts/news.mjs --version 0.6.1 --commit abc > mayorly-news.json
// node scripts/news.mjs --text
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'

// Early Node 23 has the same TypeScript reader as 22.18, behind a flag.
if (process.features.typescript === false) {
  const run = spawnSync(process.execPath, ['--experimental-strip-types', ...process.argv.slice(1)], { stdio: 'inherit' })
  process.exit(run.status ?? 1)
}
const { COMPUTERS, EVERYONE, newest, parseSections, wordsFor } = await import('../src/shared/notes.ts')

const heading = {
  mac: 'On a Mac', windows: 'On Windows', linux: 'On Linux', iphone: 'On an iPhone', duo: 'On an iPhone Duo',
  android: 'On Android', web: 'In a browser', watch: 'On Apple Watch', vision: 'On Vision Pro',
}

function title(names) {
  if (names.size === EVERYONE.length) return 'Everywhere'
  const computers = COMPUTERS.every((name) => names.has(name))
  const parts = computers ? ['On a computer'] : []
  for (const name of EVERYONE) {
    if (!names.has(name) || (computers && COMPUTERS.includes(name)) || (name === 'duo' && names.has('iphone'))) continue
    parts.push(heading[name])
  }
  return new Intl.ListFormat('en').format(parts.map((s, i) => i ? s[0].toLowerCase() + s.slice(1) : s))
}

// A wording shared by several devices gets one heading naming all of them.
function text(section) {
  const byText = new Map()
  for (const line of section?.lines ?? []) {
    for (const name of EVERYONE) {
      const words = wordsFor(line, [name])
      if (!words) continue
      if (!byText.has(words)) byText.set(words, new Set())
      byText.get(words).add(name)
    }
  }
  const groups = new Map()
  for (const [words, names] of byText) {
    const label = title(names)
    if (!groups.has(label)) groups.set(label, [])
    groups.get(label).push(`- ${words}`)
  }
  const under = [...groups].map(([label, lines]) => [`### ${label}`, '', ...lines].join('\n'))
  return [section?.title.text && `## ${section.title.text}`, ...under].filter(Boolean).join('\n\n')
}

const { values } = parseArgs({ options: { version: { type: 'string' }, commit: { type: 'string' }, text: { type: 'boolean' } } })
const { version, commit } = values
const sections = newest(parseSections(readFileSync('NOTES.md', 'utf8')))
if (values.text) console.log(text(sections[0]))
else if (version && commit) console.log(JSON.stringify({ version, commit, sections }))
else {
  console.error('Use --version and --commit, or --text.')
  process.exitCode = 1
}
