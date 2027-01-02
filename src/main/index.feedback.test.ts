import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FeedbackError, type FeedbackSent } from '../shared/feedback'
import { desktopFeedback } from './feedback'

let dir: string
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const draft = { text: 'The line vanished', screenshot: 'data:image/png;base64,WA==' }
const ticket = { key: 'MAYOR-123' }
const read = () => JSON.parse(readFileSync(join(dir, 'feedback.json'), 'utf8'))

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'feedback-'))
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  rmSync(dir, { recursive: true })
})

it('answers the card with a quick ticket and keeps the file private', async () => {
  const say = vi.fn()
  const shell = desktopFeedback(dir, async (row) => {
    expect(read()).toEqual([row])
    return ticket
  }, say)
  const saved = vi.fn()
  await expect(shell.submit(draft, undefined, saved)).resolves.toEqual(ticket)
  expect(saved).toHaveBeenCalledOnce()
  expect(read()).toEqual([])
  if (process.platform !== 'win32') expect(statSync(join(dir, 'feedback.json')).mode & 0o777).toBe(0o600)
  expect(say).not.toHaveBeenCalled()
})

it.each(['closed', 'slow'])('leaves a %s reply to the pet', async (why) => {
  const say = vi.fn()
  let finish!: (r: FeedbackSent) => void
  const shell = desktopFeedback(dir, () => new Promise((done) => { finish = done }), say)
  const result = shell.submit(draft, undefined, (id) => { if (why === 'closed') shell.left(id) })
  await tick(why === 'closed' ? 0 : 3000)
  await expect(result).resolves.toEqual({ waits: 'sending' })
  expect(read()).toMatchObject([draft])
  finish(ticket)
  await tick()
  expect(say).toHaveBeenCalledWith('Feedback filed as MAYOR-123')
  expect(read()).toEqual([])
})

it('reports an outage and lets a refusal after launch be edited or discarded', async () => {
  const say = vi.fn()
  const first = desktopFeedback(dir, async () => { throw new FeedbackError('Offline', true) }, say)
  await expect(first.submit(draft)).resolves.toEqual({ waits: 'connection' })
  const shell = desktopFeedback(dir, async () => { throw new FeedbackError('Too big', false) }, say)
  shell.wake()
  await tick()
  const [row] = await shell.pending()
  expect(row).toMatchObject({ ...draft, refused: 'Too big' })
  expect(say).toHaveBeenCalledWith(expect.stringContaining('History'), true)
  await expect(shell.submit({ text: 'Again' }, row.id)).rejects.toThrow('Too big')
  expect(read()).toMatchObject([{ text: 'Again' }])
  await shell.discard(read()[0].id)
  expect(read()).toEqual([])
})
