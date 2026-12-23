// electron-builder's afterPack (electron-builder.yml): a Mac build carries two small helpers, built
// here (scripts/mac-watch.mjs) and put in the app's Resources before electron-builder signs the app,
// so they are signed with it: the app watcher, which sees a prompt sent in Claude's or Gemini's
// desktop app (src/main/macwatch.ts), and the Contacts reader, the calendar's birthdays
// (src/main/birthdays.ts). Not in the App Store build, which runs neither.
const { execFileSync } = require('node:child_process')
const { chmodSync, copyFileSync } = require('node:fs')
const { join } = require('node:path')

const HELPERS = ['ai-watch', 'contacts', 'busy']

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  execFileSync(process.execPath, [join(__dirname, 'mac-watch.mjs')], { stdio: 'inherit' })
  const resources = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources')
  for (const name of HELPERS) {
    const to = join(resources, name)
    copyFileSync(join(__dirname, '..', 'build', 'mac', name), to)
    chmodSync(to, 0o755)
  }
}
