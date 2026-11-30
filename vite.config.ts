import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  base: '/',
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.png', 'robots.txt', 'icons/apple-touch-icon.png'],
      manifest: {
        name: 'Omnacare Administrative',
        short_name: 'Omnacare',
        description: 'Patient records, treatment, billing and practice records for Omnacare Multidisciplinary Practice',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#1c2b3a',
        theme_color: '#1c2b3a',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // App shell only. Patient data always comes from Supabase over the network and is never cached by the service worker.
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        globIgnores: [
          // jsPDF's optional HTML-rendering helpers: never used by the app
          '**/html2canvas-*',
          '**/purify.es-*',
          '**/index.es-*',
        ],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
    }),
  ],
  test: {
    include: ['src/**/*.test.ts'],
  },
});
