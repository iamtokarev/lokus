/** @part-of scripts */
// Build Folio from this checkout and install it: `npm run install-app`.
// The same command installs it the first time and updates it after `git pull`.
//
// On a Mac it replaces /Applications/Folio.app (quitting Folio first, opening it after).
// On Linux it builds the .deb and prints the one command that installs it.
//
//   npm run install-app                 build, install, open
//   npm run install-app -- --no-open    build and install, do not open
//   npm run install-app -- --to ~/Applications
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined)
const conf = JSON.parse(fs.readFileSync(path.join(repo, 'apps/desktop/tauri.conf.json'), 'utf8'))
const name = conf.productName
const mac = process.platform === 'darwin'

const say = (line) => console.log(`\n▸ ${line}`)
function stop(problem, fix) {
  console.error(`\n✗ ${problem}`)
  if (fix) console.error(`  ${fix}`)
  process.exit(1)
}
function run(command, list, options = {}) {
  const done = spawnSync(command, list, { cwd: repo, stdio: 'inherit', ...options })
  if (done.error) stop(`Could not run ${command}: ${done.error.message}`)
  if (done.status !== 0) stop(`${command} ${list.join(' ')} failed (exit ${done.status}).`, 'The lines above say why.')
}
const has = (command, list) => spawnSync(command, list, { stdio: 'ignore' }).status === 0

if (!mac && process.platform !== 'linux') {
  stop(`This script installs on a Mac or Linux, not ${process.platform}.`, 'On Windows: npm install, npm run build, then run the setup file it names.')
}

say('Checking the tools')
const major = Number(process.versions.node.split('.')[0])
if (major < 22) stop(`Node ${process.versions.node} is too old.`, 'Folio needs Node 22 or newer.')
if (mac && !has('xcode-select', ['-p'])) stop("Apple's developer tools are missing.", 'Run: xcode-select --install')
if (!has('cargo', ['--version'])) {
  stop('Rust is missing, or this Terminal does not know about it yet.', 'Install it from https://rustup.rs, then open a new Terminal window.')
}
console.log(`  Node ${process.versions.node}, ${execFileSync('cargo', ['--version'], { encoding: 'utf8' }).trim()}`)

say('Installing JavaScript packages')
run('npm', ['install', '--no-fund', '--no-audit'])

say(`Building ${name} ${conf.version} (the first build takes 5–15 minutes)`)
run('npx', ['tauri', 'build', '--bundles', mac ? 'app' : 'deb'])

const bundle = path.join(repo, 'target/release/bundle')
if (!mac) {
  const deb = fs.readdirSync(path.join(bundle, 'deb')).find((file) => file.endsWith('.deb') && file.includes(conf.version))
  if (!deb) stop(`The build finished but no ${conf.version} .deb is in ${path.join(bundle, 'deb')}.`)
  say('Built. Install it with:')
  console.log(`  sudo apt install "${path.join(bundle, 'deb', deb)}"`)
  process.exit(0)
}

const built = path.join(bundle, 'macos', `${name}.app`)
if (!fs.existsSync(built)) stop(`The build finished but ${built} is missing.`)
const into = path.resolve((option('--to') ?? '/Applications').replace(/^~(?=$|\/)/, os.homedir()))
const target = path.join(into, `${name}.app`)

// Quit a running copy first, and wait for it to go, so it is not replaced under itself.
const running = () => has('pgrep', ['-x', conf.mainBinaryName])
if (running()) {
  say(`Quitting ${name}`)
  spawnSync('osascript', ['-e', `if application "${name}" is running then tell application "${name}" to quit`], { stdio: 'ignore' })
  for (let waited = 0; running() && waited < 20; waited++) spawnSync('sleep', ['0.5'])
  if (running()) stop(`${name} is still open.`, `Quit it (⌘Q), then run this again.`)
}

say(`Installing into ${into}`)
fs.mkdirSync(into, { recursive: true })
try {
  fs.rmSync(target, { recursive: true, force: true })
} catch (e) {
  stop(`Could not remove the old ${target}: ${e.message}`, `Remove it by hand, or install elsewhere: npm run install-app -- --to ~/Applications`)
}
// ditto copies an app bundle the way Finder does, links and all.
run('ditto', [built, target])
console.log(`  ${target}`)

if (!args.includes('--no-open')) {
  say(`Opening ${name}`)
  spawnSync('open', [target], { stdio: 'ignore' })
}
console.log(`\n✓ ${name} ${conf.version} is installed. Your notes and settings were not touched.\n`)
