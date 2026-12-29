import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import '@core/frozen.setup'
import { emptyState, reduce, type Action, type MayorlyState } from '@core/index'
import { askSiri, siriFile } from '../shared/siri'
import { VOICE_START } from '../shared/voice'
import { shownOf } from './course'

// What the page and the Swift files have to agree on, and no build says: the words behind the buttons, the names of the
// fields that go over, and what an install needs.

const APP = 'mobile/ios/App'
const read = (at: string) => readFileSync(at, 'utf8')
const project = read(`${APP}/App.xcodeproj/project.pbxproj`)
const T0 = Date.UTC(2026, 10, 11, 15)
const MIN = 60_000

let n = 0
const step = (s: MayorlyState, now: number, a: Action) => reduce(s, a, { now, newId: () => `id-${n++}`, random: () => 0.5, device: 'phone' }).state
const running = () => {
  let s = step(emptyState(), T0, { type: 'settings/update', patch: { focusMin: 50, autoStartRest: true } })
  s = step(s, T0, { type: 'entry/capture', text: 'Water the ferns' })
  s = step(s, T0, { type: 'entry/capture', text: 'Mop' })
  return step(s, T0, { type: 'desk/deploy', mode: 'pomodoro', entryId: s.entries[0].id })
}
/** What a button says, said to the desk as it is a minute later. */
const press = async (s: MayorlyState, text: string, now = T0 + MIN) => {
  let at = s
  const a = await askSiri({ state: () => at, now: () => now, act: (all) => all.forEach((x) => { at = step(at, now, x) }), add: async () => ({ undo: [], where: null }) }, VOICE_START, { id: 'press', kind: 'say', text })
  return { s: at, says: a.says }
}

describe('the buttons outside the app', () => {
  /** `case pause, resume, skip = "skip the rest", done` in DeskButtons.swift. */
  const words = /enum Does: String \{ case ([^}]+) \}/.exec(read(`${APP}/App/DeskButtons.swift`))![1].split(', ').map((w) => /"(.+)"/.exec(w)?.[1] ?? w)

  it('say what the command layer does at once, with no AI', async () => {
    expect(words).toEqual(['pause', 'resume', 'skip the rest', 'done'])
    const s = running()
    const paused = await press(s, words[0])
    expect(paused.s.desk.status).toBe('paused')
    expect((await press(paused.s, words[1])).s.desk.status).toBe('running')
    const rest = step(s, T0 + 51 * MIN, { type: 'desk/tick' })
    expect(rest.desk.block?.kind).toBe('rest')
    expect((await press(rest, words[2], T0 + 52 * MIN)).s.desk.block?.kind).toBe('focus')
    const done = await press(s, words[3])
    expect(done.s.entries.find((e) => e.title === 'Water the ferns')!.doneAt).not.toBeNull()
  })

  it('are shown by fields that Shown.swift has', () => {
    const swift = read(`${APP}/App/Shown.swift`)
    const s = running()
    const { show } = shownOf(s, T0, 'phone')!
    for (const key of new Set([...Object.keys(show), ...(show.blocks ?? []).flatMap((b) => Object.keys(b))])) expect(swift).toMatch(new RegExp(`(let|var) ${key}: `))
    // And where to send a press, or a line that was shared.
    for (const key of Object.keys(siriFile(s, 'phone', 'iPhone', 'https://example.com/siri', null as never, null as never))) expect(read(`${APP}/App/SiriServer.swift`)).toMatch(new RegExp(`(let|var) ${key}: `))
  })
})

describe('the native parts', () => {
  const files = ['App', 'DeskWidget', 'ShareTask'].flatMap((dir) => readdirSync(`${APP}/${dir}`).map((name) => ({ dir, name })))

  it('are all in the project, and a change to one waits for an install', () => {
    const shell = read('vite.phone.config.ts')
    for (const { dir, name } of files) {
      if (!/\.(swift|entitlements)$/.test(name) && name !== 'Info.plist') continue
      if (name.endsWith('.swift')) expect(project).toContain(`/* ${name} in Sources */`)
      // It is Capacitor's own, and what is ours in it is in SceneDelegate.swift.
      if (name !== 'AppDelegate.swift') expect(shell).toContain(`'${APP}/${dir}/${name}'`)
    }
  })

  it('keeps the watch bridge in the phone shell and the separate apps out of it', () => {
    const shell = read('vite.phone.config.ts')
    expect(shell).toContain("'mobile/ios/App/App/WatchPlugin.swift'")
    expect(read(`${APP}/App/AuthSession.swift`)).toContain('registerPluginInstance(WatchPlugin())')
    for (const dir of [`${APP}/Watch`, `${APP}/WatchWidget`, 'mobile/vision', 'mobile/apple/Shared']) {
      for (const name of readdirSync(dir).filter((n) => n.endsWith('.swift'))) {
        expect(project).toContain(`/* ${name} in Sources */`)
        expect(shell).not.toContain(`${dir}/${name}`)
      }
    }
  })

  it('share one keychain group, which is the app\'s own and has to be named for the other two', () => {
    for (const x of ['DeskWidget', 'ShareTask']) {
      const own = read(`${APP}/${x}/${x}.entitlements`)
      expect([...own.matchAll(/<string>(.*)<\/string>/g)].map((m) => m[1])).toEqual(['$(AppIdentifierPrefix)app.mayorly'])
      expect(project.split(`CODE_SIGN_ENTITLEMENTS = ${x}/${x}.entitlements;`)).toHaveLength(3)
      expect(project).toContain(`PRODUCT_BUNDLE_IDENTIFIER = app.mayorly.${x};`)
    }
    // Only the app does what a button says: in the widget the intent is a name for it.
    expect(project.split('SWIFT_ACTIVE_COMPILATION_CONDITIONS = "$(inherited) DESK_WIDGET";')).toHaveLength(3)
  })
})
