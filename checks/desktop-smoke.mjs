/** @part-of checks */
// Start the built app and use it the way a person would, through its dev channel, on whatever
// computer this runs on (Windows, Linux or a Mac): open a folder, write a note, find it again.
// Pictures and logs are kept in desktop-smoke/. Every check runs even after one fails, so one run says everything.
//
//   VITE_LOKUS_DEV_CHANNEL=1 pnpm tauri build --debug --no-bundle
//   cargo build -p lokus-cli
//   node checks/desktop-smoke.mjs
//
// With a program after it, it only starts that program (the installed app, which has no dev
// channel) and says whether it is still open half a minute later, with a picture:
//   node checks/desktop-smoke.mjs "C:\\Users\\me\\AppData\\Local\\Lokus\\Lokus.exe"
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { repoRoot } from './lib.mjs'

const win = process.platform === 'win32'
const built = path.join(process.env.CARGO_TARGET_DIR ?? path.join(repoRoot, 'target'), 'debug')
const exe = (name) => path.join(built, name + (win ? '.exe' : ''))
const out = path.join(repoRoot, 'desktop-smoke')
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'lk-'))
const own = path.join(tmp, 'own')
for (const dir of [out, own]) fs.mkdirSync(dir, { recursive: true })
const env = { ...process.env, LOKUS_DEV_PORT: '47631', LOKUS_DEV_SOCK: path.join(tmp, 'dev.sock') }

const running = []
function start(name, args, extra = {}, log = name) {
  const file = fs.openSync(path.join(out, `${log}.log`), 'a')
  const child = spawn(exe(name), args, { env: { ...env, ...extra }, stdio: ['ignore', file, file] })
  running.push(child)
  return child
}
function lokus(command, args = {}) {
  const said = execFileSync(exe('lokus'), ['app', command, '--json', JSON.stringify(args)], { env, encoding: 'utf8' })
  try {
    return JSON.parse(said)
  } catch {
    return said
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))
async function until(test, seconds = 20) {
  const end = Date.now() + seconds * 1000
  for (;;) {
    try {
      if (await test()) return
    } catch {}
    if (Date.now() > end) throw new Error(`not within ${seconds} seconds`)
    await sleep(100)
  }
}
const read = (...parts) => fs.readFileSync(path.join(...parts), 'utf8')
const has = (file, words) => () => read(file).includes(words)

function picture(name) {
  const file = path.join(out, `${name}.png`)
  try {
    if (win) {
      const shot = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $p=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($p).CopyFromScreen($b.Location,[System.Drawing.Point]::Empty,$b.Size); $p.Save('${file}')`
      execFileSync('powershell', ['-NoProfile', '-Command', shot])
    } else if (process.platform === 'linux') execFileSync('import', ['-window', 'root', file])
    else lokus('window.snapshot', { path: file })
  } catch (e) {
    console.log(`      (no picture "${name}": ${String(e.message).split('\n')[0]})`)
  }
}

let failed = 0
async function check(what, run) {
  const began = Date.now()
  try {
    await run()
    console.log(`ok    ${what}  (${((Date.now() - began) / 1000).toFixed(1)} s)`)
  } catch (e) {
    failed += 1
    console.log(`FAIL  ${what}: ${String(e.message).split('\n')[0]}`)
  }
}

const installed = process.argv[2]
if (installed) {
  const log = fs.openSync(path.join(out, 'installed.log'), 'a')
  const app = spawn(installed, process.argv.slice(3), { stdio: ['ignore', log, log] })
  app.on('error', (e) => console.log(`FAIL  ${installed} could not be started: ${e.message}`))
  await sleep(30000)
  picture('installed')
  const open = app.exitCode === null && app.pid !== undefined
  app.kill()
  console.log(open ? `ok    ${installed} opened and stayed open` : `FAIL  ${installed} closed by itself (${app.exitCode}); see desktop-smoke/installed.log`)
  process.exit(open ? 0 : 1)
}

try {
  const app = start('lokus-desktop', [])
  await until(() => {
    if (app.exitCode !== null) throw new Error('gone')
    return lokus('app.state')
  }, 120).catch(() => {
    throw new Error(app.exitCode === null ? 'Lokus did not open its dev channel within two minutes' : `Lokus exited with ${app.exitCode} before it was ready`)
  })
  await sleep(3000)
  picture('1-started')

  console.log(`--- a folder of one's own (${process.platform} ${os.release()})`)
  lokus('vault.open', { path: own })
  await check('a note made in the app is written to disk', async () => {
    lokus('note.create', { path: 'Hello.md', text: '# Hello\n\nWritten by the smoke test.' })
    await until(has(path.join(own, 'Hello.md'), 'Written by the smoke test'))
  })
  await check('the window shows it, laid out', async () => {
    let seen
    await until(() => JSON.stringify((seen = lokus('ui.measure', { selector: 'body' }))).includes('Hello'))
    fs.writeFileSync(path.join(out, 'window.json'), JSON.stringify(seen, null, 2))
    if (!(seen.window?.width >= 400)) throw new Error(`the window is ${seen.window?.width} wide`)
  })
  await check('it reads back and is found by search', async () => {
    if (!JSON.stringify(lokus('note.read', { path: 'Hello.md' })).includes('Written by the smoke test')) throw new Error('read back differs')
    await until(() => JSON.stringify(lokus('search.query', { q: 'smoke' })).includes('Hello'))
  })
  picture('2-note-made')

  fs.writeFileSync(path.join(out, 'state.json'), JSON.stringify(lokus('app.state'), null, 2))
} catch (e) {
  failed += 1
  console.log(`FAIL  ${e.message}`)
} finally {
  for (const child of running) child.kill()
}
console.log(failed ? `${failed} failed; logs and pictures are in desktop-smoke/` : `Lokus runs on ${process.platform}: every check passed.`)
process.exit(failed ? 1 : 0)
