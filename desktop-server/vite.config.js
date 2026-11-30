import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function loadRootToken() {
  if (process.env.SPECTRUM_API_TOKEN) return process.env.SPECTRUM_API_TOKEN.trim()
  const envPath = path.resolve(__dirname, '..', '.env')
  if (!fs.existsSync(envPath)) return ''
  try {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/)
    for (const raw of lines) {
      const line = raw.trim()
      if (!line || line.startsWith('#') || !line.includes('=')) continue
      const idx = line.indexOf('=')
      const k = line.slice(0, idx).trim()
      if (k === 'SPECTRUM_API_TOKEN') {
        return line.slice(idx + 1).trim().replace(/^["']|["']$/g, '')
      }
    }
  } catch { /* ignore */ }
  return ''
}

const apiToken = loadRootToken()

export default defineConfig({
  base: './',
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    proxy: {
      '/api': {
        target: 'http://localhost:5000',
        changeOrigin: true,
        rewrite: (p) => p.replace(/^\/api/, ''),
        ...(apiToken ? { headers: { Authorization: `Bearer ${apiToken}` } } : {}),
      },
    },
  },
})
