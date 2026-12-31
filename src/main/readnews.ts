import { readFileSync } from 'node:fs'
import type { BuildNotes } from '../shared/bridge'
import { remembered, seenMarks, unread } from '../shared/notes'
import { replace } from './whole'

// A card closed here has no bearing on a second computer, even on the same account.
export function readNews(file: string, news: BuildNotes[], fresh: boolean) {
  let marks: string[] | null = null
  try {
    marks = seenMarks(JSON.parse(readFileSync(file, 'utf8')))
  } catch {
    // No file yet, or one that cannot be read. Start with the newest section.
  }
  let pending = unread(news, marks)
  const close = () => {
    pending = []
    marks = remembered(marks, news)
    try {
      replace(file, JSON.stringify({ marks }))
    } catch (err) {
      console.warn('[notes] could not write notes.json:', err)
    }
  }
  if (fresh) close()
  return { pending: () => pending, seen: () => marks, close }
}
