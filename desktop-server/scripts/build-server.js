import { execFileSync } from 'child_process'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const desktopDir = path.resolve(__dirname, '..')
const repoDir = path.resolve(desktopDir, '..')
const outDir = path.join(desktopDir, 'server-dist')
const workDir = path.join(os.tmpdir(), 'spectrum-pyinstaller-build')

function findPython() {
  const candidates = process.platform === 'win32'
    ? [
        path.join(repoDir, '.venv', 'Scripts', 'python.exe'),
        path.join(repoDir, 'venv', 'Scripts', 'python.exe'),
      ]
    : [
        path.join(repoDir, '.venv', 'bin', 'python'),
        path.join(repoDir, 'venv', 'bin', 'python'),
      ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return process.platform === 'win32' ? 'python' : 'python3'
}

const python = findPython()
fs.mkdirSync(outDir, { recursive: true })
const oldOneFile = path.join(outDir, process.platform === 'win32' ? 'spectrum-server.exe' : 'spectrum-server')
if (fs.existsSync(oldOneFile)) {
  try {
    fs.rmSync(oldOneFile, { force: true, maxRetries: 5, retryDelay: 250 })
  } catch { /* ignore if briefly locked */ }
}
fs.mkdirSync(workDir, { recursive: true })

console.log(`Bundling spectrum-server with ${python}...`)
execFileSync(
  python,
  [
    '-m', 'PyInstaller',
    '--noconfirm',
    '--clean',
    '--onedir',
    '--noconsole',
    '--name', 'spectrum-server',
    '--distpath', outDir,
    '--workpath', path.join(workDir, 'work'),
    '--specpath', workDir,
    '--paths', repoDir,
    '--hidden-import', 'db',
    '--hidden-import', 'utils',
    path.join(repoDir, 'app.py'),
  ],
  { cwd: repoDir, stdio: 'inherit' },
)

console.log(`Built server bundle in ${outDir}`)
