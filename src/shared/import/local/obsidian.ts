import { readText } from '../text'
import { empty } from './common'
import { MOST_ROWS, type Here } from '../rows'

/** One note, with paths relative to its vault so links open on the right task list. */
export function obsidian(vault: string, path: string, text: string, here: Here) {
  const got = empty('markdown')
  const parts = path.split('/')
  const section = parts.pop()!.replace(/\.md$/i, '')
  const link = 'obsidian://open?vault=' + encodeURIComponent(vault) + '&file=' + encodeURIComponent(path)
  const indents: number[] = []
  let fence = ''
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    const code = /^\s*(```|~~~)/.exec(line)
    if (code) fence = fence === code[1] ? '' : fence || code[1]
    if (fence) continue
    const m = /^(\s*)[-*+]\s+\[([ xX-])\]\s+(.+)/.exec(line)
    if (!m) continue
    const level = m[1].replace(/\t/g, '    ').length
    while (indents.length && level <= indents.at(-1)!) indents.pop()
    const tags: string[] = []
    const title = m[3].replace(/\[(due|scheduled|start|created|completion|repeat|priority)::\s*([^\]]*)\]/gi,
      (_, name: string, v: string) => ` @${name.toLowerCase() === 'completion' ? 'done' : name}(${v.trim()}) `)
      .replace(/(^|\s)#([\p{L}\p{N}_/-]+)/gu, (_, space, tag) => { tags.push(tag); return space })
    const row = readText('- [ ] ' + title, path, here).rows[0]
    if (!row) continue
    row.done ||= m[2] !== ' '
    row.line = i + 1
    row.tags.push(...tags)
    row.group = parts[0] || vault
    row.section = section
    row.link = link
    if (indents.length) got.rows.at(-1)!.checklist.push({ text: row.title, done: row.done, depth: indents.length - 1 })
    else {
      got.rows.push(row)
      if (got.rows.length > MOST_ROWS) break
    }
    indents.push(level)
  }
  return got
}
