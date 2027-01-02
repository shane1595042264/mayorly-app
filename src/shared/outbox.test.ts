import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { FeedbackError, type FeedbackSent } from './feedback'
import { makeOutbox, type PendingFeedback } from './outbox'

const draft = { text: 'It stopped', screenshot: 'data:image/png;base64,WA==' }
const ticket = { key: 'MAYOR-123' }
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
beforeEach(() => { vi.useFakeTimers() })
afterEach(() => vi.useRealTimers())

function device() {
  let disk: PendingFeedback[] = []
  let n = 0
  const write = vi.fn(async (rows: PendingFeedback[]) => { disk = structuredClone(rows) })
  const send = vi.fn(async (_: PendingFeedback): Promise<FeedbackSent> => ticket)
  const said = vi.fn()
  const start = () => makeOutbox({
    read: async () => structuredClone(disk), write, send, said,
    now: Date.now, newId: () => 'feedback-' + ++n, later: (ms, fn) => setTimeout(fn, ms),
  })
  return { write, send, said, start, disk: () => disk }
}

it('writes before sending and finishes even with the sheet gone', async () => {
  const d = device()
  let finish!: (r: FeedbackSent) => void
  d.send.mockImplementationOnce((x) => {
    expect(d.disk()).toEqual([x])
    return new Promise((done) => { finish = done })
  })
  const id = await d.start().put(draft)
  await tick()
  expect(d.disk()[0]).toMatchObject({ ...draft, id })
  finish(ticket)
  await tick()
  expect(d.disk()).toEqual([])
  expect(d.said).toHaveBeenCalledWith({ kind: 'filed', id, ...ticket })
})

it('keeps the id across a restart in the middle, sending the oldest alone', async () => {
  const d = device()
  const first = d.start()
  d.send.mockImplementationOnce(() => new Promise(() => {}))
  const ids = await Promise.all([first.put(draft), first.put({ text: 'two' })])
  await tick()
  expect(d.send).toHaveBeenCalledTimes(1)
  expect(d.disk().map((x) => x.id)).toEqual(ids)
  const next = d.start()
  next.wake()
  next.wake()
  await tick()
  expect(d.send.mock.calls.map(([x]) => x.id)).toEqual([ids[0], ...ids])
  expect(d.disk()).toEqual([])
})

it('waits longer after each failure, wakes at once and ignores old timers', async () => {
  const d = device()
  const box = d.start()
  d.send.mockRejectedValue(new FeedbackError('Offline', true))
  await box.put(draft)
  await tick()
  for (const delay of [5000, 30000, 120000, 600000, 3600000, 3600000]) {
    const count = d.send.mock.calls.length
    await tick(delay - 1)
    expect(d.send).toHaveBeenCalledTimes(count)
    await tick(1)
    expect(d.send).toHaveBeenCalledTimes(count + 1)
  }
  expect(d.send.mock.calls.every(([x]) => x.text === draft.text)).toBe(true)
  d.send.mockResolvedValue(ticket)
  box.wake()
  await tick()
  expect(d.disk()).toEqual([])
  await tick(3600000)
  expect(d.send).toHaveBeenCalledTimes(8)
})

it('tries a new one at once, and lets nobody wait behind one that is never taken', async () => {
  const d = device()
  const box = d.start()
  d.send.mockImplementation(async (x) => {
    if (x.text === draft.text) throw new FeedbackError('The server answered 502', true)
    return ticket
  })
  await box.put(draft)
  await tick(5000 + 30_000 + 120_000 + 600_000)
  // Its next turn is an hour away.
  const count = d.send.mock.calls.length
  await box.put({ text: 'two' })
  await tick()
  expect(d.send.mock.calls.slice(count).map(([x]) => x.text)).toEqual(['two', draft.text])
  expect(d.disk()).toMatchObject([{ text: draft.text }])
})

it('keeps a refused picture and reason past a restart, lets others go, and replaces or discards only on request', async () => {
  const d = device()
  d.send.mockRejectedValueOnce(new FeedbackError('Too big', false))
  const box = d.start()
  const id = await box.put(draft)
  await box.put({ text: 'two' })
  await tick()
  const next = d.start()
  next.wake()
  await tick(3600000)
  expect(d.disk()).toMatchObject([{ id, ...draft, refused: 'Too big' }])
  expect(d.send).toHaveBeenCalledTimes(2)
  d.send.mockRejectedValueOnce(new FeedbackError('No', false))
  const changed = await next.put({ text: 'changed' }, id)
  await tick()
  expect(d.disk()).toMatchObject([{ id: changed, text: 'changed', refused: 'No' }])
  await next.discard(changed)
  expect(d.disk()).toEqual([])
})

it('sends there and then what it cannot write down, and says so when that fails too', async () => {
  const d = device()
  const box = d.start()
  d.write.mockRejectedValueOnce(new Error('full'))
  const id = await box.put(draft)
  expect(d.said).toHaveBeenCalledWith({ kind: 'filed', id, ...ticket })
  d.write.mockRejectedValueOnce(new Error('full'))
  d.send.mockRejectedValueOnce(new FeedbackError('The server could not be reached', true))
  await expect(box.put(draft)).rejects.toThrow('The server could not be reached')
  // Nothing of it is left anywhere, so whoever wrote it still has the words in the box.
  expect([d.disk(), box.current()]).toEqual([[], []])
})

it('is held up by no file that cannot be opened, nor by one that makes no sense', async () => {
  const d = device()
  let read: () => Promise<PendingFeedback[] | null> = async () => { throw new Error('no right to') }
  const box = makeOutbox({ read: () => read(), write: d.write, send: d.send, said: d.said, now: Date.now, newId: () => 'feedback-x', later: (ms, fn) => setTimeout(fn, ms) })
  await box.put(draft)
  expect(d.send).toHaveBeenCalledTimes(1)
  // What is in it may still be read one day.
  expect(d.write).not.toHaveBeenCalled()
  read = async () => [{ text: 'no id' }, { ...draft, id: 'feedback-old', failures: 2 }, 7] as never
  box.wake()
  await tick()
  expect(d.send.mock.calls.map(([x]) => x.id)).toEqual(['feedback-x', 'feedback-old'])
})

it('refuses the twenty-first', async () => {
  const d = device()
  const box = d.start()
  d.send.mockImplementation(() => new Promise(() => {}))
  await Promise.all(Array.from({ length: 20 }, () => box.put(draft)))
  await expect(box.put(draft)).rejects.toThrow(/20/)
  expect(d.disk()).toHaveLength(20)
})

it('retries a failed receipt write without filing again or losing the next draft', async () => {
  const d = device()
  const box = d.start()
  d.send.mockImplementationOnce(async () => {
    d.write.mockRejectedValueOnce(new Error('disk full'))
    return ticket
  })
  const id = await box.put(draft)
  await tick()
  expect(d.disk()).toMatchObject([{ id }])
  await box.put({ text: 'two' })
  await tick(5000)
  expect(d.send.mock.calls.map(([row]) => row.text)).toEqual([draft.text, 'two'])
  expect(d.disk()).toEqual([])
  expect(d.said).toHaveBeenCalledWith({ kind: 'filed', id, ...ticket })
})
