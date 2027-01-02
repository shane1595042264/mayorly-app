import { afterEach, beforeEach, expect, it, vi } from 'vitest'

const device = vi.hoisted(() => ({
  file: null as unknown, sender: undefined as string | undefined, toast: vi.fn(), read: vi.fn(), write: vi.fn(),
}))
vi.mock('./platform', () => ({ native: false, web: false, API_URL: 'https://api.test', readText: device.read, writeJson: device.write }))
vi.mock('./account', () => ({ sessionToken: () => device.sender ?? null, sessionSender: () => device.sender }))
vi.mock('./toast', () => ({ showToast: device.toast }))

const shot = 'data:image/png;base64,WA=='
const tick = () => vi.advanceTimersByTimeAsync(0)
async function page(search = '') {
  vi.resetModules()
  const window = new EventTarget()
  vi.stubGlobal('window', window)
  vi.stubGlobal('location', { search })
  const feedback = await import('./feedback')
  const engine = { onForeground: vi.fn() }
  feedback.startFeedback(engine)
  await tick()
  return { ...feedback, window, engine }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.clearAllMocks()
  device.file = null
  device.sender = undefined
  device.read.mockImplementation(async () => device.file && JSON.stringify(device.file))
  device.write.mockImplementation(async (_file, rows) => { device.file = structuredClone(rows) })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('Send, Done, the page is ended, the app starts again and the network comes back', async () => {
  const filed: string[] = []
  const post = vi.fn().mockImplementationOnce(() => new Promise(() => {}))
    .mockRejectedValueOnce(new TypeError('offline')).mockImplementation(async (_, init) => {
      filed.push(JSON.parse(init.body).id)
      return Response.json({ key: 'MAYOR-123' })
    })
  vi.stubGlobal('fetch', post)
  const before = await page()
  before.openFeedback(shot)
  const saved = before.submitFeedback('The timer stopped', shot, 1)
  before.closeFeedback()
  const id = await saved
  await tick()
  expect(device.write).toHaveBeenCalledWith('feedback.json', [expect.objectContaining({ id, text: 'The timer stopped', screenshot: shot })])
  expect(post).toHaveBeenCalledTimes(1)
  const after = await page()
  expect(post).toHaveBeenCalledTimes(2)
  after.window.dispatchEvent(new Event('online'))
  await tick()
  expect(filed).toEqual([id])
  expect(post.mock.calls.every(([, init]) => JSON.parse(init.body).id === id)).toBe(true)
  expect(device.file).toEqual([])
  expect(device.toast).toHaveBeenCalledWith('Feedback filed as MAYOR-123')
})

it('wakes in front and offers a refused picture to change and send in its place', async () => {
  const post = vi.fn().mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(Response.json({ error: 'Too big' }, { status: 413 }))
    .mockResolvedValueOnce(Response.json({ key: 'MAYOR-2' }))
  vi.stubGlobal('fetch', post)
  const app = await page()
  const id = await app.submitFeedback('The timer stopped', shot)
  await tick()
  app.engine.onForeground(true)
  await tick()
  expect(device.file).toMatchObject([{ id, refused: 'Too big', screenshot: shot }])
  expect(device.toast).toHaveBeenCalledWith('Your feedback could not be filed', expect.objectContaining({ action: 'Open' }))
  device.toast.mock.calls[0][1].undo()
  expect(app.feedbackSheet()?.edit).toMatchObject({ id, text: 'The timer stopped', screenshot: shot, refused: 'Too big' })
  await app.submitFeedback('Changed', null, app.feedbackSheet()?.n, id)
  await tick()
  expect(device.file).toEqual([])
  expect(app.feedbackSheet()?.receipt?.key).toBe('MAYOR-2')
  expect(device.toast).toHaveBeenCalledTimes(1)
})

it.each(['?demo', '?fresh'])('keeps and sends nothing in %s', async (search) => {
  vi.stubGlobal('fetch', vi.fn())
  const app = await page(search)
  await expect(app.submitFeedback('Hello', null)).rejects.toThrow(/preview/)
  expect(device.read).not.toHaveBeenCalled()
  expect(device.write).not.toHaveBeenCalled()
  expect(fetch).not.toHaveBeenCalled()
})

it('leaves a file it cannot open alone, sends all the same, and reads it again in front', async () => {
  device.read.mockRejectedValue(new Error('unavailable'))
  const post = vi.fn().mockImplementation(async () => Response.json({ key: 'MAYOR-1' }))
  vi.stubGlobal('fetch', post)
  const app = await page()
  await app.submitFeedback('Hello', null)
  expect(post).toHaveBeenCalledOnce()
  expect(device.toast).toHaveBeenCalledWith('Feedback filed as MAYOR-1')
  expect(device.write).not.toHaveBeenCalled()
  device.read.mockResolvedValue(JSON.stringify([{ id: 'earlier-id', text: 'Earlier', failures: 0 }]))
  app.engine.onForeground(true)
  await tick()
  expect(JSON.parse(post.mock.calls[1][1].body)).toMatchObject({ id: 'earlier-id', text: 'Earlier' })
  expect(device.file).toEqual([])
})

it('is not stopped for good by a file that broke', async () => {
  device.read.mockResolvedValue('[{"id":"half')
  const post = vi.fn().mockImplementation(async () => Response.json({ key: 'MAYOR-1' }))
  vi.stubGlobal('fetch', post)
  const app = await page()
  await app.submitFeedback('Hello', null)
  await tick()
  expect(post).toHaveBeenCalledOnce()
  expect(device.file).toEqual([])
})

it('updates the open sheet in place and leaves a changed account out of the retry', async () => {
  const post = vi.fn().mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(Response.json({ key: 'MAYOR-3' }))
  vi.stubGlobal('fetch', post)
  const app = await page()
  device.sender = 'first'
  app.openFeedback()
  const id = await app.submitFeedback('Hello', null, app.feedbackSheet()?.n)
  expect(app.feedbackSheet()?.receipt).toEqual({ id })
  await tick()
  expect(app.feedbackSheet()?.receipt).toMatchObject({ id, waiting: true })
  expect(post.mock.calls[0][1].headers.Authorization).toBe('Bearer first')
  device.sender = 'second'
  app.engine.onForeground(true)
  await tick()
  expect(post.mock.calls[1][1].headers.Authorization).toBeUndefined()
  expect(app.feedbackSheet()?.receipt).toEqual({ id, key: 'MAYOR-3' })
  expect(device.toast).not.toHaveBeenCalled()
})
