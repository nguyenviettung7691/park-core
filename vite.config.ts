import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';

declare const process: { readonly env: Readonly<Record<string, string | undefined>> };

export default defineConfig({
  define: {
    __BUILD_REVISION__: JSON.stringify(process.env.GITHUB_SHA ?? 'unavailable'),
  },
  build: {
    rollupOptions: {
      input: { main: 'index.html', benchmark: 'benchmark.html' },
    },
  },
  // Offline use (#4): a generated service worker saves every built file. It is active only in
  // the production build; src/pwa/offline.ts registers it.
  plugins: [VitePWA({
    strategies: 'generateSW',
    registerType: 'prompt',
    injectRegister: false,
    manifest: false,
    workbox: {
      globPatterns: ['**/*.{html,js,css,glb,woff2,svg}'],
      // Only Vite's hashed JS/CSS. The default also skips the GLBs, so changed models would be missed.
      dontCacheBustURLsMatching: /^assets\/[^/]+-[\w-]{8}\.(?:js|css)$/,
      ignoreURLParametersMatching: [/.*/],
      navigateFallback: null,
      clientsClaim: true,
      skipWaiting: false,
      cleanupOutdatedCaches: true,
    },
  })],
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.mjs'],
  },
});
