import { expect, it } from 'vitest'
import { loopback } from './loopback'

it('listens on loopback for one import reply and returns a plain page', async () => {
  let page: Promise<string> | undefined
  let url = ''
  const code = await loopback({
    path: '/movein', done: 'Done.', wait: 3000,
    async open(port) {
      url = 'http://127.0.0.1:' + port
      expect((await fetch(url + '/other')).status).toBe(404)
      page = fetch(url + '/movein?code=made-up').then((r) => r.text())
    },
  })
  expect(code).toBe('made-up')
  const text = await page
  expect(text).toContain('Done.')
  expect(text).toContain('You can close this tab.')
  expect(text).not.toContain('made-up')
  await expect(fetch(url + '/movein?code=again')).rejects.toThrow()
})

it('still requires the Google state and closes on cancel or browser failure', async () => {
  const options = { path: '/callback' as const, state: 'right', done: 'Done.', wait: 3000 }
  await expect(loopback({ ...options, open: async (port) => {
    await fetch('http://127.0.0.1:' + port + '/callback?code=one&state=wrong')
  } })).rejects.toThrow('did not complete')
  const controller = new AbortController()
  await expect(loopback({ ...options, signal: controller.signal, open: async () => controller.abort() })).rejects.toThrow('cancelled')
  await expect(loopback({ ...options, open: async () => { throw Error() } })).rejects.toThrow('browser')
})
