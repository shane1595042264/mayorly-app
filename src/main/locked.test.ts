import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ powerMonitor: {} }))
const { consoleLocked } = await import('./locked')

const plist = (flag: string) => `<plist version="1.0"><dict>
	<key>IOConsoleSecurityInterest</key>
	<string>IOCommand is not serializable</string>
	${flag}
	<key>IOConsoleUsers</key><array/></dict></plist>`

describe('a launch behind a locked screen', () => {
  it('is known from the console\'s state, or not at all', () => {
    expect(consoleLocked(plist('<key>IOConsoleLocked</key>\n\t<true/>'))).toBe(true)
    expect(consoleLocked(plist('<key>IOConsoleLocked</key>\n\t<false/>'))).toBe(false)
    expect(consoleLocked(plist(''))).toBeNull()
    expect(consoleLocked('')).toBeNull()
  })
})

it('keeps a Linux lock across a missing reading and stops polling on quit', async () => {
  const { loginLocked, watchLock } = await import('./locked')
  expect(['yes\n', 'no', '', 'unknown'].map(loginLocked)).toEqual([true, false, null, null])
  vi.useFakeTimers()
  try {
    const values = [true, null, true, false, true]
    const heard: boolean[] = []
    const stop = watchLock((v) => heard.push(v), async () => values.shift() ?? null)
    await vi.advanceTimersByTimeAsync(36_000)
    stop()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(heard).toEqual([true, false])
  } finally {
    vi.useRealTimers()
  }
})
