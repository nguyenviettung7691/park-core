import pkg from './package.json' with { type: 'json' };
import { defineConfig } from 'vitest/config';
import { VitePWA } from 'vite-plugin-pwa';
import { guidePdfs } from './tools/guide/vite-plugin.ts';
import { standInLock } from './tools/stand-in-lock.ts';

declare const process: { readonly env: Readonly<Record<string, string | undefined>> };

export default defineConfig({
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_REVISION__: JSON.stringify(process.env.GITHUB_SHA ?? 'unavailable'),
  },
  // `.superpowers` holds throwaway work, such as recordings of browser tests. Watching it slows the dev server
  // with every file written there, until models take seconds to arrive.
  server: { watch: { ignored: ['**/.superpowers/**'] } },
  build: {
    rollupOptions: {
      input: { main: 'index.html', benchmark: 'benchmark.html' },
    },
  },
  // Offline use (#4): a generated service worker saves every built file. It is active only in
  // the production build; src/pwa/offline.ts registers it.
  plugins: [guidePdfs(), process.env.PARK_CORE_STAND_IN_LOCK === '1' && standInLock(), VitePWA({
    strategies: 'generateSW',
    registerType: 'prompt',
    injectRegister: false,
    // The icons are saved through globPatterns (png), with the Apple touch icon the manifest does not list.
    includeManifestIcons: false,
    manifest: {
      id: '/',
      name: 'Park-Core',
      short_name: 'Park-Core',
      description: 'Mô phỏng luyện đỗ xe 3D',
      lang: 'vi',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#07050c',
      background_color: '#07050c',
      // Rendered from public/park-core-mark.svg by `npm run icons:generate`.
      icons: [
        { src: '/icons/park-core-192.png', sizes: '192x192', type: 'image/png' },
        { src: '/icons/park-core-512.png', sizes: '512x512', type: 'image/png' },
        { src: '/icons/park-core-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
      ],
    },
    workbox: {
      globPatterns: ['**/*.{html,js,css,glb,woff2,svg,png,jpg,webp,pdf}'],
      // The menu links only the Vietnamese guide (#133); the README links this one.
      globIgnores: ['**/park-core-user-guide-en.pdf'],
      // The project's own asset gate for a vehicle and map pair; the 2 MiB default leaves out the largest map.
      maximumFileSizeToCacheInBytes: 5_000_000,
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
    // All four cores of a CI runner: Vitest itself would leave one idle.
    ...(process.env.CI ? { maxWorkers: 4 } : {}),
    // Vitest's 5 s is too near what the longest tests take on a slow runner.
    testTimeout: 20_000,
    // `npm test` runs the project `unit`: every test file, the sweeps with a few fixed cases. The full-tests
    // workflow also runs `nightly`: the sweeps with all their cases (#146). Vitest without a project, and with it
    // `npm run test:affected`, runs both. src/world/sweep-test-utils.ts reads `everyCase`.
    projects: [
      { extends: true, test: { name: 'unit', include: ['src/**/*.test.{ts,mjs}'], provide: { everyCase: false } } },
      { extends: true, test: { name: 'nightly', include: ['src/**/*.sweep.test.ts'], provide: { everyCase: true } } },
    ],
    reporters: ['default', ...(process.env.GITHUB_ACTIONS === 'true' ? ['github-actions'] : []),
      './tools/unit-time-budget.mjs'],
  },
});
