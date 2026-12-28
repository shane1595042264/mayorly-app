import { EventEmitter } from 'node:events'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// E2E_GRAB: a folder for the helper's script and a window of the test at the end, on a computer nobody is at (CI's
// Windows runner): it reads what is selected in whatever is in front.
const { E2E_GRAB } = process.env

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '/nowhere' }, systemPreferences: { isTrustedAccessibilityClient: () => true } }))
vi.mock('./log', () => ({ log: { info: vi.fn(), warn: vi.fn() } }))
vi.mock('./agents', () => ({ AGENT_DIR: process.env.E2E_GRAB ?? '/nowhere' }))
const { grabbed, grabber, NOT_ALLOWED } = await import('./grab')
const { log } = await import('./log')

const FERNS = 'https://garden.example/ferns'

/** A helper that says these, one for each line it is asked with; after them nothing. */
function helper(answers: unknown[], first: unknown = { ready: true }) {
  const h = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), killed: false, asked: 0, kill: () => ((h.killed = true), h.emit('exit', 0, null), true) })
  if (first) h.stdout.write(`${JSON.stringify(first)}\n`)
  h.stdin.on('data', () => {
    const a = answers[h.asked++]
    if (a !== undefined) h.stdout.write(`${typeof a === 'string' ? a : JSON.stringify(a)}\n`)
  })
  return h
}
const with_ = (h: ReturnType<typeof helper>[], more: Partial<Parameters<typeof grabber>[0]> = {}) => {
  let n = 0
  return grabber({ mac: true, allowed: () => true, start: () => h[n++] as unknown as ChildProcess, ...more })
}

describe('what a helper said', () => {
  it('is a line and its notes', () => {
    expect(grabbed({ text: 'Water the ferns', app: 'Safari', title: 'Ferns indoors', url: FERNS })).toEqual({ line: 'Water the ferns', notes: `From Ferns indoors\n${FERNS}`, why: null })
    expect(grabbed({ text: 'Water the ferns', app: 'Mail', title: 'Re: the balcony' })).toEqual({ line: 'Water the ferns', notes: 'From Mail: Re: the balcony', why: null })
  })

  it('has a page\'s name without the browser\'s, and is the page itself where nothing on it is selected', () => {
    for (const title of ['Ferns - a guide - Google Chrome', 'Ferns - a guide – Google Chrome – Home', 'Ferns - a guide']) expect(grabbed({ text: '', app: 'Google Chrome', title, url: FERNS })).toEqual({ line: 'Ferns - a guide', notes: FERNS, why: null })
  })

  it('or why there is none, which the pet says', () => {
    expect(grabbed({ no: 'own' })).toEqual({ line: '', notes: '', why: null })
    expect(grabbed({ no: 'access' }).why).toBe(NOT_ALLOWED)
    expect(grabbed({ no: 'password', app: 'Safari' }).why).toMatch(/password box/)
    expect(grabbed({ no: 'admin', app: 'Task Manager' }).why).toMatch(/^Task Manager runs as administrator/)
    expect(grabbed({ text: '', app: 'Notes', title: 'Notes' }).why).toBe('Nothing is selected in Notes, or it does not say so')
    expect(grabbed({ text: '', app: 'Chat', title: 'Chat', late: true }).why).toBe('Chat was not ready to say what is selected: press it once more')
    expect(grabbed({ text: '', why: 'ElementNotAvailableException' }).why).toBe('Mayorly could not read what is selected')
    for (const x of [null, 5, [], { text: 7, app: {} }]) expect(grabbed(x)).toMatchObject({ line: '', why: 'Nothing is selected in that app, or it does not say so' })
    for (const x of [{ no: 'access' }, { no: 'password' }, { text: '' }]) expect(grabbed(x).why).not.toMatch(/\u2014/)
  })
})

describe('the helper', () => {
  beforeEach(() => void (vi.mocked(log.info).mockClear(), vi.mocked(log.warn).mockClear()))

  it('is asked once a press, on a Mac by a run of its own, and nothing that was selected is in the log', async () => {
    const h = [helper([{ text: 'Water the ferns', app: 'Mail', title: 'Re: the balcony' }]), helper([{ text: 'Buy a pot', app: 'Notes', title: 'Notes' }])]
    const g = with_(h)
    const [a, held] = await Promise.all([g.grab(), g.grab()])
    expect(a.line).toBe('Water the ferns')
    expect(held).toBe(a)
    expect(h[0]).toMatchObject({ killed: true, asked: 1 })
    expect((await g.grab()).line).toBe('Buy a pot')
    expect(JSON.stringify(vi.mocked(log.info).mock.calls)).not.toMatch(/ferns|balcony|pot/i)
  })

  it('stays up for the next press on Windows, and goes after a while', async () => {
    const h = helper([{ text: 'one', app: 'Notepad', title: '' }, { text: 'two', app: 'Notepad', title: '' }])
    const g = with_([h], { mac: false, staysMs: 30 })
    expect((await g.grab()).line).toBe('one')
    expect((await g.grab()).line).toBe('two')
    expect(h.killed).toBe(false)
    await new Promise((r) => setTimeout(r, 60))
    expect(h.killed).toBe(true)
  })

  it('is not even started where macOS has not let Mayorly read other apps, and never asks for it', async () => {
    const start = vi.fn()
    expect(await grabber({ mac: true, allowed: () => false, start }).grab()).toEqual({ line: '', notes: '', why: NOT_ALLOWED })
    expect(start).not.toHaveBeenCalled()
    // It may say so itself: allowed when Mayorly looked, taken back since.
    expect((await with_([helper([], { no: 'access' })]).grab()).why).toBe(NOT_ALLOWED)
  })

  it('that is not there, falls over or says nonsense leaves an empty box and a reason', async () => {
    expect((await grabber({ mac: true, allowed: () => true, start: () => null }).grab()).why).toMatch(/could not read/)
    const h = helper([])
    const g = with_([h, helper(['not json', { text: 'later', app: 'Notes' }])], { mac: false })
    const asked = g.grab()
    setTimeout(() => h.emit('exit', 1, null), 10)
    expect((await asked).why).toMatch(/could not read/)
    // The next press starts another; a line that is no answer is passed over, and what it says after that counts.
    const next = g.grab()
    await new Promise((r) => setTimeout(r, 5))
    g.stop()
    expect((await next).why).toMatch(/could not read/)
  })
})

describe('the helpers\' own words', () => {
  const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
  it('ask macOS for nothing, press nothing and leave the clipboard alone', () => {
    const swift = read('./grab.swift')
    expect(swift).not.toMatch(/AXIsProcessTrustedWithOptions|NSPasteboard|CGEvent(?!Source)|AXUIElementPostKeyboardEvent/)
    expect(read('./grab.ps1')).not.toMatch(/Clipboard|SendKeys|SendInput|keybd_event/)
  })
  it('hold no letter a Windows code page would make another of', () => {
    expect(read('./grab.ps1')).toMatch(/^[\x00-\x7f]*$/)
  })
})

describe.runIf(!!E2E_GRAB && process.platform === 'win32')('for real, on Windows', () => {
  const dir = E2E_GRAB!
  /** A window with a line in it, three words of it selected, in front of everything. */
  const WINDOW = (kind: string) => `
Add-Type -AssemblyName System.Windows.Forms
Add-Type 'using System; using System.Runtime.InteropServices; public static class W { [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr w); [DllImport("user32.dll")] public static extern bool SystemParametersInfo(uint what, uint x, IntPtr value, uint how); }'
$f = New-Object System.Windows.Forms.Form
$f.Text = 'Re: the balcony'
$t = New-Object System.Windows.Forms.TextBox
$t.Dock = 'Fill'
${kind === 'password' ? "$t.UseSystemPasswordChar = $true" : '$t.Multiline = $true'}
$t.Text = 'Please water the ferns ' + [char]0xe9 + ' soon'
$f.Controls.Add($t)
$f.Add_Shown({ [void][W]::SystemParametersInfo(0x2001, 0, [IntPtr]::Zero, 2); [void][W]::SetForegroundWindow($f.Handle); $f.Activate(); $t.Focus(); $t.Select(${kind === 'none' ? '0, 0' : '7, 17'}); [IO.File]::WriteAllText('${join(dir, `grab-${kind}`)}', 'up') })
[System.Windows.Forms.Application]::Run($f)
`
  // What Windows says of the helper itself, a line of C# it will not take included: the app throws that away.
  const g = grabber({
    start: () => {
      const file = join(dir, 'grab.ps1')
      writeFileSync(file, readFileSync(new URL('./grab.ps1', import.meta.url), 'utf8').replace(/\r?\n/g, '\r\n'))
      return spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', file, '-Not', String(process.pid)], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
    },
  })
  for (const [kind, is] of [['words', { line: 'water the ferns \u00e9', why: null }], ['none', { line: '', why: expect.stringContaining('Nothing is selected in') as string }], ['password', { line: '', why: expect.stringContaining('password box') as string }]] as const) {
    it(`reads ${kind}`, async () => {
      const file = join(dir, `grab-${kind}.ps1`)
      writeFileSync(file, WINDOW(kind))
      const w = spawn('powershell.exe', ['-NoProfile', '-Sta', '-ExecutionPolicy', 'Bypass', '-File', file], { stdio: 'inherit' })
      try {
        for (const from = Date.now(); !existsSync(join(dir, `grab-${kind}`)); await new Promise((r) => setTimeout(r, 50))) if (Date.now() - from > 30_000) throw new Error('the window never came')
        await new Promise((r) => setTimeout(r, 300))
        expect(await g.grab()).toMatchObject(is)
      } finally {
        w.kill()
        if (kind === 'password') g.stop()
      }
    }, 60_000)
  }
})
