// Build once, in a child the runner can stop if the whole check reaches its deadline.
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { build } from 'vite'
const [root, folder] = process.argv.slice(2)
let copy
if (process.env.DESK_BREAK === '1') {
  copy = join(folder, 'copy')
  cpSync(join(root, 'src'), join(copy, 'src'), { recursive: true })
  const file = join(copy, 'src/renderer/src/bridge/web.ts')
  const original = readFileSync(file, 'utf8')
  const target = 'const press = (action: HotkeyAction) => {'
  if (!original.includes(target)) throw Error('The web shortcut route changed; update the deliberate breaks first.')
  writeFileSync(file, original.replace(target, target + `
    // Deliberately broken routes, one per isolated scenario, only in this disposable copy.
    if (({2:'pause',3:'capture',5:'plus',6:'deck',10:'drawer',11:'skipRest',18:'immersive',19:'switchLog'} as Record<string,string>)[params.get('desk-case') ?? ''] === action) return
  `))
  console.log('Deliberately broken copy: pause, capture, swap menu, deck, drawer, return from rest, immersive, switch log.')
}
// Do not read .env files, and do not let Vite put its config cache in shared node_modules.
await build({ configFile: join(root, 'vite.web.config.ts'), configLoader: 'runner', envFile: false,
  ...(copy ? { root: join(copy, 'src/renderer'), resolve: { alias: { '@core': join(copy, 'src/core') } } } : {}),
  logLevel: 'error', cacheDir: join(folder, 'cache'),
  build: { outDir: join(folder, 'web'), emptyOutDir: true, minify: false },
})
