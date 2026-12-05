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

function findFfmpegDir() {
  const isWin = process.platform === 'win32'
  const ffmpegBin = isWin ? 'ffmpeg.exe' : 'ffmpeg'
  const ffprobeBin = isWin ? 'ffprobe.exe' : 'ffprobe'
  const hasBoth = (dir) =>
    dir && fs.existsSync(path.join(dir, ffmpegBin)) && fs.existsSync(path.join(dir, ffprobeBin))

  const envLoc = (process.env.SPECTRUM_FFMPEG_LOCATION || '').trim()
  if (hasBoth(envLoc)) return envLoc

  const pathDirs = (process.env.PATH || '').split(path.delimiter)
  for (const dir of pathDirs) {
    if (hasBoth(dir)) return dir
  }

  if (isWin && process.env.LOCALAPPDATA) {
    const linksDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links')
    if (hasBoth(linksDir)) return linksDir

    const pkgsDir = path.join(process.env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Packages')
    if (fs.existsSync(pkgsDir)) {
      const gyanDirs = fs.readdirSync(pkgsDir).filter((d) => d.startsWith('Gyan.FFmpeg')).sort().reverse()
      for (const pkg of gyanDirs) {
        const pkgPath = path.join(pkgsDir, pkg)
        for (const sub of fs.readdirSync(pkgPath)) {
          const binDir = path.join(pkgPath, sub, 'bin')
          if (hasBoth(binDir)) return binDir
        }
      }
    }
  }
  return null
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
    '--hidden-import', 'yt_import',
    '--collect-submodules', 'yt_dlp',
    path.join(repoDir, 'app.py'),
  ],
  { cwd: repoDir, stdio: 'inherit' },
)

const ffmpegDir = findFfmpegDir()
if (ffmpegDir) {
  const isWin = process.platform === 'win32'
  const bundleFfmpegDir = path.join(outDir, 'spectrum-server', 'ffmpeg')
  fs.mkdirSync(bundleFfmpegDir, { recursive: true })
  for (const name of isWin ? ['ffmpeg.exe', 'ffprobe.exe'] : ['ffmpeg', 'ffprobe']) {
    fs.copyFileSync(path.join(ffmpegDir, name), path.join(bundleFfmpegDir, name))
  }
  console.log(`Bundled ffmpeg/ffprobe from ${ffmpegDir} into ${bundleFfmpegDir}`)
} else {
  console.warn('WARNING: ffmpeg/ffprobe not found; URL imports in the packaged app will fall back to native audio.')
}

console.log(`Built server bundle in ${outDir}`)
