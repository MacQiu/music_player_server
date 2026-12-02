import fs from 'fs';
import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// GitHub Pages serves project sites from /<repo-name>/.
const base = process.env.PWA_BASE ?? '/music_player_server/';

// Use the shared mkcert certs for local HTTPS dev so iPhone camera/PWA APIs work over LAN.
const certPath = path.resolve(__dirname, '..', 'certs', 'cert.pem');
const keyPath = path.resolve(__dirname, '..', 'certs', 'key.pem');
const httpsConfig = fs.existsSync(certPath) && fs.existsSync(keyPath)
  ? { cert: fs.readFileSync(certPath), key: fs.readFileSync(keyPath) }
  : undefined;

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Spectrum',
        short_name: 'Spectrum',
        description: 'Personal music player with offline playback',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#121212',
        theme_color: '#121212',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        skipWaiting: true,
        clientsClaim: true,
        cleanupOutdatedCaches: true,
        globPatterns: ['**/*.{js,css,html,png,svg,woff,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/\/local-audio\//],
        importScripts: ['local-audio-sw.js'],
        // Server data lives in IndexedDB; never let the SW cache API responses.
        runtimeCaching: [],
      },
      devOptions: { enabled: true },
    }),
  ],
  server: { port: 5173, https: httpsConfig },
});
