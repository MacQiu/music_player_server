import { app, BrowserWindow, Menu, Tray, dialog, nativeImage, shell } from 'electron'
import { spawn } from 'child_process'
import crypto from 'crypto'
import fs from 'fs'
import http from 'http'
import path from 'path'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const isDev = !app.isPackaged
const FLASK_HOST = '127.0.0.1'
const FLASK_PORT = 5000

let flaskProc = null
let uiServer = null
let mainWin = null
let tray = null
let isQuitting = false

const gotLock = app.requestSingleInstanceLock()
if (!gotLock) {
  app.quit()
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
}

function getPackagedDataDir() {
  const localAppData = process.env.LOCALAPPDATA
  if (localAppData) return path.join(localAppData, 'Spectrum')
  return path.join(app.getPath('userData'), 'Data')
}

function getBundledServerExe() {
  const exeName = process.platform === 'win32' ? 'spectrum-server.exe' : 'spectrum-server'
  const candidates = [
    path.join(process.resourcesPath || '', 'server', 'spectrum-server', exeName),
    path.join(process.resourcesPath || '', 'server', exeName),
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  return null
}

const CERTS_README = `# Spectrum HTTPS Certificates

To connect the Spectrum Mobile PWA (GitHub Pages) to this PC over your home Wi-Fi,
place \`cert.pem\` and \`key.pem\` in this folder (\`%LOCALAPPDATA%\\Spectrum\\certs\\\`).

## Setup with mkcert

1. Install mkcert and create a local CA (one-time):
   \`\`\`powershell
   winget install FiloSottile.mkcert
   mkcert -install
   \`\`\`

2. Find your PC's Wi-Fi IPv4 address with \`ipconfig\` (e.g. \`10.0.0.122\`), then generate
   the server certificate directly into this folder:
   \`\`\`powershell
   mkcert -cert-file "$env:LOCALAPPDATA\\Spectrum\\certs\\cert.pem" -key-file "$env:LOCALAPPDATA\\Spectrum\\certs\\key.pem" <YOUR-LAN-IP> localhost 127.0.0.1
   \`\`\`

3. Trust the CA on your iPhone (one-time):
   - Run \`mkcert -CAROOT\` to find \`rootCA.pem\` (never share \`rootCA-key.pem\`).
   - Copy \`rootCA.pem\` to your iPhone as \`rootCA.crt\` and open it in Safari or Apple Mail.
   - Install the profile under **Settings -> General -> VPN & Device Management**.
   - Enable full trust under **Settings -> General -> About -> Certificate Trust Settings**.

4. Quit Spectrum from the taskbar tray icon and reopen it, then pair your phone via
   **Settings -> Pair Phone (QR)**.
`

function ensurePackagedEnv(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true })
  const envPath = path.join(dataDir, '.env')
  if (!fs.existsSync(envPath)) {
    const token = crypto.randomBytes(24).toString('hex')
    fs.writeFileSync(envPath, `SPECTRUM_API_TOKEN=${token}\n`, 'utf8')
  }
  const certsDir = path.join(dataDir, 'certs')
  fs.mkdirSync(certsDir, { recursive: true })
  const certsReadme = path.join(certsDir, 'README.md')
  if (!fs.existsSync(certsReadme)) {
    fs.writeFileSync(certsReadme, CERTS_README, 'utf8')
  }
}

function loadApiToken(dataDir) {
  if (process.env.SPECTRUM_API_TOKEN) return process.env.SPECTRUM_API_TOKEN.trim()
  if (!dataDir) return ''
  const envPath = path.join(dataDir, '.env')
  if (!fs.existsSync(envPath)) return ''
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const idx = line.indexOf('=')
      if (line.slice(0, idx).trim() === 'SPECTRUM_API_TOKEN') {
        return line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
      }
    }
  } catch { /* ignore */ }
  return ''
}

function findDevRepoDir() {
  const repoDir = path.resolve(__dirname, '..', '..')
  return fs.existsSync(path.join(repoDir, 'app.py')) ? repoDir : null
}

function findPython(repoDir) {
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

function pingFlask(apiToken) {
  return new Promise((resolve) => {
    const headers = apiToken ? { Authorization: `Bearer ${apiToken}` } : {}
    const req = http.get(
      { host: FLASK_HOST, port: FLASK_PORT, path: '/ping', headers, timeout: 1000 },
      (res) => {
        res.resume()
        resolve(res.statusCode === 200)
      },
    )
    req.on('error', () => resolve(false))
    req.on('timeout', () => {
      req.destroy()
      resolve(false)
    })
  })
}

async function ensureServerRunning({ dataDir, apiToken }) {
  if (await pingFlask(apiToken)) return true

  const bundledExe = !isDev ? getBundledServerExe() : null
  if (bundledExe) {
    flaskProc = spawn(bundledExe, [], {
      cwd: dataDir,
      windowsHide: true,
      stdio: 'ignore',
      env: { ...process.env, SPECTRUM_DATA_DIR: dataDir },
    })
  } else {
    const repoDir = findDevRepoDir()
    if (!repoDir) {
      dialog.showErrorBox('Spectrum', 'Could not locate the bundled server or app.py.')
      return false
    }
    const pythonBin = findPython(repoDir)
    flaskProc = spawn(pythonBin, ['app.py'], {
      cwd: repoDir,
      windowsHide: true,
      stdio: isDev ? 'inherit' : 'ignore',
      env: { ...process.env },
    })
  }

  flaskProc.on('exit', () => {
    flaskProc = null
  })

  const deadline = Date.now() + 20000
  while (Date.now() < deadline) {
    if (!flaskProc) break
    if (await pingFlask(apiToken)) return true
    await new Promise((r) => setTimeout(r, 300))
  }
  return false
}

function stopFlask() {
  if (!flaskProc) return
  const pid = flaskProc.pid
  flaskProc = null
  if (!pid) return
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true })
  } else {
    try { process.kill(pid, 'SIGTERM') } catch { /* ignore */ }
  }
}

function startStaticAndProxyServer(distDir, apiToken) {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = req.url || '/'

      if (reqUrl === '/api' || reqUrl.startsWith('/api/')) {
        const targetPath = reqUrl.replace(/^\/api/, '') || '/'
        const headers = { ...req.headers, host: `${FLASK_HOST}:${FLASK_PORT}` }
        if (apiToken) headers.authorization = `Bearer ${apiToken}`

        const proxyReq = http.request(
          {
            host: FLASK_HOST,
            port: FLASK_PORT,
            path: targetPath,
            method: req.method,
            headers,
          },
          (proxyRes) => {
            res.writeHead(proxyRes.statusCode || 502, proxyRes.headers)
            proxyRes.pipe(res)
          },
        )
        proxyReq.on('error', () => {
          if (!res.headersSent) {
            res.writeHead(502, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({ error: 'Flask backend unreachable' }))
          }
        })
        req.pipe(proxyReq)
        return
      }

      const cleanPath = decodeURIComponent(reqUrl.split('?')[0])
      let filePath = path.join(distDir, cleanPath === '/' ? 'index.html' : cleanPath)
      if (!filePath.startsWith(distDir) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(distDir, 'index.html')
      }
      const ext = path.extname(filePath).toLowerCase()
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' })
      fs.createReadStream(filePath).pipe(res)
    })

    server.on('error', reject)
    server.listen(0, FLASK_HOST, () => {
      const addr = server.address()
      resolve({ server, url: `http://${FLASK_HOST}:${addr.port}` })
    })
  })
}

let hiddenToTray = false

function showMainWindow() {
  if (!mainWin) return
  if (mainWin.isMinimized()) mainWin.restore()
  mainWin.show()
  mainWin.focus()
  if (hiddenToTray) {
    hiddenToTray = false
    mainWin.webContents
      .executeJavaScript("window.dispatchEvent(new CustomEvent('spectrum:reopen-from-tray'))")
      .catch(() => {})
  }
}

function createTray() {
  if (tray) return
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png')
  const img = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty()
  tray = new Tray(img)
  tray.setToolTip('Spectrum')
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open Spectrum', click: () => showMainWindow() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true
        app.quit()
      },
    },
  ]))
  tray.on('click', () => showMainWindow())
  tray.on('double-click', () => showMainWindow())
}

function createWindow(startUrl) {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png')
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1000,
    minHeight: 700,
    title: 'Spectrum',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    backgroundColor: '#121212',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
    },
  })

  mainWin = win

  // Hide to taskbar tray on window close; only fully quit via tray -> Quit.
  win.on('close', (e) => {
    if (!isQuitting) {
      e.preventDefault()
      hiddenToTray = true
      win.hide()
    }
  })

  win.on('closed', () => {
    if (mainWin === win) mainWin = null
  })

  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: 'deny' }
  })

  win.loadURL(startUrl)
  if (isDev) {
    win.webContents.openDevTools({ mode: 'detach' })
  }
}

app.on('second-instance', () => {
  showMainWindow()
})

app.whenReady().then(async () => {
  if (!gotLock) return

  let dataDir
  if (!isDev) {
    dataDir = getPackagedDataDir()
    ensurePackagedEnv(dataDir)
  } else {
    dataDir = findDevRepoDir()
  }

  const apiToken = loadApiToken(dataDir)
  await ensureServerRunning({ dataDir, apiToken })

  let startUrl = 'http://localhost:3000'
  if (!isDev) {
    const distDir = path.join(__dirname, '..', 'dist')
    const started = await startStaticAndProxyServer(distDir, apiToken)
    uiServer = started.server
    startUrl = started.url
  }

  createTray()
  createWindow(startUrl)

  app.on('activate', () => {
    if (mainWin) {
      showMainWindow()
    } else {
      createWindow(startUrl)
    }
  })
})

app.on('before-quit', () => {
  isQuitting = true
  stopFlask()
  if (uiServer) {
    uiServer.close()
    uiServer = null
  }
  if (tray) {
    tray.destroy()
    tray = null
  }
})

app.on('window-all-closed', () => {
  // Keep running in the tray until Quit is selected from the taskbar tray menu.
})
