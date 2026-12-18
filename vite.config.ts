/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type Plugin } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { readFileSync } from 'node:fs'

// Where the app is served from: '/' locally, '/opendeck/' on GitHub Pages (set by the deploy workflow).
const base = process.env.BASE_PATH || '/'

/**
 * Content Security Policy for the built app (a <meta> tag, because static hosts
 * such as GitHub Pages cannot set headers). Scripts, workers and the audio
 * worklet come only from OpenDeck itself; the only outside sites are YouTube's
 * official player and Google's YouTube Data API. Not applied to the dev server,
 * whose hot reload needs inline scripts.
 */
export const CSP = [
  "default-src 'self'",
  "script-src 'self' https://www.youtube.com",
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "connect-src 'self' https://www.googleapis.com",
  "img-src 'self' data: blob: https://i.ytimg.com",
  "style-src 'self' 'unsafe-inline'",
  "media-src 'self' blob:",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ')

function contentSecurityPolicy(): Plugin {
  return {
    name: 'opendeck-csp',
    apply: 'build',
    transformIndexHtml: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' }],
  }
}

export default defineConfig({
  base,
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version) },
  plugins: [
    react(),
    tailwindcss(),
    contentSecurityPolicy(),
    VitePWA({
      // A new version waits until the user taps "Reload", so an update never interrupts a set.
      registerType: 'prompt',
      injectRegister: false,
      manifest: {
        id: base,
        name: 'OpenDeck',
        short_name: 'OpenDeck',
        description: 'An open-source, local-first two-deck DJ studio. Your music stays on your device.',
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'any',
        background_color: '#0b0d12',
        theme_color: '#0b0d12',
        categories: ['music', 'entertainment'],
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // The whole app (including the audio worklet and analysis worker) is cached so it opens offline.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: `${base}index.html`,
        cleanupOutdatedCaches: true,
        // Nothing from other sites is cached: YouTube and Google API requests always go to the network.
        runtimeCaching: [],
      },
    }),
  ],
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
  },
})
