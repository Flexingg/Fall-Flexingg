import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig(({ mode }) => ({
  // Lets the launch splash tell a new build (first launch after an update) from a repeat launch.
  define: { __APP_BUILD__: JSON.stringify(Date.now().toString(36)) },
  plugins: [
    react(),
    // The Android app ships its assets inside the APK; no service worker there.
    mode !== 'native' &&
      VitePWA({
        registerType: 'autoUpdate',
        includeAssets: ['icons/favicon.svg', 'icons/apple-touch-icon.png'],
        manifest: {
          name: 'Gauntlet',
          short_name: 'Gauntlet',
          description: 'Fitness challenges with your friends, whatever watch or app they use.',
          theme_color: '#0c0c0d',
          background_color: '#0c0c0d',
          display: 'standalone',
          orientation: 'portrait',
          start_url: '/',
          scope: '/',
          categories: ['fitness', 'health', 'sports'],
          // Long-press the installed app's icon.
          shortcuts: [
            {
              name: 'Sync now',
              url: '/?sync=1',
              icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
            {
              name: 'New challenge',
              url: '/c/new',
              icons: [{ src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' }],
            },
          ],
          icons: [
            { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            {
              src: '/icons/maskable-512.png',
              sizes: '512x512',
              type: 'image/png',
              purpose: 'maskable',
            },
          ],
        },
        workbox: {
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/\.well-known\//, /^\/__\//],
          globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
          // Web Push: show notifications and open the app when one is tapped (public/push-sw.js).
          importScripts: ['/push-sw.js'],
        },
      }),
  ],
  server: { port: 5173 },
  preview: { port: 4173 },
  build: {
    target: 'es2022',
    sourcemap: true,
    rollupOptions: {
      output: {
        // Big libraries that rarely change get their own files, so an app update does not make
        // the web app download them again.
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (
            /[\\/]node_modules[\\/](\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(react-dom|react|scheduler)[\\/]/.test(
              id,
            )
          )
            return 'react';
          if (/[\\/]react-router[\\/]/.test(id)) return 'router';
          if (/[\\/]@tanstack[\\/]/.test(id)) return 'query';
          if (/[\\/]@?firebase[\\/]/.test(id)) return 'firebase';
          return undefined;
        },
      },
    },
  },
}));
