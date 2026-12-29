import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { shell } from '../../vite.phone.config'

const read = (file: string) => readFileSync(file, 'utf8')
const deps = JSON.parse(read('package.json')).devDependencies

it('keeps the installed iPhone compatible when Android is added or upgraded', () => {
  const { '@capacitor/android': version, ...before } = deps
  expect(version).toBeTruthy()
  expect(shell('ios', before)).toBe('8ed09c75822f')
  expect(shell()).toBe(shell('ios', before))
  expect(shell('android')).not.toBe(shell('android', before))
  expect(shell('android')).toBe(shell('android', { ...deps, '@capacitor/ios': 'new' }))
})

const main = 'mobile/android/app/src/main'
const java = (name: string) => read(`${main}/java/app/mayorly/${name}.java`)
const manifest = read(`${main}/AndroidManifest.xml`)

it('registers exactly the methods each Android bridge promises to the page', () => {
  for (const [name, file] of Object.entries({ Kept: 'shared', LiveActivity: 'live', AuthSession: 'google', Dictation: 'dictation', Phone: 'phone' })) {
    const page = read(`src/phone/${file}.ts`)
    const source = java(name)
    const contract = page.split(`interface ${name}`)[1].split('\n}')[0]
    const methods = Array.from(contract.matchAll(/^  (\w+)\(/gm), (m) => m[1]).filter((method) => method !== 'addListener')
    expect(methods.length).toBeGreaterThan(0)
    expect(java('MainActivity')).toContain(`registerPlugin(${name}.class)`)
    expect(source).toContain(`@CapacitorPlugin(name = "${name}"`)
    expect(page).toContain(`>('${name}')`)
    expect(Array.from(source.matchAll(/@PluginMethod\s+public void (\w+)\(PluginCall call\)/g), (m) => m[1]).sort()).toEqual(methods.sort())
    for (const event of contract.match(/addListener\(event: ([^,]+),/)?.[1].match(/\w+/g) ?? []) expect(source).toContain(`notifyListeners("${event}"`)
  }
  expect(java('Kept')).toContain('AndroidKeyStore')
  expect(java('Kept')).toContain('AES/GCM/NoPadding')
  expect(java('Kept')).toContain('getString("json")')
  expect(java('AuthSession')).toContain('getString("callbackScheme")')
  expect(java('AuthSession')).toContain('result.put("url"')
  expect(java('Phone')).toContain('Intent.EXTRA_TEXT')
  for (const name of ['DeskWidget', 'TodayWidget']) expect(manifest).toContain(`android:name=".${name}"`)
  for (const field of ['title', 'start', 'end', 'kind', 'color', 'paused']) expect(java('LiveActivity')).toContain(`"${field}"`)
})

it('keeps native platform imports out of the files the server bundles', () => {
  for (const name of ['alarms', 'endings', 'course', 'outside', 'glance']) expect(read(`src/phone/${name}.ts`)).not.toMatch(/from ['"]@capacitor/)
})

it('gives every bundled chime a channel and includes the five launcher densities', () => {
  const build = read('mobile/android/app/build.gradle')
  expect(build).toContain("include '*.wav'")
  expect(build).toContain("replace('-', '_')")
  const live = java('LiveActivity')
  for (const file of readdirSync('src/phone/public').filter((name) => name.endsWith('.wav'))) {
    expect(live).toContain(`chime(manager, "${file.slice(0, -4).replaceAll('-', '_')}"`)
  }
  for (const [density, unit] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    for (const [name, dp] of Object.entries({ ic_launcher: 48, ic_launcher_foreground: 108 })) {
      const png = readFileSync(`${main}/res/mipmap-${density}/${name}.png`)
      expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([dp * unit, dp * unit])
    }
  }
})

it('updates the existing widget views and lets speech finish after Stop', () => {
  expect(java('DeskWidget')).toContain('setChronometerCountDown(R.id.clock, down)')
  expect(java('DeskWidget')).toContain('setViewVisibility(R.id.clock, View.GONE)')
  expect(java('TodayWidget')).toContain('optJSONArray("tasks")')
  expect(java('TodayWidget')).toContain('mayorly://task/')
  expect(java('Dictation')).toMatch(/owner\.stopListening\(\)[\s\S]*owner == active\) finish\(\)/)
})

it('keeps the notification permissions and automatic expiry on the right Android versions', () => {
  expect(manifest).toContain('SCHEDULE_EXACT_ALARM" android:maxSdkVersion="32"')
  for (const p of ['POST_NOTIFICATIONS', 'POST_PROMOTED_NOTIFICATIONS', 'USE_EXACT_ALARM', 'RECEIVE_BOOT_COMPLETED']) expect(manifest).toContain(`android.permission.${p}`)
  expect(manifest).toContain('android:usesCleartextTraffic="false"')
  expect(manifest).toContain('android:allowBackup="false"')
  expect(manifest).toContain('android:windowSoftInputMode="adjustResize"')
  const live = java('LiveActivity')
  expect(live).toMatch(/SDK_INT >= 36[\s\S]*Notification.ProgressStyle/)
  // The builder has a method for it only from 36.1 on; the extra behind it is known to every Android 16.
  expect(live).toContain('"android.requestPromotedOngoing", true')
  expect(live).toContain('setTimeoutAfter(end - now)')
  expect(live).toContain('setChronometerCountDown(end != 0)')
  expect(live).not.toContain('RemoteViews')
})

it('builds both packages and checks the packaged APK before uploading, with the same actions as dist', () => {
  // The emulator's part is a script of its own, run in between.
  const workflow = read('.github/workflows/android.yml').replace(/run: node scripts\/aloud\.mjs bash (scripts\/android-open\.sh).*/, (_, script: string) => read(script))
  for (const [, action] of workflow.matchAll(/uses: (\S+)/g)) expect(read('.github/workflows/dist.yml')).toContain(`uses: ${action}`)
  expect(workflow).toMatch(/:app:testReleaseUnitTest[\s\S]*:app:lintRelease[\s\S]*assembleRelease[\s\S]*bundleRelease[\s\S]*adb install[\s\S]*uiautomator[\s\S]*sleep 30[\s\S]*upload-artifact/)
  expect(workflow).toContain('artifact=android-test-build')
  expect(workflow).toContain('artifact=release-android')
  expect(read('mobile/android/app/build.gradle')).toContain('major * 1000000 + minor * 1000 + patch')
})
