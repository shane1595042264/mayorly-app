import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { marksOf } from '../shared/notes'
import { readNews } from './readnews'

const file = () => join(mkdtempSync(join(tmpdir(), 'mayorly-news-')), 'notes.json')
const news = [{ title: 'Latest', lines: ['One.', 'Two.'] }, { title: 'Earlier', lines: ['Old.'] }]

it.each([{ seen: 'abc', at: 'today' }, { commit: 'abc' }, { marks: [0] }])('reads %j as a computer from before marks', (before) => {
  const path = file()
  writeFileSync(path, JSON.stringify(before))
  const card = readNews(path, news, false)
  expect(card.pending()).toEqual([news[0]])
  expect(readNews(path, news, false).pending()).toEqual([news[0]])
  card.close()
  expect(card.pending()).toEqual([])
  expect(JSON.parse(readFileSync(path, 'utf8')).marks).toEqual(marksOf(news))
  expect(readNews(path, news, false).pending()).toEqual([])
})

it('counts a first run as read, catches up across builds and keeps marks even across a build with no notes', () => {
  const path = file()
  expect(readNews(path, news, true).pending()).toEqual([])
  expect(readNews(path, [], false).pending()).toEqual([])
  const newSection = { title: 'New', lines: ['Three.'] }
  const later = [newSection, { title: 'Latest', lines: ['One.', 'Four.'] }, news[1]]
  const card = readNews(path, later, false)
  expect(card.pending()).toEqual([newSection, { title: 'Latest', lines: ['Four.'] }])
  card.close()
  expect(readNews(path, news, false).pending()).toEqual([])
})
