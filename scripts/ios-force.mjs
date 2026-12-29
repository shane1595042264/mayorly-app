// The founder's own iPhone has a Mayorly with the eye break's force mode in it (MAYOR-99): three Screen Time extensions,
// a plugin, and the Family Controls entitlement, which Apple gives anybody for their own devices but for TestFlight only
// on request. So the app everybody else runs must not carry any of it, and App.xcodeproj does not: this makes a second
// project beside it, Force.xcodeproj, which is that one with the rest added, each time `npm run ship:ios` builds.
// Whatever is added to App.xcodeproj is in both by itself. Neither the project nor the entitlements made here are kept
// in git, and `ship:testflight` never sees them.
import { createHash } from 'node:crypto'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const app = join(dirname(fileURLToPath(import.meta.url)), '../mobile/ios/App')
const GROUP = 'app.mayorly.force'
/** The extensions: what each is to iOS, its class, and what goes in beside its own file and EyeForce.swift. */
const EXTENSIONS = [
  { name: 'EyeMonitor', point: 'com.apple.deviceactivity.monitor-extension', files: [{ name: 'eyes-back.wav', path: '../../../src/phone/public/eyes-back.wav', type: 'audio.wav' }] },
  { name: 'EyeShield', point: 'com.apple.ManagedSettingsUI.shield-configuration-service', files: [{ name: 'Assets.xcassets', path: 'DeskWidget/Assets.xcassets', type: 'folder.assetcatalog' }] },
  { name: 'EyeShieldAction', point: 'com.apple.ManagedSettings.shield-action-service', files: [] },
]
/**
 * Family Controls, and the keychain group the four share (EyeForce.swift), which the portal need not be told of. The app
 * keeps its own group first, which is where everything it has kept so far is.
 */
const FAMILY = '\t<key>com.apple.developer.family-controls</key>\n\t<true/>\n'
const groups = (...names) => `\t<key>keychain-access-groups</key>\n\t<array>\n${names.map((n) => `\t\t<string>$(AppIdentifierPrefix)${n}</string>\n`).join('')}\t</array>\n`
const HEAD = '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n<dict>\n'
const FOOT = '</dict>\n</plist>\n'

const id = (what) => createHash('sha256').update(`mayorly force ${what}`).digest('hex').slice(0, 24).toUpperCase()
/** Exactly one place, or the project has changed its shape and this has to be looked at. */
const once = (text, find, put) => {
  if (text.split(find).length !== 2) throw new Error(`ios-force: App.xcodeproj has no single "${find.slice(0, 60)}"`)
  return text.replace(find, () => put)
}

/** The founder has no paired watch. These targets and their embed phases stay in the public project alone. */
export const withoutSmallApps = (pbx) => pbx.replace(/\/\* Begin Small Apple \*\/[\s\S]*?\/\* End Small Apple \*\/\n/g, '').replace(/(targets = \()\n+(?=\t{4}504EC303)/g, '$1\n')

export function forceProject(pbx) {
  pbx = withoutSmallApps(pbx)
  const add = (section, what) => {
    pbx = once(pbx, `/* End ${section} section */`, `${what}/* End ${section} section */`)
  }
  const list = (after, items) => {
    pbx = once(pbx, after, `${after}${items.map((x) => `\n\t\t\t\t${x},`).join('')}`)
  }
  const ref = (key, name, path, type) => add('PBXFileReference', `\t\t${id(key)} /* ${name} */ = {isa = PBXFileReference; lastKnownFileType = ${type}; name = ${name}; path = "${path}"; sourceTree = SOURCE_ROOT; };\n`)
  const build = (key, of, name) => add('PBXBuildFile', `\t\t${id(key)} /* ${name} */ = {isa = PBXBuildFile; fileRef = ${id(of)} /* ${name} */; };\n`)
  const phase = (isa, key, files) => add(isa, `\t\t${id(key)} /* ${isa} */ = {\n\t\t\tisa = ${isa};\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n${files.map((f) => `\t\t\t\t${id(f)},\n`).join('')}\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};\n`)
  const APP = '504EC3031FED79650016851F'

  // What the app itself gets: the plugin and the rules it shares with the extensions.
  for (const name of ['EyeForce', 'EyeForcePlugin']) {
    ref(name, `${name}.swift`, `EyeForce/${name}.swift`, 'sourcecode.swift')
    build(`app ${name}`, name, `${name}.swift`)
  }
  list('504EC3001FED79650016851F /* Sources */ = {\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (', [id('app EyeForce'), id('app EyeForcePlugin')])
  if (pbx.split('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;').length !== 3) throw new Error('ios-force: App.entitlements is not set twice in App.xcodeproj')
  pbx = pbx.replaceAll('CODE_SIGN_ENTITLEMENTS = App/App.entitlements;', 'CODE_SIGN_ENTITLEMENTS = EyeForce/made/App.entitlements;')

  for (const x of EXTENSIONS) {
    const k = (what) => `${x.name} ${what}`
    ref(k('swift'), `${x.name}.swift`, `EyeForce/${x.name}.swift`, 'sourcecode.swift')
    build(k('own'), k('swift'), `${x.name}.swift`)
    build(k('shared'), 'EyeForce', 'EyeForce.swift')
    for (const f of x.files) {
      ref(k(f.name), f.name, f.path, f.type)
      build(k(`in ${f.name}`), k(f.name), f.name)
    }
    add('PBXFileReference', `\t\t${id(k('appex'))} /* ${x.name}.appex */ = {isa = PBXFileReference; explicitFileType = "wrapper.app-extension"; includeInIndex = 0; path = ${x.name}.appex; sourceTree = BUILT_PRODUCTS_DIR; };\n`)
    add('PBXBuildFile', `\t\t${id(k('embed'))} /* ${x.name}.appex */ = {isa = PBXBuildFile; fileRef = ${id(k('appex'))} /* ${x.name}.appex */; settings = {ATTRIBUTES = (RemoveHeadersOnCopy, ); }; };\n`)
    phase('PBXSourcesBuildPhase', k('sources'), [k('own'), k('shared')])
    phase('PBXFrameworksBuildPhase', k('frameworks'), [])
    phase('PBXResourcesBuildPhase', k('resources'), x.files.map((f) => k(`in ${f.name}`)))
    add('PBXNativeTarget', `\t\t${id(k('target'))} /* ${x.name} */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = ${id(k('configs'))};\n\t\t\tbuildPhases = (\n\t\t\t\t${id(k('sources'))},\n\t\t\t\t${id(k('frameworks'))},\n\t\t\t\t${id(k('resources'))},\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = ${x.name};\n\t\t\tproductName = ${x.name};\n\t\t\tproductReference = ${id(k('appex'))} /* ${x.name}.appex */;\n\t\t\tproductType = "com.apple.product-type.app-extension";\n\t\t};\n`)
    add('PBXContainerItemProxy', `\t\t${id(k('proxy'))} /* PBXContainerItemProxy */ = {\n\t\t\tisa = PBXContainerItemProxy;\n\t\t\tcontainerPortal = 504EC2FC1FED79650016851F /* Project object */;\n\t\t\tproxyType = 1;\n\t\t\tremoteGlobalIDString = ${id(k('target'))};\n\t\t\tremoteInfo = ${x.name};\n\t\t};\n`)
    add('PBXTargetDependency', `\t\t${id(k('dependency'))} /* PBXTargetDependency */ = {\n\t\t\tisa = PBXTargetDependency;\n\t\t\tname = ${x.name};\n\t\t\ttarget = ${id(k('target'))} /* ${x.name} */;\n\t\t\ttargetProxy = ${id(k('proxy'))} /* PBXContainerItemProxy */;\n\t\t};\n`)
    const settings = {
      CLANG_ENABLE_OBJC_WEAK: 'NO', CODE_SIGN_ENTITLEMENTS: 'EyeForce/made/Extension.entitlements', CODE_SIGN_STYLE: 'Automatic', CURRENT_PROJECT_VERSION: '1', GENERATE_INFOPLIST_FILE: 'NO',
      INFOPLIST_FILE: `EyeForce/made/${x.name}.plist`, IPHONEOS_DEPLOYMENT_TARGET: '16.0', LD_RUNPATH_SEARCH_PATHS: '(\n\t\t\t\t\t"$(inherited)",\n\t\t\t\t\t"@executable_path/Frameworks",\n\t\t\t\t\t"@executable_path/../../Frameworks",\n\t\t\t\t)',
      MARKETING_VERSION: '1.0', PRODUCT_BUNDLE_IDENTIFIER: `app.mayorly.${x.name}`, PRODUCT_NAME: '"$(TARGET_NAME)"', SDKROOT: 'iphoneos', SKIP_INSTALL: 'YES', SWIFT_VERSION: '5.0', TARGETED_DEVICE_FAMILY: '1',
    }
    for (const c of ['Debug', 'Release']) add('XCBuildConfiguration', `\t\t${id(k(c))} /* ${c} */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n${Object.entries(settings).map(([a, b]) => `\t\t\t\t${a} = ${b};\n`).join('')}\t\t\t};\n\t\t\tname = ${c};\n\t\t};\n`)
    add('XCConfigurationList', `\t\t${id(k('configs'))} = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t${id(k('Debug'))} /* Debug */,\n\t\t\t\t${id(k('Release'))} /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};\n`)
  }
  const of = (what) => EXTENSIONS.map((x) => id(`${x.name} ${what}`))
  list('dstSubfolderSpec = 13;\n\t\t\tfiles = (', of('embed'))
  list('F3D0F11593A0EC23DB261D10 /* PBXTargetDependency */,', of('dependency'))
  list('children = (\n\t\t\t\t504EC3041FED79650016851F /* App.app */,', of('appex'))
  list(`targets = (\n\t\t\t\t${APP} /* App */,`, of('target'))
  return pbx
}

/** App.entitlements as it is, with the two more. */
export const forceEntitlements = (plain) => once(plain, '</dict>\n</plist>', `${FAMILY}${groups('app.mayorly', GROUP)}</dict>\n</plist>`)

const plistOf = (x) => `${HEAD}${Object.entries({
  CFBundleDevelopmentRegion: 'en', CFBundleDisplayName: 'Mayorly', CFBundleExecutable: '$(EXECUTABLE_NAME)', CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)', CFBundleInfoDictionaryVersion: '6.0', CFBundleName: '$(PRODUCT_NAME)',
  CFBundlePackageType: '$(PRODUCT_BUNDLE_PACKAGE_TYPE)', CFBundleShortVersionString: '$(MARKETING_VERSION)', CFBundleVersion: '$(CURRENT_PROJECT_VERSION)',
}).map(([k, v]) => `\t<key>${k}</key>\n\t<string>${v}</string>\n`).join('')}\t<key>NSExtension</key>\n\t<dict>\n\t\t<key>NSExtensionPointIdentifier</key>\n\t\t<string>${x.point}</string>\n\t\t<key>NSExtensionPrincipalClass</key>\n\t\t<string>$(PRODUCT_MODULE_NAME).${x.name}</string>\n\t</dict>\n${FOOT}`

function make() {
  const project = join(app, 'Force.xcodeproj')
  const made = join(app, 'EyeForce/made')
  rmSync(project, { recursive: true, force: true })
  // With what Swift packages it settled on, which is beside the project file.
  cpSync(join(app, 'App.xcodeproj'), project, { recursive: true, filter: (at) => !at.includes('xcuserdata') })
  for (const name of ['MayorlyWatch', 'MayorlyWatchWidget', 'MayorlyVision']) rmSync(join(project, `xcshareddata/xcschemes/${name}.xcscheme`), { force: true })
  writeFileSync(join(project, 'project.pbxproj'), forceProject(readFileSync(join(app, 'App.xcodeproj/project.pbxproj'), 'utf8')))
  rmSync(made, { recursive: true, force: true })
  cpSync(join(app, 'App/App.entitlements'), join(made, 'App.entitlements'))
  writeFileSync(join(made, 'App.entitlements'), forceEntitlements(readFileSync(join(app, 'App/App.entitlements'), 'utf8')))
  writeFileSync(join(made, 'Extension.entitlements'), `${HEAD}${FAMILY}${groups(GROUP)}${FOOT}`)
  for (const x of EXTENSIONS) writeFileSync(join(made, `${x.name}.plist`), plistOf(x))
  // Capacitor makes the plugins this names; `npx cap sync` writes the file anew each time, without it.
  const config = join(app, 'App/capacitor.config.json')
  if (!existsSync(config)) throw new Error('ios-force: run npx cap sync ios first')
  const c = JSON.parse(readFileSync(config, 'utf8'))
  c.packageClassList = [...new Set([...(c.packageClassList ?? []), 'EyeForcePlugin'])]
  writeFileSync(config, `${JSON.stringify(c, null, '\t')}\n`)
}

if (process.argv[1] === fileURLToPath(import.meta.url)) make()
