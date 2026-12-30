import { expect, it } from 'vitest'
import { download } from './download'

it('selects the desktop installer, preferring an explicit processor over the browser name', () => {
  expect(download('Macintosh; Intel Mac OS X')?.file).toBe('mac')
  expect(download('Macintosh; Intel Mac OS X', 'x86')?.file).toBe('mac-intel')
  expect(download('Windows NT 10.0; Win64; x64')?.file).toBe('windows')
  expect(download('Linux x86_64')?.file).toBe('linux')
  expect(download('Linux aarch64')?.file).toBe('linux-arm')
  expect(download('Linux', 'arm')?.file).toBe('linux-arm')
  for (const agent of ['iPhone like Mac OS', 'Macintosh Mobile', 'Linux; Android 13', 'CrOS', '']) expect(download(agent)).toBeNull()
})
