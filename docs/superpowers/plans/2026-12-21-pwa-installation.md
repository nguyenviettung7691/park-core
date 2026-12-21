# Installation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Learners can install Park-Core as a desktop app with its own icon and window, from a button in the main menu.

**Architecture:** `vite-plugin-pwa` (already added in PR #122) also generates the web app manifest and saves it with its icons for offline use. A small controller, `src/pwa/install.ts`, holds the browser's install offer. `src/app.ts` shows or hides the menu button in place, as it does for the offline status.

**Tech Stack:** TypeScript, Vite 8, `vite-plugin-pwa` 2.0.0, Vitest + jsdom, Playwright (Chromium, Chrome DevTools Protocol).

**Spec:** [GitHub issue #4](https://github.com/nguyenviettung7691/park-core/issues/4), requirement 4, plus the matching parts of 5, Acceptance criteria, Testing and Documentation. Requirements 1–3 are in PR #122.

**Branch:** Start a new branch from `main` once #122 has merged. Until then, branch from `claude/sleepy-pare-f00d5f` and open the PR against it.

## Global Constraints

- Manifest values, exactly: name and short name `Park-Core`; description `Mô phỏng luyện đỗ xe 3D`; `lang: 'vi'`; `id`, `start_url` and `scope` `/`; `display: 'standalone'`; theme and background colour `#07050c`.
- Icons are made from `public/park-core-mark.svg`: 192×192, 512×512, a 512×512 maskable icon with a safe margin, and a 180×180 Apple touch icon.
- The button appears only when the browser offers installation, and never opens the dialog by itself.
- Button text in `src/messages.ts`: `installApp: 'Cài đặt ứng dụng'` (see the open question at the end).
- Production only, like the offline controller. `npm run dev` registers nothing and shows no button.
- Follow `AGENTS.md`: run `npm run test:affected` before the PR and wait on the app, never the clock.

## Decisions from checking the plugin and Chrome

Checked with a throwaway build of this repo in Chrome 159:

- With `manifest: {...}`, the plugin writes `manifest.webmanifest`, links it from both `index.html` and `benchmark.html`, and saves it and its icons for offline use. The Apple touch icon is not in the manifest, so `png` must be added to `globPatterns`.
- Chrome rendering the SVG with Playwright makes correct PNGs: transparent RGBA for the standard icons, and opaque RGB for the maskable and Apple icons. The icons are committed; generating them is a manual script, not a build step.
- Chrome's own installability check (CDP `Page.getInstallabilityErrors`) reports only `in-incognito` for this build. Every Playwright context is incognito, so tests ignore that one entry.
- Chrome does not fire `beforeinstallprompt` in incognito contexts, so the button journey dispatches a synthetic event with `prompt()` and `userChoice`.
- Icon artwork (my call): the standard icons are the mark at full size on transparency. The maskable and Apple icons place the mark at 60% on a full-bleed `#07050c` background. 60% keeps the tile's corners inside the maskable 80% safe circle.

## Review Focus

1. **The browser offers installation before the app is listening:** the button never shows. `createInstall` must run when `main.ts` loads, not after `load`. (Task 2, Task 4)
2. **Running inside the installed window:** no button, even if an offer event arrives. (Task 2)
3. **Two quick clicks:** the dialog opens once. (Task 2)
4. **An offer arrives while the learner is in a drive:** nothing redraws or moves focus; the button is there when the menu returns. (Task 3)
5. **`prompt()` rejects** (offer already used, or the browser refuses): no page error, and the button hides. (Task 2)

## File Structure

| File | Responsibility |
|---|---|
| `tools/generate-icons.mjs` | Render the four PNGs from the SVG mark (manual) |
| `public/icons/*.png` | Committed icons |
| `vite.config.ts`, `index.html` | Manifest, offline list, Apple touch icon link |
| `src/pwa/install.ts` | Hold the browser's install offer |
| `src/ui/install-button.ts` | Draw and refresh the menu button in place |
| `src/app.ts`, `src/ui/main-menu.ts`, `src/ui/screens.ts` | Wire it into the menu |
| `tests/production/install.spec.ts` | Manifest, icons, installability, button, offline |

---

### Task 1: Icons and manifest

**Files:**
- Create: `tools/generate-icons.mjs`, `public/icons/park-core-192.png`, `public/icons/park-core-512.png`, `public/icons/park-core-maskable-512.png`, `public/icons/apple-touch-icon-180.png`, `tests/production/install.spec.ts`
- Modify: `vite.config.ts`, `index.html`, `package.json` (script `"icons:generate": "node tools/generate-icons.mjs"`), `tests/production/precache.spec.ts`, `tests/browser/affected-map.json` (add `{ "paths": ["tools/generate-icons.mjs", "public/icons/**"], "specs": [] }`)

**Interfaces:**
- Produces: `/manifest.webmanifest`, linked from both pages, plus the four icon URLs above, all saved for offline use.

- [ ] **Step 1: Write failing production tests** in `install.spec.ts`. They use the existing production config (service workers blocked).

| Test name | Assertions |
|---|---|
| `the manifest describes the app` | `GET /manifest.webmanifest` JSON contains exactly the Global Constraints values, plus `icons` with the three manifest icons (`192x192`, `512x512`, `512x512` with `purpose: 'maskable'`), all `image/png`. Both `/` and `/benchmark.html` have `link[rel="manifest"]`. `/` has `link[rel="apple-touch-icon"][href="/icons/apple-touch-icon-180.png"]`. |
| `icons have the right sizes and shapes` | Draw each icon on a canvas in the page and check `naturalWidth` and `naturalHeight`. The standard icons have pixel (0,0) alpha 0 and an opaque centre. The maskable and Apple icons have pixel (0,0) equal to `rgba(7,5,12,255)`. |
| `Chrome accepts the app as installable` | CDP `Page.getInstallabilityErrors`: the error IDs, minus `in-incognito`, equal `[]`. CDP `Page.getAppManifest().errors` equals `[]`. |

In `precache.spec.ts`, add a test, `the manifest and icons are saved for offline use`: the entries include `manifest.webmanifest` and all four `icons/*.png`.

- [ ] **Step 2: Run them and see them fail**

Run: `npm run build`, then `npm run test:production -- install.spec.ts precache.spec.ts`
Expected: FAIL, the manifest returns 404 and the icons are missing.

- [ ] **Step 3: Write `tools/generate-icons.mjs`.** Use Playwright's `chromium`, with an optional `--channel <name>` argument passed to `launch`. For each icon, render the SVG as a data-URI `<img>` centred on a page of the icon's size, wait for `img.decode()`, and save `page.screenshot()` to `public/icons/<name>.png`. Use `omitBackground: true` for the transparent icons. Sizes, backgrounds and scales are as in "Decisions" above. Run it once: `node tools/generate-icons.mjs --channel chrome`.

- [ ] **Step 4: Configure the manifest.** In `vite.config.ts`, replace `manifest: false` with the Global Constraints values and the three manifest icons. Add `png` to `globPatterns`. In `index.html`, add `<link rel="apple-touch-icon" href="/icons/apple-touch-icon-180.png" />` after the icon link.

- [ ] **Step 5: Run the checks**

Run: `npm run build`, then `npm run test:production`
Expected: all PASS; the build reports 40 precached entries.

- [ ] **Step 6: Commit** `feat: add the web app manifest and icons (#4)`

---

### Task 2: Install controller

**Files:**
- Create: `src/pwa/install.ts`
- Test: `src/pwa/install.test.ts`

**Interfaces:**
- Produces:

```ts
export interface InstallController {
  /** The browser has offered installation and the app is not already in its own window. */
  available(): boolean;
  subscribe(listener: () => void): () => void;
  /** Opens the browser's install dialog once per offer. Never rejects. */
  prompt(): Promise<void>;
}
export function createInstall(win: Window): InstallController;
```

`BeforeInstallPromptEvent` is not in TypeScript's DOM types. Declare it locally as `Event` with `prompt(): Promise<void>` and `userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>`.

- [ ] **Step 1: Write failing tests.** The fake window is an `EventTarget` with `matchMedia(query)` returning `{ matches }`. Offer events are `Event('beforeinstallprompt', { cancelable: true })`, with `prompt` and `userChoice` added.

| Test name | Assertions |
|---|---|
| `an offer makes installation available` | After dispatch: `available()` true, `defaultPrevented` true, listener called |
| `listens from creation` | Dispatch immediately after `createInstall`: `available()` true |
| `inside the installed window nothing is offered` | `matchMedia('(display-mode: standalone)').matches` true: after dispatch, `available()` false and `defaultPrevented` false |
| `prompt opens the dialog once` | Two `prompt()` calls without awaiting: the event's `prompt` called once; `available()` false right after the first call |
| `after a choice the offer is gone until the browser offers again` | `userChoice` resolves `dismissed`: `available()` false; a new offer makes it true again |
| `installing hides the offer` | Dispatch `appinstalled`: `available()` false, listener called |
| `a refused prompt stays silent` | The event's `prompt` rejects: `prompt()` resolves and `available()` is false |
| `prompt without an offer does nothing` | Resolves; no error |
| `unsubscribe stops notifications` | Listener not called after unsubscribing |

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/pwa/install.test.ts`
Expected: FAIL, cannot resolve `./install`.

- [ ] **Step 3: Implement `src/pwa/install.ts`.** Clear the stored offer before awaiting `prompt()`, so the button hides at once and a second click finds nothing.

- [ ] **Step 4: Run the checks**

Run at the same time: `npx vitest run src/pwa` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit** `feat: add the install controller (#4)`

---

### Task 3: Install button in the main menu

**Files:**
- Create: `src/ui/install-button.ts`, `src/ui/install-button.test.ts`
- Modify: `src/messages.ts`, `src/runtime-types.ts`, `src/ui/main-menu.ts`, `src/ui/screens.ts`, `src/app.ts`, `src/style.css`
- Test: `src/app.test.ts`, `src/ui/main-menu.test.ts`

**Interfaces:**
- Consumes: `InstallController` (Task 2).
- Produces:
  - `AppDeps.install?: InstallController`
  - `ShellView.installAvailable?: boolean`, passed on as `MainMenuDeps.installAvailable?: boolean`
  - `ScreenAction` member `{ readonly type: 'install-app' }`
  - `mountInstallButton(parent: HTMLElement, available: boolean, onInstall: () => void): void` creates `#install-app`
  - `refreshInstallButton(button: HTMLButtonElement, available: boolean): void`
  - Message `installApp`

- [ ] **Step 1: Write failing tests**

| Test name (file) | Assertions |
|---|---|
| `hidden until the browser offers installation` (`install-button.test.ts`) | `available` false: `#install-app` exists and `hidden` |
| `shows the install button and reports a click` (`install-button.test.ts`) | `available` true: visible, text `Cài đặt ứng dụng`, `type="button"`; click calls `onInstall` once |
| `refresh toggles the same button` (`install-button.test.ts`) | Same node; `hidden` follows `available` |
| `the install button sits in the menu header` (`main-menu.test.ts`) | `#install-app` is inside `.menu-header` |
| `an install offer shows the button without moving focus` (`app.test.ts`) | Fake controller: focus the free-drive button; emit available: `#install-app` visible and focus unchanged |
| `the install button opens the browser dialog` (`app.test.ts`) | Click: `prompt` called once |
| `an offer during a drive appears back at the menu` (`app.test.ts`) | Open a free drive, emit available: nothing redrawn; after `leaveRunning()`, `#install-app` is visible |
| `dispose stops following install offers` (`app.test.ts`) | Unsubscribe called |

Assert exact strings in tests, not `messages.installApp`. An undefined key would make the comparison `undefined === undefined` and pass.

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run src/ui/install-button.test.ts src/ui/main-menu.test.ts src/app.test.ts`
Expected: the new tests FAIL; existing ones PASS.

- [ ] **Step 3: Implement.**
  - Mount the button at the end of `.menu-header`, after the badges, with a download icon added to `ICONS` in `main-menu.ts`. Style it as a `quiet-action`, compact enough to sit beside the badges.
  - `app.ts` passes `installAvailable: deps.install?.available()` in the view, as it does for `offline`.
  - On a change, refresh `#install-app` in place. Never call `drawScreen()` for it.
  - `'install-app'` calls `void deps.install?.prompt()`.

- [ ] **Step 4: Run the checks**

Run at the same time: `npm test` and `npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit** `feat: add the install button to the main menu (#4)`

---

### Task 4: Turn it on, prove it, document it

**Files:**
- Modify: `src/main.ts`, `tests/production/install.spec.ts`, `README.md`, `docs/tech-design.md`

**Interfaces:**
- Consumes: `createInstall` (Task 2), `AppDeps.install` (Task 3), `startReleaseServer` from `tests/production/release-server.ts`.

- [ ] **Step 1: Write failing browser tests** in `install.spec.ts`. The synthetic offer comes from `page.evaluate`: an `Event('beforeinstallprompt', { cancelable: true })` whose `prompt` sets `window.__prompted = true` and whose `userChoice` resolves with `window.__choice`.

| Test name | Journey and assertions |
|---|---|
| `the install button follows the browser offer` | Menu: `#install-app` hidden. Dispatch an offer: visible. Click with `__choice = 'dismissed'`: `__prompted` true and the button hidden. Dispatch again: visible. Dispatch `appinstalled`: hidden. No page errors. |
| `the manifest and icons work offline` | `test.use({ serviceWorkers: 'allow' })` with a release server: wait for `Sẵn sàng dùng ngoại tuyến`, stop the server, then `/manifest.webmanifest` and all four icons return 200 through the page. |

- [ ] **Step 2: Run them and see them fail**

Run: `npm run build`, then `npm run test:production -- install.spec.ts`
Expected: the button journey FAILS (the button never appears); the offline test passes, because Task 1 already saves the files. Note this in the ledger.

- [ ] **Step 3: Wire it in `src/main.ts`.** In production only, call `createInstall(window)` at module start, before `createApp`, so an early offer is not missed. Pass the controller to `createApp` as `install`.

- [ ] **Step 4: Run the checks**

Run: `npm run build`, then `npm run test:production`
Expected: all PASS.

- [ ] **Step 5: Update the docs.**
  - README "Offline use": add installation, which offers the button only where the browser does (Chrome and Edge on desktop) and opens in its own window with the same features. Mention `npm run icons:generate -- --channel chrome` for regenerating icons after the mark changes.
  - `docs/tech-design.md` §9 "Offline use and updates": the manifest and icons are generated by the plugin and saved offline, and the button follows the browser's offer.

- [ ] **Step 6: Run the final checks, one after another**

Run: `npm run test:affected -- --dry-run`, then `npm run test:affected`, then `npm run build`, then `npm run test:production`
Expected: all PASS. If the full browser suite was selected and not run locally, add the `full-tests` label to the PR.

- [ ] **Step 7: Commit** `feat: offer installation in production (#4)`. Open a draft PR that "Closes #4".

- [ ] **Step 8: Manual check for the owner** (record the result in the PR). On Windows, in current Chrome and then Edge:
  1. Open the deployed site, wait for the ready text and click `Cài đặt ứng dụng`. The browser's dialog appears.
  2. Install, check that the app opens in its own window with the Park-Core icon, and that the menu shows no install button.
  3. Go offline and start the app from its icon: a lesson starts.
  4. Check full screen, a gamepad if available, and sound.
  5. Uninstall.
