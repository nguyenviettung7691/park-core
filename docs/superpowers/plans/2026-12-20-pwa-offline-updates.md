# Offline Access and Updates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** After one online visit, Park-Core works fully without internet, and new releases arrive whole without interrupting a drive.

**Architecture:** `vite-plugin-pwa` generates `dist/sw.js`, which saves every built file. Our own small page-side controller (`src/pwa/offline.ts`) registers it and reports status. `createApp` decides when checking, updating and reloading are safe, and the main menu shows the status.

**Tech Stack:** TypeScript, Vite 8, `vite-plugin-pwa` 2.0.0 (Workbox 7.4.1), Vitest + jsdom, Playwright (Chromium).

**Spec:** [GitHub issue #4](https://github.com/nguyenviettung7691/park-core/issues/4), requirements 1–3, plus the matching parts of 5, Testing and Documentation. Requirement 4 (installation) gets its own plan.

## Global Constraints

- Works on GitHub Pages at `/` with no custom server headers.
- The service worker is off in `npm run dev` and active only in the production build.
- Never show the update notice or reload during a briefing, loading, drive, pause or recap.
- Saved settings, progress, calibration and history are never changed or cleared.
- All text lives in `src/messages.ts`. Exact copy: `Sẵn sàng dùng ngoại tuyến`, `Đã có phiên bản mới.`, `Cập nhật ngay`.
- No manifest, icons or install button in this plan (`manifest: false`).
- Follow `AGENTS.md`: run `npm run test:affected` before the PR and wait on the app, never the clock.

## Decisions from checking the plugin

Checked against a throwaway build of this repo in Chrome 159:

- **Fingerprints need a setting.** By default the plugin treats everything under `assets/` as already fingerprinted, so all eight GLBs get `revision: null` and a changed model would never be noticed. `dontCacheBustURLsMatching` must match only Vite's hashed JS and CSS.
- **Do not use `virtual:pwa-register`.** In prompt mode it reloads each tab as soon as a new worker takes over, which breaks requirement 3.7. Use the browser's service worker API directly.
- **No navigation fallback.** It would answer unknown addresses with the app. Ignoring URL parameters is enough for `/?x=1` and `/benchmark.html?x=1`.
- **A tab left on an old release cannot load more models.** The switch deletes the old files. If that tab then retries or opens a lesson, it goes to the main menu and reloads there, so releases never mix (3.6, 3.7).
- **Playwright's `page.route` does not see requests answered by a service worker.** Existing production tests therefore block service workers; only the offline spec allows them.
- **Async predicates:** poll resolved values with `expect.poll(() => page.evaluate(...))`. `page.waitForFunction` returned too early with an async predicate in this check.

## Review Focus

1. **Hard reload (Ctrl+F5), then "Cập nhật ngay":** the page has no controlling worker, but the update must still reload it once. (Task 2)
2. **"Cập nhật ngay" pressed, then a lesson started before the switch finishes:** the lesson continues, and the reload waits for the main menu. (Task 3)
3. **Status arrives while the learner is using a menu control:** focus and open sections stay as they are. (Task 3)
4. **"Cập nhật ngay" pressed twice, or the menu redrawn before the reload:** only one reload. (Task 2)
5. **Offline address with parameters, such as `/?utm=x` or `/benchmark.html?run=1`:** the right page opens. (Task 4)

## File Structure

| File | Responsibility |
|---|---|
| `vite.config.ts` | Generate the service worker and its file list |
| `src/pwa/offline.ts` | Wrap the browser API: register, status, check, apply, reload |
| `src/ui/offline-status.ts` | Draw and refresh the menu status in place |
| `src/app.ts` | Decide when it is safe to check, update and reload |
| `src/main.ts` | Start the controller in production |
| `tests/production/precache.spec.ts` | Prove the offline list is complete and fingerprinted |
| `tests/production/release-server.ts` | Serve `dist` as release 1 or 2, fail files, go down |
| `tests/production/offline.spec.ts` | Real-browser offline and update journeys |

---

### Task 1: Generate a complete offline file list

**Files:**
- Modify: `package.json`, `package-lock.json`, `vite.config.ts`, `playwright.production.config.ts`
- Test: `tests/production/precache.spec.ts`

**Interfaces:**
- Produces: `dist/sw.js` at URL `/sw.js`. It accepts the message `{ type: 'SKIP_WAITING' }` and takes control of open pages when it activates.

- [ ] **Step 1: Write the failing test.** Read `dist` with `node:fs`; no browser page is needed. Parse entries from `sw.js` with `/\{url:"([^"]+)",revision:(null|"[0-9a-f]{32}")\}/g`.

```ts
const NOT_SAVED = /^(CNAME|sw\.js|workbox-[^/]+\.js|assets\/LICENSE|fonts\/OFL-[^/]+\.txt)$/;
const HASHED = /^assets\/[^/]+-[\w-]{8}\.(js|css)$/;

test('every built file is saved for offline use or listed as excluded', () => {
  expect([...entries.keys()].sort()).toEqual(distFiles.filter((file) => !NOT_SAVED.test(file)).sort());
  expect([...entries.keys()].filter((file) => file.endsWith('.glb'))).toHaveLength(8);
});

test('files with stable names are fingerprinted by content', () => {
  for (const [file, revision] of entries) {
    expect(revision, file).toBe(HASHED.test(file) ? null : md5(readFileSync(join('dist', file))));
  }
});
```

`entries` is `Map<string, string | null>`; `distFiles` are paths relative to `dist` with `/` separators.

- [ ] **Step 2: Run it and see it fail**

Run: `npm run build`, then `npm run test:production -- precache.spec.ts`
Expected: FAIL, `dist/sw.js` does not exist.

- [ ] **Step 3: Add the plugin.** Run `npm i -D -E vite-plugin-pwa@2.0.0`, then add to `vite.config.ts`:

```ts
plugins: [VitePWA({
  strategies: 'generateSW',
  registerType: 'prompt',
  injectRegister: false, // src/pwa/offline.ts registers it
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
```

- [ ] **Step 4: Keep existing production tests off the service worker.** Add `serviceWorkers: 'block'` to `use` in `playwright.production.config.ts`, with a comment that `page.route` cannot see requests a worker answers.

- [ ] **Step 5: Run the checks**

Run at the same time: `npm test` and `npm run typecheck`. Then `npm run build`, then `npm run test:production`.
Expected: all PASS; the build reports 36 precached entries.

- [ ] **Step 6: Commit** `vite.config.ts`, the package files, the Playwright config, the test and this plan: `feat: generate the offline file list (#4)`

---

### Task 2: Offline controller

**Files:**
- Create: `src/pwa/offline.ts`
- Modify: `tests/browser/affected-map.json` (add `{ "paths": ["src/pwa/**"], "specs": [] }`; production tests cover it)
- Test: `src/pwa/offline.test.ts`

**Interfaces:**
- Produces:

```ts
export interface OfflineStatus {
  readonly ready: boolean;       // this page is served by a complete saved release
  readonly updateReady: boolean; // a newer release is fully downloaded and waiting
  readonly outdated: boolean;    // a newer release took over; this page must reload
}
export interface OfflineController {
  start(): Promise<void>;        // never rejects
  status(): OfflineStatus;
  subscribe(listener: () => void): () => void;
  checkForUpdate(): void;        // silent on failure
  applyUpdate(): void;
  reload(): void;                // at most once
}
export function createOffline(
  container: ServiceWorkerContainer | null, reloadPage: () => void,
): OfflineController;
```

- [ ] **Step 1: Write failing tests** with a fake container and registration built on `EventTarget`. The fake lets each test set `controller`, `active`, `waiting` and `installing`, and dispatch `controllerchange`, `updatefound` and `statechange`.

| Test name | Assertions |
|---|---|
| `registers /sw.js` | `register` called once with `'/sw.js'` |
| `first install becomes ready without counting as an update` | No controller or active worker at start; set `controller`, fire `controllerchange`: `{ ready: true, updateReady: false, outdated: false }`, listener called |
| `a later visit is ready at once` | Controller present before `start()`: `ready` is true |
| `a first install that fails never becomes ready` | Worker goes to `redundant`: all three flags false |
| `a downloaded release is offered` | Active worker present; `updatefound`, then installing worker reaches `installed` and becomes `waiting`: `updateReady` true, listener called |
| `a release already waiting at start is offered` | `updateReady` true after `start()` |
| `applyUpdate asks the waiting worker to take over` | `waiting.postMessage` called with `{ type: 'SKIP_WAITING' }`; `reloadPage` not called |
| `a takeover marks the page outdated but does not reload it` | Controller present, fire `controllerchange`: `outdated` true, `reloadPage` not called |
| `a takeover after a hard reload also marks it outdated` | `controller` null but `active` set at registration; fire `controllerchange`: `outdated` true |
| `reload runs once` | `reload()` twice: `reloadPage` called once |
| `start checks for an update when a release is already saved` | `active` set: `registration.update` called once; not called on a first install |
| `failures stay silent` | Null container, rejected `register`, rejected `update`: `start()` resolves, flags false, no unhandled rejection |
| `unsubscribe stops notifications` | Listener not called after its unsubscribe function runs |

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/pwa/offline.test.ts`
Expected: FAIL, cannot resolve `./offline`.

- [ ] **Step 3: Implement `src/pwa/offline.ts`.** Derive values instead of storing them where possible:
  - `ready` = `container.controller !== null`
  - `updateReady` = `registration.waiting !== null && registration.active !== null`
  - Keep a private `hadRelease` flag: true if a controller existed at creation or `registration.active` existed when `register` resolved. On `controllerchange`, set `outdated` if `hadRelease` is true, then set `hadRelease` to true.
  - Attach the `controllerchange` listener before registering, and watch `registration.installing` both immediately and on `updatefound`.

- [ ] **Step 4: Run the checks**

Run at the same time: `npx vitest run src/pwa src/test/affected-tests.test.mjs` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit** `feat: add the offline controller (#4)`

---

### Task 3: Menu status and safe update moments

**Files:**
- Create: `src/ui/offline-status.ts`, `src/ui/offline-status.test.ts`
- Modify: `src/messages.ts`, `src/runtime-types.ts`, `src/ui/main-menu.ts`, `src/ui/screens.ts`, `src/app.ts`, `src/style.css`
- Test: `src/app.test.ts`, `src/ui/main-menu.test.ts`

**Interfaces:**
- Consumes: `OfflineController` and `OfflineStatus` from `src/pwa/offline.ts`.
- Produces:
  - `AppDeps.offline?: OfflineController`
  - `ScreenAction` member `{ readonly type: 'apply-update' }`
  - `ShellView.offline?: OfflineStatus`, passed on to `MainMenuDeps.offline?: OfflineStatus`
  - `mountOfflineStatus(parent: HTMLElement, status: OfflineStatus | undefined, onUpdate: () => void): void` creates `#offline-status`
  - `refreshOfflineStatus(root: HTMLElement, status: OfflineStatus): void` updates it in place
  - Messages: `offlineReady`, `updateAvailable`, `updateNow`, with the exact copy above

- [ ] **Step 1: Write failing UI tests**

| Test name | Assertions |
|---|---|
| `shows nothing before the app is saved` | No visible text; `#update-now` hidden |
| `shows the ready text` | `#offline-ready` has `role="status"` and text `Sẵn sàng dùng ngoại tuyến` |
| `shows the update notice and button` | `#update-available` has `role="status"` and text `Đã có phiên bản mới.`; `#update-now` reads `Cập nhật ngay`; clicking calls `onUpdate` once and disables the button |
| `refresh keeps the same elements` | `#offline-ready` is the same node before and after `refreshOfflineStatus` |
| `the menu places the status above the setup panel` (`main-menu.test.ts`) | `#offline-status` comes before `.setup-panel` |

- [ ] **Step 2: Write failing app tests** in `src/app.test.ts`. Use a fake `OfflineController` with settable status, `vi.fn()` methods and `emit()`.

| Test name | Assertions |
|---|---|
| `a status change updates the menu without moving focus` | Focus the free-drive button and open `.full-controls`; emit ready: text appears, the same button has focus, details still open |
| `the update button applies the update` | Click `Cập nhật ngay`: `applyUpdate` called once |
| `no update notice outside the menu` | Emit `updateReady` while loading, in briefing, driving, paused and in a recap: no `#offline-status`, `reload` not called; it appears after returning to the menu |
| `an outdated menu reloads` | Emit `outdated` on the plain menu: `reload` called |
| `an outdated session reloads only at the menu` | Emit `outdated` while driving: not called; after `leaveRunning()`: called |
| `starting a lesson right after pressing update is not interrupted` | Click update, start the lesson, emit `outdated`: not called until the menu returns |
| `an open popup delays the reload` | Emit `outdated` with Settings open: not called until it closes |
| `an outdated tab does not load models` | Emit `outdated` in a failed recap, click retry: `loadSceneAssets` not called again, menu shown, `reload` called |
| `models that were loading during a takeover are discarded` | Emit `outdated` before the asset promise resolves: assets disposed, menu shown, `reload` called |
| `returning to the menu checks for an update` | `checkForUpdate` called once per return, and not again when a menu select redraws the menu |
| `dispose unsubscribes` | The fake's unsubscribe function was called |

- [ ] **Step 3: Run them and see them fail**

Run: `npx vitest run src/ui/offline-status.test.ts src/ui/main-menu.test.ts src/app.test.ts`
Expected: the new tests FAIL; existing ones PASS.

- [ ] **Step 4: Implement the status element.** Both text elements always exist, so screen readers announce changes; only their text and the button's `hidden` change. Mount it in `renderMainMenu` directly after the storage notices. Style the update row with the existing `popup-callout popup-callout--accent` look and the ready text as small `--text-muted` text. When both are empty, take `#offline-status` out of the layout with `position: absolute`, so `.menu-body` has no extra gap; do not use `display: none`.

- [ ] **Step 5: Implement the app rules in `src/app.ts`**
  - "At the menu" means `view.state.kind === 'menu'`, `view.preview === 'closed'`, no overlay and not calibrating.
  - At the end of `drawScreen()`: at the menu and outdated, call `reload()`; otherwise, on arriving from any other view, call `checkForUpdate()`.
  - On an offline status change: at the menu and outdated, call `reload()`; otherwise refresh `#offline-status` if present. Never call `drawScreen()` for this.
  - In `openPreview()`, before loading and again when loading finishes: if outdated, dispose any loaded assets and run the existing `menu` action.

- [ ] **Step 6: Run the checks**

Run at the same time: `npm test` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 7: Commit** `feat: show offline status and updates in the main menu (#4)`

---

### Task 4: Turn it on and prove it in a browser

**Files:**
- Modify: `src/main.ts`
- Create: `tests/production/release-server.ts`
- Test: `tests/production/offline.spec.ts`

**Interfaces:**
- Consumes: `createOffline` (Task 2), `AppDeps.offline` (Task 3), `enterLessonMenu` from `tests/ui-journey.ts`.
- Produces:

```ts
export interface ReleaseServer {
  readonly url: string;                  // http://127.0.0.1:<free port>/
  publish(release: 1 | 2): void;
  failOn(pattern: RegExp | null): void;  // matching paths answer 503
  stop(): Promise<void>;                 // closes open connections too
}
export function startReleaseServer(): Promise<ReleaseServer>;
```

- [ ] **Step 1: Write the release server.** It serves `dist` with correct content types, `cache-control: max-age=600` as GitHub Pages does, and an `x-release` header with the current release number. For release 2 it changes every 32-character revision inside `sw.js`, as new file contents would. Saved responses keep their headers, so `x-release` shows which release a file came from.

- [ ] **Step 2: Write the failing browser tests** with `test.use({ serviceWorkers: 'allow' })` and a new server per test. "Offline" means `await server.stop()`.

| Test name | Journey and assertions |
|---|---|
| `works offline right after the first download` | Set a `window` marker; wait for the ready text; stop the server; without reloading, start lesson 1, return to the menu and start a free drive: `#simulation` visible both times, marker still set |
| `reloads offline with every file saved` | Ready, stop, reload: menu visible and ready text shown; all 8 GLBs and every font return 200; no page errors |
| `opens the right page offline` | `/?utm=x` shows the app; `/benchmark.html` and `/benchmark.html?run=1` show the benchmark; the panel under Settings also opens |
| `an interrupted download is never called ready and is retried` | Fail `cuv.glb`; registration ends with no active worker; ready text absent; a sedan lesson still starts online; clear the failure and reload: ready |
| `an update is offered in the menu and replaces the whole release` | Ready on 1, publish 2, open and close Settings: notice shown while `sedan.glb` still reports release 1; click `Cập nhật ngay`; page reloads; all GLBs and fonts report release 2; saved entries return to the original count |
| `an update keeps saved data` | Choose CUV and seed one raw record in `park-core.attempt-history` / `attempts`; after updating, every `park-core.*` localStorage value and that record are identical |
| `updating one tab leaves a drive in another alone` | Tab B is driving; update from tab A; B keeps its marker and `#simulation`; return B to the menu: marker gone, release 2 |
| `an ignored update takes over after all tabs close` | Wait for the notice, open a blank page, close every app page, open the app again: release 2 and no notice |

- [ ] **Step 3: Run them and see them fail**

Run: `npm run build`, then `npm run test:production -- offline.spec.ts`
Expected: FAIL, the ready text never appears.

- [ ] **Step 4: Start the controller in `src/main.ts`.** Only when `import.meta.env.PROD`: create it with `navigator.serviceWorker`, or `null` when that is missing or reading it throws, and with `() => window.location.reload()`. Pass it to `createApp` as `offline`. Call `start()` after the window `load` event, or at once if the page has already loaded. Keep the existing `onObservation` behaviour in development.

- [ ] **Step 5: Run the checks**

Run: `npm run build`, then `npm run test:production`
Expected: all PASS, including the existing pages and benchmark specs.

- [ ] **Step 6: Confirm development is unaffected.** Run `npm run dev`, open the app and evaluate `await navigator.serviceWorker.getRegistrations()`.
Expected: `[]`. Stop the server you started.

- [ ] **Step 7: Commit** `feat: enable offline use and updates in production (#4)`

---

### Task 5: Documentation and final verification

**Files:**
- Modify: `README.md`, `docs/tech-design.md`

- [ ] **Step 1: Update `README.md`.** Add an "Offline use" feature entry: one complete online visit, the ready text, what works offline, and how updates are offered. Under Deployment, add:
  - Learners move to a release when they press `Cập nhật ngay` or close all tabs; a normal rollback through `main` reaches them the same way.
  - To withdraw offline support, set `selfDestroying: true` in the `VitePWA` options and deploy. The worker removes itself and its saved files. It reloads open tabs once, even during a drive, so use it only for emergencies. Keep that worker deployed, because deleting `sw.js` would leave existing learners on the old one.

- [ ] **Step 2: Update `docs/tech-design.md`.** Section 6: saved release files are separate from learner records. Section 9: what is saved, why GLBs need content fingerprints, when a tab may reload, and the rule for outdated tabs.

- [ ] **Step 3: Run the final checks, one after another**

Run: `npm run test:affected -- --dry-run`, then `npm run test:affected`, then `npm run build`, then `npm run test:production`
Expected: the dry run selects the full browser suite, because `package.json` and `vite.config.ts` are not in the map. All PASS. If the full suite was not run locally, add the `full-tests` label to the PR.

- [ ] **Step 4: Commit** `docs: describe offline use and updates (#4)`

- [ ] **Step 5: Open a draft PR** that says "Part of #4", not "Closes #4", because installation is still to come.

- [ ] **Step 6: After the owner merges and the site deploys,** check the live site once in Chrome: wait for the ready text, go offline, reload and start a lesson.
