import { expect, it } from 'vitest'
import { DOWNLOAD_GROUPS, EXTENSION_DOWNLOAD, download } from './download'

it('selects the desktop installer, preferring an explicit processor over the browser name', () => {
  expect(download('Macintosh; Intel Mac OS X')).toEqual({ os: 'mac', name: 'Mac', file: 'mac', intelAlso: true })
  expect(download('Macintosh; Intel Mac OS X', 'arm')).toEqual({ os: 'mac', name: 'Mac', file: 'mac', intelAlso: false })
  expect(download('Macintosh; Intel Mac OS X', 'x86')).toEqual({ os: 'mac', name: 'Mac', file: 'mac-intel', intelAlso: false })
  expect(download('Macintosh; Intel Mac OS X', '', 1)).toEqual({ os: 'mac', name: 'Mac', file: 'mac', intelAlso: true })
  expect(download('Windows NT 10.0; Win64; x64')).toEqual({ os: 'windows', name: 'Windows', file: 'windows', intelAlso: false })
  expect(download('Windows NT 10.0; ARM64', 'arm')).toEqual({ os: 'windows', name: 'Windows', file: 'windows', intelAlso: false })
  expect(download('Linux x86_64')).toEqual({ os: 'linux', name: 'Linux', file: 'linux', intelAlso: false })
  expect(download('Linux aarch64')).toEqual({ os: 'linux', name: 'Linux', file: 'linux-arm', intelAlso: false })
  expect(download('Linux', 'arm')).toEqual({ os: 'linux', name: 'Linux', file: 'linux-arm', intelAlso: false })
  expect(download('Linux aarch64', 'x86')).toEqual({ os: 'linux', name: 'Linux', file: 'linux', intelAlso: false })
})

it('returns null for phones, tablets, iPads in desktop mode, Chromebooks and unknown agents', () => {
  for (const agent of ['iPhone like Mac OS', 'Macintosh Mobile', 'iPad', 'iPod', 'Linux; Android 13', 'CrOS', '']) {
    expect(download(agent), agent).toBeNull()
  }
  expect(download('Macintosh; Intel Mac OS X 10_15_7', '', 5)).toBeNull()
  expect(download('Macintosh; Intel Mac OS X 10_15_7', 'arm', 2)).toBeNull()
})

it('lists all desktop files and the Chrome extension', () => {
  const files = [...DOWNLOAD_GROUPS.flatMap((g) => [g.primary, ...g.others]), EXTENSION_DOWNLOAD].map((i) => i.file)
  expect(files).toEqual([
    'mac', 'mac-intel',
    'windows', 'windows-portable',
    'linux', 'linux-deb', 'linux-arm', 'linux-arm-deb',
    'extension',
  ])
})
