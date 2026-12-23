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
