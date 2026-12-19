// electron-builder's afterPack (electron-builder.yml): a Mac build carries the app watcher, which sees
// a prompt sent in Claude's or Gemini's desktop app (src/main/macwatch.ts). It is built here
// (scripts/mac-watch.mjs) and put in the app's Resources before electron-builder signs the app, so it
// is signed with it. Not in the App Store build, which never runs it.
const { execFileSync } = require('node:child_process')
const { chmodSync, copyFileSync } = require('node:fs')
const { join } = require('node:path')

exports.default = async function afterPack(context) {
  if (context.electronPlatformName !== 'darwin') return
  execFileSync(process.execPath, [join(__dirname, 'mac-watch.mjs')], { stdio: 'inherit' })
  const to = join(context.appOutDir, `${context.packager.appInfo.productFilename}.app`, 'Contents', 'Resources', 'ai-watch')
  copyFileSync(join(__dirname, '..', 'build', 'mac', 'ai-watch'), to)
  chmodSync(to, 0o755)
}
