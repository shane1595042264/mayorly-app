import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
/** With one kind of line end: a Windows checkout has the other. */
const read = (path: string) => readFileSync(path, 'utf8').replaceAll('\r\n', '\n')
const project = read('mobile/ios/App/App.xcodeproj/project.pbxproj')

describe('the small Apple apps', () => {
  it('builds separate targets with the companion relationship and API supplied by the build', () => {
    for (const target of ['MayorlyWatch', 'MayorlyWatchWidget', 'MayorlyVision']) {
      expect(project).toContain(`name = ${target};`)
      expect(read(`mobile/ios/App/App.xcodeproj/xcshareddata/xcschemes/${target}.xcscheme`)).toContain(`BlueprintName="${target}"`)
    }
    expect(project).toContain('PRODUCT_BUNDLE_IDENTIFIER = app.mayorly.watchkitapp;')
    expect(project).toContain('WATCHOS_DEPLOYMENT_TARGET = 11.0;')
    expect(project).toContain('XROS_DEPLOYMENT_TARGET = 2.0;')
    const watch = read('mobile/ios/App/Watch/Info.plist')
    expect(watch).toContain('<key>WKCompanionAppBundleIdentifier</key>\n\t<string>app.mayorly</string>')
    expect(watch).toContain('<key>WKRunsIndependentlyOfCompanionApp</key>\n\t<true/>')
    for (const path of ['mobile/ios/App/Watch/Info.plist', 'mobile/vision/Info.plist']) expect(read(path)).toContain('$(MAIN_VITE_API_URL)')
    for (const ship of ['scripts/ship-ios.sh', 'scripts/ship-testflight.sh']) {
      expect(read(ship)).toContain('loadEnv("production", process.cwd(), "MAIN_VITE_API_URL")')
      expect(read(ship)).toContain('MAIN_VITE_API_URL="$MAYORLY_API"')
    }
    expect(read('mobile/apple/Shared/SmallClient.swift')).not.toContain('https://')
    expect(read('mobile/apple/Shared/SmallClient.swift')).toContain('kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly')
  })
  it('keeps the source sprite intact and generates Apple icons only at whole scales', () => {
    for (const path of ['mobile/ios/App/Watch', 'mobile/vision']) {
      expect(readFileSync(`${path}/Assets.xcassets/tomato.imageset/tomato.png`)).toEqual(readFileSync('build/tomato@1x.png'))
    }
    const icons = read('scripts/make-icon.mjs')
    expect(icons).toContain('scale(base, 40)')
    expect(icons).toContain("if (process.argv.includes('--apple')) process.exit(0)")
    const stack = JSON.parse(read('mobile/vision/Assets.xcassets/AppIcon.solidimagestack/Contents.json'))
    expect(stack.layers).toHaveLength(3)
  })
  it('has no background desk clock or watch notifications', () => {
    const swift = read('mobile/ios/App/Watch/MayorlyWatch.swift') + read('mobile/ios/App/Watch/WatchLink.swift') + read('mobile/ios/App/WatchWidget/MayorlyWatchWidget.swift')
    expect(swift).not.toMatch(/WKExtendedRuntimeSession|UNUserNotificationCenter|Timer\.scheduledTimer/)
    expect(swift).toContain('snapshot?.turns')
    expect(swift).toContain('Task.sleep(for: .seconds(30))')
  })
})
