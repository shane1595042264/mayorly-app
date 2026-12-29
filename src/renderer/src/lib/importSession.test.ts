import { afterEach, expect, it, vi } from 'vitest'
import { APPS } from '../../../shared/import/apps'
import { ImportSession } from './importSession'

const pass = { verifier: 'private', challenge: 'public' }
const app = APPS[0]
afterEach(() => vi.useRealTimers())

function setup() {
  vi.useFakeTimers()
  const session = new ImportSession()
  let send: (code: string) => void = () => {}
  const start = vi.fn(() => new Promise<string>((resolve) => { send = resolve }))
  const claim = vi.fn(async (_verifier: string, code?: string): Promise<string | null> =>
    code === 'receipt' ? JSON.stringify({ from: 'todoist', items: [{ content: 'Water the plants' }] }) : null)
  const cancel = vi.fn()
  return { session, connection: { start, claim, cancel, enabled: async () => [] }, reply: () => send('receipt') }
}

it.each([true, false])('keeps the right card through closing and reopening the deck (welcome %s)', async (welcome) => {
  const { session, connection, reply } = setup()
  const render = vi.fn()
  const close = session.subscribe(render)
  session.start(connection, app, pass, welcome)
  expect(connection.start).toHaveBeenCalledWith('todoist', 'public')
  close()
  await vi.advanceTimersByTimeAsync(1500)
  expect(session.snapshot()).toMatchObject({ waiting: true, app, welcome })
  expect(connection.claim).toHaveBeenCalledWith('private', undefined)
  reply()
  await vi.advanceTimersByTimeAsync(1500)
  expect(render).toHaveBeenCalledTimes(1)
  expect(session.snapshot()).toMatchObject({ waiting: false, welcome, files: [{ name: 'Todoist', text: expect.stringContaining('Water') }] })
  expect(connection.claim).toHaveBeenLastCalledWith('private', 'receipt')
  session.clear()
  expect(session.snapshot()).toBeNull()
})

it('shows a refusal even when the browser never came back', async () => {
  const { session, connection } = setup()
  connection.claim.mockResolvedValueOnce('{"error":"Sign-in was cancelled."}')
  session.start(connection, app, pass, false)
  await vi.advanceTimersByTimeAsync(1500)
  expect(session.snapshot()).toMatchObject({ note: 'Sign-in was cancelled.', waiting: false })
  expect(connection.cancel).toHaveBeenCalledOnce()
})

it('drops late replies after Cancel or a closed sheet', async () => {
  const { session, connection, reply } = setup()
  session.start(connection, app, pass, false)
  session.clear()
  reply()
  connection.start.mockRejectedValueOnce(new Error('cancelled'))
  session.start(connection, app, pass, true)
  await vi.advanceTimersByTimeAsync(3000)
  expect(session.snapshot()).toBeNull()
  expect(connection.claim).not.toHaveBeenCalled()
  expect(connection.cancel).toHaveBeenCalledTimes(2)
})

it('stops waiting after ten minutes', async () => {
  const { session, connection } = setup()
  session.start(connection, app, pass, false)
  await vi.advanceTimersByTimeAsync(602000)
  expect(session.snapshot()?.note).toContain('expired')
  expect(connection.cancel).toHaveBeenCalledOnce()
})

it('can finish in the browser with its cookie and no callback code', async () => {
  const { session, connection } = setup()
  connection.claim.mockResolvedValueOnce('{"from":"todoist","items":[]}')
  session.start({ ...connection, start: () => {} }, app, pass, false)
  await vi.advanceTimersByTimeAsync(1500)
  expect(connection.claim).toHaveBeenCalledWith('private', undefined)
  expect(session.snapshot()?.files?.[0].name).toBe('Todoist')
})

it('ignores a claim that was still in flight when cancelled', async () => {
  const { session, connection } = setup()
  let respond = () => {}
  connection.claim.mockReturnValueOnce(new Promise((resolve) => {
    respond = () => resolve('{"from":"todoist","items":[]}')
  }))
  session.start(connection, app, pass, false)
  await vi.advanceTimersByTimeAsync(1500)
  session.clear()
  respond()
  await vi.advanceTimersByTimeAsync(1500)
  expect(session.snapshot()).toBeNull()
})
