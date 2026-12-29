import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
// @ts-expect-error a script, not typed
import { forceEntitlements, forceProject, withoutSmallApps } from '../../scripts/ios-force.mjs'

// Friends' app (TestFlight) is built from App.xcodeproj, which may carry nothing of the eye break's force mode: Apple
// gives its entitlement for one's own devices only, and an upload with it would be refused (MAYOR-99).
// Windows checks these out with line ends of its own; the project is made on a Mac.
const read = (at: string) => readFileSync(`mobile/ios/App/${at}`, 'utf8').replaceAll('\r\n', '\n')
const MARKS = /family-controls|EyeForce|EyeMonitor|EyeShield|application-groups|keychain-access|deviceactivity/i

describe('the build with force mode', () => {
  it("is not in the project, the entitlements or the upload of friends' app", () => {
    for (const f of ['App.xcodeproj/project.pbxproj', 'App/App.entitlements', 'App/Info.plist', 'App/AppDelegate.swift', 'App/SceneDelegate.swift']) expect(read(f)).not.toMatch(MARKS)
    const ship = readFileSync('scripts/ship-testflight.sh', 'utf8')
    expect(ship).toContain('PROJECT=mobile/ios/App/App.xcodeproj')
    expect(ship).not.toMatch(/ios-force|Force\.xcodeproj/)
    // The updates over the air go to both, so a phone without it must not be told to wait for an install.
    expect(readFileSync('vite.phone.config.ts', 'utf8')).not.toMatch(MARKS)
  })

  it('is that project with three extensions, the plugin and entitlements of its own, whatever else is in it', () => {
    const plain = read('App.xcodeproj/project.pbxproj')
    const made: string = forceProject(plain)
    for (const x of ['EyeMonitor', 'EyeShield', 'EyeShieldAction']) expect(made).toContain(`PRODUCT_BUNDLE_IDENTIFIER = app.mayorly.${x};`)
    expect(made).not.toContain('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;')
    expect(made).not.toMatch(/MayorlyWatch|MayorlyVision|embed watch/)
    // Every line of the plain one is still there but those two.
    const lines = new Set(made.split('\n'))
    expect(withoutSmallApps(plain).split('\n').filter((l: string) => !lines.has(l))).toEqual(Array(2).fill('\t\t\t\tCODE_SIGN_ENTITLEMENTS = App/App.entitlements;'))
    // No id is made twice.
    const ids = [...made.matchAll(/^\t\t([0-9A-F]{24}) .*= \{/gm)].map((m) => m[1])
    expect(new Set(ids).size).toBe(ids.length)
    const own: string = forceEntitlements(read('App/App.entitlements'))
    expect(own).toContain('com.apple.developer.family-controls')
    expect(own).toContain('com.apple.developer.applesignin')
  })
})
