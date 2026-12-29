import { createHash } from 'node:crypto'
import { strToU8, zipSync } from 'fflate'
import { afterEach, expect, it, vi } from 'vitest'
import { backTo } from './back'
import { cancelHere, forAndroid, notificationId, ourAction } from './channels'
import { pageBack, setPage } from './pages'
import { googleSignIn, phoneCode, phoneImports } from './google'

const phone = vi.hoisted(() => ({ available: vi.fn(() => true), start: vi.fn(), get: vi.fn(), write: vi.fn(), pending: vi.fn(), cancel: vi.fn() }))
vi.mock('./android', () => ({ android: true }))
vi.mock('./platform', () => ({ native: true, android: true, web: false, API_URL: 'https://api.test' }))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isPluginAvailable: phone.available },
  registerPlugin: () => ({ start: phone.start }),
  CapacitorHttp: { get: phone.get },
}))
vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: { getPending: phone.pending, cancel: phone.cancel } }))
vi.mock('../shared/build', () => ({ BUILD: { commit: '1234567', version: '0.2.1', builtAt: 10 } }))
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Library: 'LIBRARY' },
  Filesystem: {
    writeFile: phone.write, rmdir: async () => {},
    getUri: async ({ path }: { path: string }) => ({ uri: `file:///data/files/${path}` }),
  },
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.clearAllMocks()
})

it('keeps the verifier out of the browser, then claims the returned code with it', async () => {
  phone.start.mockResolvedValue({ url: 'mayorly://signed-in?code=one' })
  const { body, path } = await googleSignIn()
  expect(path).toBe('/phone/claim')
  expect(body.code).toBe('one')
  const challenge = createHash('sha256').update(body.verifier!).digest('base64url')
  expect(phone.start).toHaveBeenCalledWith({ url: `https://api.test/phone/signin?challenge=${challenge}`, callbackScheme: 'mayorly' })
  phone.start.mockResolvedValue({ url: 'mayorly://other?code=one' })
  await expect(googleSignIn()).rejects.toThrow()
})

it('uses the import callback only for imports and treats closing the sheet as cancel', async () => {
  const url = 'https://api.test/movein/todoist/start'
  phone.start.mockResolvedValueOnce({ url: 'mayorly://movein?code=one' })
  expect(await phoneCode(url, 'movein')).toBe('one')
  expect(phone.start).toHaveBeenCalledWith({ url, callbackScheme: 'mayorly' })
  phone.start.mockResolvedValueOnce({ url: 'mayorly://signed-in?code=one' })
  await expect(phoneCode(url, 'movein')).rejects.toThrow('did not complete')
  phone.start.mockRejectedValueOnce({ code: 'CANCELLED' })
  await expect(phoneCode(url, 'movein')).rejects.toThrow('cancelled')
})

it('handles Back from the top down and remembers the page under another', () => {
  expect(backTo(true, true, 'desk')).toBe('sheet')
  expect(backTo(false, true, 'ledgers')).toBe('selection')
  expect(backTo(false, false, 'ledgers')).toBe('page')
  setPage({ kind: 'record' })
  setPage({ kind: 'past', side: 'trash', words: '' })
  setPage({ kind: 'past', side: 'cleared', words: 'a' })
  expect([pageBack(), pageBack(), pageBack()]).toEqual([true, true, false])
  expect(backTo(false, false, 'couch')).toBe('desk')
  expect(backTo(false, false, 'desk')).toBe('leave')
})

it('uses raw resource names, preserves actions and rejects foreign intent extras', () => {
  vi.stubGlobal('localStorage', { getItem: () => 'own' })
  for (const name of ['rest-over', 'focus-done', 'eyes-away', 'eyes-back']) {
    const n = forAndroid({ id: 1, title: 'A', body: 'B', schedule: { at: new Date(), allowWhileIdle: true }, sound: name + '.wav', actionTypeId: 'end.start', extra: { kind: 'end.start' } }, 'own')
    expect(n).toMatchObject({ channelId: name.replace('-', '_'), isExactNotification: true, smallIcon: 'ic_status', schedule: { allowWhileIdle: true }, actionTypeId: 'end.start' })
    expect(ourAction(n.extra)).toBe(true)
    expect(ourAction({ stamp: 'foreign' })).toBe(false)
  }
})

it('takes a verified zip for its Android shell, even when the outer release lists only iOS', async () => {
  const values = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => values.get(k), setItem: (k: string, v: string) => values.set(k, v) })
  vi.stubGlobal('__ANDROID_SHELL__', 'ours')
  const updater = await import('./updater')
  expect(updater.SHELL).toBe('ours')
  expect(updater.apkOf('0.2.2')).toBe('https://github.com/shane1595042264/mayorly-app/releases/download/v0.2.2/Mayorly-0.2.2.apk')
  for (const android of ['other', 'ours']) {
    const zip = zipSync({ 'index.html': strToU8('hello'), 'phone.json': strToU8(JSON.stringify({ android })) })
    const manifest = { shell: 'ios', file: 'phone.zip', version: '0.2.2', commit: '7654321', builtAt: 20, sha256: createHash('sha256').update(zip).digest('hex') }
    phone.get.mockResolvedValueOnce({ status: 200, data: manifest }).mockResolvedValueOnce({ status: 200, data: Buffer.from(zip).toString('base64') })
    await updater.checkForUpdate()
    if (android !== 'ours') expect(phone.write).not.toHaveBeenCalled()
  }
  expect(JSON.parse(values.get('mayorly.ota')!).staged).toMatchObject({ shell: 'ours', path: '/data/files/snapshots/7654321' })
})

it('replaces a schedule without recycling a just delivered card or cancelling another kind', async () => {
  const first = notificationId(1001, new Date(1_800_000_120_000))
  const second = notificationId(1001, new Date(1_800_000_420_000))
  expect(first).not.toBe(second)
  expect(second).toBeLessThan(2 ** 31)
  phone.pending.mockResolvedValue({ notifications: [{ id: second }, { id: second + 200 }] })
  await cancelHere([1001])
  expect(phone.cancel).toHaveBeenCalledWith({ notifications: [{ id: second }] })
})

it('offers no native sign-ins without the sheet and claims with both secrets when available', async () => {
  const fetch = vi.fn(async () => Response.json({ apps: ['todoist'] }))
  vi.stubGlobal('fetch', fetch)
  phone.available.mockReturnValueOnce(false)
  expect(await phoneImports().enabled()).toEqual([])
  expect(fetch).not.toHaveBeenCalled()
  const connection = phoneImports()
  expect(await connection.enabled()).toEqual(['todoist'])
  phone.start.mockResolvedValueOnce({ url: 'mayorly://movein?code=receipt' })
  const code = await connection.start('todoist', 'public')
  expect(phone.start).toHaveBeenCalledWith({ url: 'https://api.test/movein/todoist/start?c=public&back=app', callbackScheme: 'mayorly' })
  await connection.claim('private', code || undefined)
  expect(fetch).toHaveBeenLastCalledWith('https://api.test/movein/claim', expect.objectContaining({
    body: JSON.stringify({ verifier: 'private', code: 'receipt' }),
  }))
})
