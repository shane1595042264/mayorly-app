// electron-builder's afterPack (electron-builder.yml): a Mac build carries small helpers, built
// here (scripts/mac-watch.mjs) and put in the app's Resources before electron-builder signs the app,
// so they are signed with it: the app watcher, which sees a prompt sent in an AI's desktop app or its
// page in a browser (src/main/macwatch.ts), the Contacts reader, the calendar's birthdays
// (src/main/birthdays.ts), what holds an eye break (src/main/busywatch.ts), what knows of the
// keyboard's guard (src/main/keyguard.ts), what holds the sound off for an eye break in force mode
// (src/main/mute.ts), the voice Mayorly asks its questions with (src/main/speak.ts), what presses a
// shortcut for words of the person's own (src/main/press.ts), and the reader of the calendars and the
// reminders the Mac has (src/main/dates.ts). Not in the App Store build, which runs none
// of them.
//
// And on both desktops it stops a build without voice's engine (electron-builder.yml, extraResources): a package that is
// not there is only a warning to electron-builder, and the app would go out unable to listen.
const { execFileSync } = require('node:child_process')
const { chmodSync, copyFileSync, existsSync, readdirSync } = require('node:fs')
const { dirname, join } = require('node:path')
const { Arch } = require('electron-builder')

const HELPERS = ['ai-watch', 'contacts', 'busy', 'keyguard', 'mute', 'speak', 'press', 'shot', 'grab', 'dates']

exports.default = async function afterPack(context) {
  const platform = context.electronPlatformName
  const mac = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
  const resources = platform === 'win32' || platform === 'linux' ? join(context.appOutDir, 'resources') : mac
  if (platform !== 'mas') {
    const engine = join(resources, 'voice-engine', 'node_modules', `sherpa-onnx-${platform === 'win32' ? 'win' : platform}-${Arch[context.arch]}`, 'sherpa-onnx.node')
    if (!existsSync(engine)) throw new Error(`No voice engine for this build: ${engine} (npm ci, and scripts/voice-engine.mjs for the other Mac)`)
    if (platform === 'linux') {
      // The builder copies the app over its generated AppRun, which otherwise disables the sandbox on some hosts.
      const launcher = join(context.appOutDir, 'AppRun')
      copyFileSync(join(__dirname, 'AppRun'), launcher)
      chmodSync(launcher, 0o755)
      const dir = dirname(engine)
      const libraries = readdirSync(dir).filter((name) => /\.so(\.|$)/.test(name))
      if (!libraries.length) throw new Error('Missing Linux voice libraries')
      // Each dependency resolves its own neighbours. Do not change the search path for the rest of the app.
      for (const file of new Set([engine, ...libraries.map((name) => join(dir, name))])) {
        execFileSync('patchelf', ['--set-rpath', '$ORIGIN', file])
      }
      const env = { ...process.env }
      delete env.LD_LIBRARY_PATH
      execFileSync(process.execPath, ['-e', 'require(process.argv[1]); require(process.argv[2])', engine, join(resources, 'voice-engine/node_modules/sherpa-onnx-node')], { env, stdio: 'inherit' })
    }
  }
  if (platform !== 'darwin') return
  execFileSync(process.execPath, [join(__dirname, 'mac-watch.mjs')], { stdio: 'inherit' })
  for (const name of HELPERS) {
    const to = join(resources, name)
    copyFileSync(join(__dirname, '..', 'build', 'mac', name), to)
    chmodSync(to, 0o755)
  }
}
