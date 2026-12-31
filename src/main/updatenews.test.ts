import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { parseSections } from '../shared/notes'
import { updateNews } from './updatenews'

const version = '0.6.1'
const sections = parseSections('## Now\n- Ready. <!-- windows -->')
const file = { version, commit: 'abc', sections }

beforeEach(() => void vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('waits for the exact release once, including while another look is in flight', async () => {
  const fetch = vi.fn(async () => Response.json(file))
  const news = updateNews(fetch)
  const loading = news.load(version)
  expect(news.get(version)).toBeUndefined()
  await news.load(version)
  await loading
  await news.load(version)
  expect(fetch).toHaveBeenCalledOnce()
  expect(fetch).toHaveBeenCalledWith('https://github.com/shane1595042264/mayorly-app/releases/download/v0.6.1/mayorly-news.json', expect.objectContaining({ signal: expect.any(AbortSignal) }))
  expect(news.get(version)).toEqual(sections)
  expect(news.get('0.6.2')).toBeUndefined()
})

it('retries a missing asset and a broken answer, and keeps an empty release distinct from a failure', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 })).mockResolvedValueOnce(new Response('bad')).mockResolvedValueOnce(Response.json({ ...file, sections: [] }))
  const news = updateNews(fetch)
  const load = news.load(version)
  await vi.advanceTimersByTimeAsync(1000)
  await load
  expect(news.get(version)).toEqual([])
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('stops after failed tries, including the wrong release, and never fetches an invalid version', async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new Error('offline')).mockImplementation(async () => Response.json({ ...file, version: '0.6.2' }))
  const news = updateNews(fetch)
  const load = news.load(version)
  await vi.runAllTimersAsync()
  await load
  await news.load(version)
  await news.load('../latest')
  expect(news.get(version)).toBeNull()
  expect(fetch).toHaveBeenCalledTimes(3)
})

it('aborts slow reads within ten seconds altogether', async () => {
  const signals: AbortSignal[] = []
  const fetch = vi.fn(async (_url: string, { signal }: RequestInit) => {
    signals.push(signal!)
    return { ok: true, json: () => new Promise(() => {}) }
  })
  const news = updateNews(fetch)
  const load = news.load(version)
  await vi.advanceTimersByTimeAsync(10_000)
  expect(news.get(version)).toBeNull()
  expect(signals.every((s) => s.aborted)).toBe(true)
  await load
  expect(fetch).toHaveBeenCalledTimes(3)
})
