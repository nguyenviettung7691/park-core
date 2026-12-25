# User Guide Manual Implementation Plan (#3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Vietnamese and an English PDF user guide in `docs/guide`, opened from the game, whose text and pictures cannot silently fall behind the app.

**Architecture:** Chapter text is Markdown with tokens (`{ui:startStage}`) filled from the app's own modules, loaded through Vite. One command retakes scripted Playwright screenshots, prints the PDFs with Chromium and records fingerprints. A browser-free check compares those fingerprints and the text's coverage on every PR. A small Vite plugin ships the PDFs at `/guide/`.

**Tech Stack:** TypeScript, Vite 8, vitest, Playwright 1.66 (Chromium), vite-plugin-pwa, `marked` 18 (new, development only).

**Spec:** docs/superpowers/specs/2026-12-23-user-guide-design.md

## Global Constraints

- PDFs: `docs/guide/park-core-huong-dan-su-dung.pdf` and `docs/guide/park-core-user-guide-en.pdf`, A4, each at most 2,097,152 bytes.
- `marked` is the only new package, in `devDependencies`. Nothing is added to the app bundle.
- The interface stays Vietnamese. New interface text goes in `src/messages.ts`.
- Guide text: short sentences, numbered steps, one tip per topic. No claim of instructor approval or real-world training value.
- Artwork is not changed. Pictures of it are CC BY-NC 4.0, and each PDF carries the attribution.
- Tools are `.mjs` under `tools/guide`; their unit tests are `src/test/guide-*.test.mjs` (vitest only collects `src/**`).
- Before each PR: `npm run typecheck`, `npm test`, `npm run test:affected`. Inside a git worktree `test:affected` can fail on its `node_modules` path; then run the suites it lists directly.

## Review Focus

- A small change in a large picture, such as one renamed button: the picture must be replaced, not judged "the same" on average (Task 3).
- A mistyped or unclosed token, such as `{ui:startStge}`: the build must fail, never print it to a learner (Task 1).
- A Windows checkout with converted line endings: fingerprints stay valid and PDFs stay intact (Task 2).
- Vietnamese letters missing from a font: they must not fall back to a system font or become unsearchable (Task 4).
- Opening the guide from a paused drive: the drive is still paused afterwards and still resumes (Task 6).

## File Structure

| File | Responsibility |
|---|---|
| `tools/guide/app-facts.mjs` | Reads labels, keys, lessons, maps and so on from the app |
| `tools/guide/tokens.mjs` | Finds and expands tokens |
| `tools/guide/rules.mjs` | Text rules: coverage, language parity, stale translations, unused pictures |
| `tools/guide/lock.mjs` | Fingerprints of sources, pictures and PDFs |
| `tools/guide/shots.mjs` | The picture list, as plain data |
| `tools/guide/pictures.mjs` | Resizes, encodes and compares pictures |
| `tools/guide/render.mjs` | Markdown to one HTML document per language |
| `tools/guide/build.mjs`, `check.mjs` | The two commands |
| `tools/guide/vite-plugin.ts` | Serves and ships the PDFs at `/guide/` |
| `tests/guide/states.ts`, `shots.spec.ts` | Bring the app to each pictured state and capture it |
| `playwright.guide.config.ts` | Capture run: dev server on port 4175, one worker |
| `src/guide-files.ts` | The two PDF names and URLs, shared by app and plugin |
| `docs/guide/**` | Text, pictures, PDFs, `labels-en.json`, `changelog.json`, `guide.css`, `guide.lock.json`, `LICENSE` |

---

# PR 1: Guide tooling and a sample

### Task 1: App facts and tokens

**Files:** Create `tools/guide/app-facts.mjs`, `tools/guide/tokens.mjs`, `src/test/guide-tokens.test.mjs`. Modify `src/ui/condition-labels.ts`, `src/ui/main-menu.ts:214`, `src/ui/attempt-summary.ts:13`.

**Interfaces:**
- Produces `MAP_NAMES: Readonly<Record<EnvironmentId, string>>` in `condition-labels.ts` (moved from the menu's local `mapNames`), and exports the existing `FAILURE_MESSAGES`.
- Produces `loadAppFacts(root: string): Promise<AppFacts>`, where every field is a `Record<string, …>`: `ui` (message key to text), `stage`, `map`, `time`, `weather`, `fail` (id to text), `key` and `pad` (control action to `string[]` keycaps).
- Produces `findTokens(markdown): { kind, id, caption?, line }[]` and `expandTokens(markdown, { facts, lang, labelsEn, figure }): string`. `figure(id, caption)` returns the HTML for a picture.

**Tokens:** `{ui:id}` `{stage:1}` `{map:alley}` `{time:night}` `{weather:fog}` `{fail:collision}` `{key:seatbelt}` `{pad:seatbelt}` `{shot:id | caption}`.
- Vietnamese: `<b class="ui">Bắt đầu bài học</b>`. English: `<b class="ui" lang="vi">Bắt đầu bài học</b> (Start lesson)`.
- Keys: `<kbd>B</kbd>`, joined by ` + `. `pad` uses the uncalibrated gamepad context; an action with no button shows the key followed by `(bàn phím)` or `(keyboard)`.
- `labels-en.json` maps `"ui:startStage"` to `{ "vi": "Bắt đầu bài học", "en": "Start lesson" }`. Keycaps need an entry only when they contain non-ASCII text (`"cap:chuột"`).
- Labels that contain `{seatbelt}`-style placeholders are expanded with `formatControls` for the keyboard first.

- [ ] **Step 1: Write failing tests** with hand-made facts:

```js
expect(expandTokens('Nhấn {ui:startStage}.', vi)).toBe('Nhấn <b class="ui">Bắt đầu bài học</b>.');
expect(expandTokens('Press {ui:startStage}.', en)).toBe('Press <b class="ui" lang="vi">Bắt đầu bài học</b> (Start lesson).');
expect(expandTokens('{pad:seatbelt}', vi)).toBe('<kbd>R3</kbd> + <kbd>D-pad Trái</kbd>');
expect(() => expandTokens('a\n{ui:startStge}', vi)).toThrow(/line 2.*ui:startStge/);
expect(() => expandTokens('{ui:startStage', vi)).toThrow(/line 1.*unclosed/);
expect(() => expandTokens('{ui:help}', enWithoutHelp)).toThrow(/labels-en\.json.*ui:help/);
```

  Plus one test against the real app: `loadAppFacts(root)` gives 9 stages, 6 maps, 6 times, 6 weathers, 7 fail reasons, 25 keys, and `ui.startStage === 'Bắt đầu bài học'`.
- [ ] **Step 2:** `npx vitest run src/test/guide-tokens.test.mjs`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** Load modules with Vite's `createServer({ root, configFile: false, server: { middlewareMode: true, watch: null }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })` and `ssrLoadModule`, then close it. (Tried on this repo: 71 ms.)
- [ ] **Step 4:** `npx vitest run src/test/guide-tokens.test.mjs src/ui` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(guide): app facts and text tokens (#3)`.

### Task 2: Fingerprints and the check

**Files:** Create `tools/guide/lock.mjs`, `tools/guide/rules.mjs`, `tools/guide/check.mjs`, `src/test/guide-check.test.mjs`, `.gitattributes`. Modify `package.json`.

**Interfaces:**
- Consumes Task 1.
- Produces `SOURCE_GROUPS: Record<'ui' | 'drive' | 'fixture', string[]>`, `hashFiles(root, globs): string`, `shotInputs(root, shot): string`, `pdfInputs(root, html): string`, `readLock(root)`, `writeLock(root, lock)`.
- Lock shape: `{ version: 1, shots: { [id]: { inputs, image } }, pdfs: { vi: { inputs, file }, en: { inputs, file } } }`, all SHA-256, keys sorted.
- Produces `checkText({ facts, chapters, labelsEn, shots, images, readme }): string[]`, one message per problem.

**Rules**
- `ui` sources: `src/ui/**`, `src/lessons/**`, `src/input/**`, `src/storage/**`, `src/messages.ts`, `src/app.ts`, `src/style.css`, `public/fonts/**`, `public/park-core-mark.svg`. `drive` adds `src/render/**`, `src/world/**`, `src/vehicle/**`, `src/views/**`, `src/sensors/**`, `public/assets/**`. `fixture` is `drive` plus `tests/browser/fixtures/**`. `*.test.*` files never count.
- A shot's fingerprint also covers its own entry in `shots.mjs` and `tests/guide/**`.
- Text files are hashed with CRLF turned into LF. `.gitattributes` marks `docs/guide/*.pdf` and `docs/guide/images/*.jpg` as `binary`.
- Coverage, required in **each** language: `{stage:…}`, `{map:…}`, `{time:…}`, `{weather:…}`, `{fail:…}` and `{key:…}` for every id in the facts, and `{ui:…}` for every message key that starts with `settingsGroup`.
- Parity: same chapter files, same number of `##` headings per file, same `{shot:…}` ids in the same order.
- A `labels-en.json` entry whose `vi` differs from the app's text is stale; one no token uses is unused.
- A file in `docs/guide/images` used by neither a chapter nor `README.md` is unused.

- [ ] **Step 1: Write failing tests** in temporary folders: the same file with LF and CRLF hashes the same; changing `src/ui/a.ts` changes the hash and changing `src/ui/a.test.ts` does not; a guide without `{map:alley}` in English gives exactly one message naming `en` and `map:alley`; a renamed label gives a message with the old and new text; an extra English heading and an unused picture each give one message; a PDF of 2,097,153 bytes fails and one of 2,097,152 passes; an edited PDF whose hash differs from the lock fails.
- [ ] **Step 2:** `npx vitest run src/test/guide-check.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** the modules and `"guide:check": "node tools/guide/check.mjs"`. Exit code 1 with every problem listed. Stale files come first, followed by ``Run `npm run guide:build` and commit the result.`` `--warn` prints the same list as GitHub `::warning::` lines and exits 0. When all is well: `guide:check: up to date (N pictures, 2 PDFs)`.
- [ ] **Step 4:** Run the tests. Expected: PASS.
- [ ] **Step 5:** Commit `feat(guide): freshness and coverage check (#3)`.

### Task 3: Scripted screenshots

**Files:** Create `tools/guide/shots.mjs`, `tools/guide/pictures.mjs`, `tests/guide/states.ts`, `tests/guide/shots.spec.ts`, `playwright.guide.config.ts`, `src/test/guide-pictures.test.mjs`. Modify `tests/browser/affected-map.json`.

**Interfaces:**
- `shots.mjs` exports `SHOTS: Shot[]`, with `Shot = { id, group: 'ui' | 'drive' | 'fixture', state, args?, crop?: string, markers?: string[], width: 1280 | 800 }`. `crop` and `markers` are CSS selectors; marker *n* draws a numbered purple circle at that element's top-left corner.
- `states.ts` exports `STATES: Record<string, (page: Page, args) => Promise<void>>`: `onboarding {step}`, `menu {completed, select}`, `briefing {stage}`, `lesson {stage}`, `drive {map, time, weather, vehicle, camera, overhead, trajectory, keys, simulateS}`, `pause`, `help {source}`, `settings {tab, card}`, `calibration {mode}`, `mirrors`, `recap {result}`, `history`, `contact`, `mapOverview {map}`.
- `pictures.mjs` exports `sameLook(a, b): boolean` over `{ width, height, data }` RGBA pixels, and `encode(page, png, width): Promise<Buffer>` (JPEG, quality 0.8, resized in the browser).
- The run reads `GUIDE_SHOTS` (comma-separated ids), `GUIDE_OUT` (folder for raw PNGs) and `GUIDE_CHANNEL` (optional).

**Decisions**
- Viewport 1280×720, `serviceWorkers: 'block'`, animations disabled. Start states by writing the app's own saved records (`park-core.onboarding.v1`, `.progress.v1` at version 2, `.settings.v1`) before load.
- Replace `Math.random` with a seeded generator in an init script, so rain and traffic repeat.
- Wait with `tests/browser/frames.ts` helpers, never the clock. Drives settle for 1 simulated second unless `simulateS` says otherwise.
- `recap {result: 'success'}` uses `installObservationAndPad`, `calibrateThroughUi` and `driveLesson(page, 1, 'sedan')` from `tests/browser/lesson-driver.ts`. `'fail'` drives lesson 1 into a parked car.
- `mapOverview` uses the existing capture fixture through `openCapture` and `setShot('overview')`.
- `sameLook` is false when sizes differ or when **any** 16×16 block has a mean channel difference above 4.

- [ ] **Step 1: Write failing tests** for `sameLook`: identical is true; every pixel off by 1 is true; one 16×16 block off by 40 in a 1280×720 picture is **false**; different sizes are false. Test that every `SHOTS` id is unique and each `state` name is known.
- [ ] **Step 2:** `npx vitest run src/test/guide-pictures.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement** with the sample's pictures only: `menu` (lessons 1–3 completed) and `hud-lesson` (lesson 1, markers on the step card, quick settings, sensors and speed card). Find the marker selectors in `src/ui/hud.ts`.
- [ ] **Step 4:** Map `tools/guide/**`, `tests/guide/**`, `playwright.guide.config.ts` and `src/test/guide-*.test.mjs` to `[]` in `affected-map.json`.
- [ ] **Step 5:** Run the unit tests, then the capture twice into two folders: `npx playwright test -c playwright.guide.config.ts` with `GUIDE_OUT` set. Expected: PASS, and `sameLook` is true for each pair. Open both pictures and look at them.
- [ ] **Step 6:** Commit `feat(guide): scripted screenshots (#3)`.

### Task 4: PDF printing and the build command

**Files:** Create `tools/guide/render.mjs`, `tools/guide/build.mjs`, `docs/guide/guide.css`, `docs/guide/changelog.json`, `docs/guide/LICENSE`, `src/test/guide-render.test.mjs`. Modify `package.json`, `package-lock.json`.

**Interfaces:**
- `renderGuide({ lang, chapters, facts, labelsEn, changelog, pageStarts? }): string` returns a full HTML document. `pageStarts` is `number[]`, the first page of each chapter.
- `pdfFacts(bytes): { pages, outline, unicode, fonts: string[] }`, read from the PDF text (`/Type /Page`, `/Outlines`, `/ToUnicode`, `/BaseFont`).
- `changelog.json`: newest first, `[{ "edition": 1, "date": "2026-12-23", "ticket": 3, "vi": "Ấn bản đầu tiên.", "en": "First edition." }]`. The first row gives the cover and footer their edition and date.

**Decisions**
- Order: cover, contents, chapters by file name, "What's new" from the changelog, then licence and attribution.
- Contents entries are links with page numbers. Chromium cannot fill those in by itself, so print each chapter alone to count its pages, then print the whole document once with `pageStarts`.
- `page.pdf({ format: 'A4', printBackground: true, outline: true, tagged: true, displayHeaderFooter: true })`. Footer: edition, date, page number.
- `guide.css`: white page, Inter body 11 pt, Plus Jakarta Sans headings, JetBrains Mono keycaps, accent `#7c3aed`. Reuse `public/fonts` and the unicode ranges from `src/ui/theme.css`. Figures and numbered steps never split across pages.
- `guide:build` order: load facts, run the text rules that make a page wrong (unknown token, missing translation), retake stale pictures, keep the old file when `sameLook`, print PDFs whose `pdfInputs` changed, write the lock. Coverage gaps are warnings here and errors only in `guide:check`.
- Flags: `--all` retakes and reprints everything; `--channel chrome` uses installed Chrome.

- [ ] **Step 1: Write failing tests:** headings become contents links in order; `pageStarts: [3, 9]` shows 3 and 9; HTML in Vietnamese has `<html lang="vi">`; the attribution contains `CC BY-NC 4.0` and the repository URL; `pdfFacts` reads a tiny fixture string.
- [ ] **Step 2:** `npx vitest run src/test/guide-render.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** `npm install --save-dev --save-exact marked@18.4.4`, implement, and add `"guide:build": "node tools/guide/build.mjs"`.
- [ ] **Step 4:** After printing, `build.mjs` fails if a PDF is over the limit, has no outline or no `/ToUnicode`, or embeds a body font other than Inter, Plus Jakarta Sans or JetBrains Mono (the footer font is listed as the one exception).
- [ ] **Step 5:** Run the unit tests. Expected: PASS. Commit `feat(guide): PDF build command (#3)`.

### Task 5: Sample chapters and the owner's look check

**Files:** Create `docs/guide/{vi,en}/01-welcome.md`, `docs/guide/{vi,en}/05-driving-screen.md`, `docs/guide/labels-en.json`, both PDFs, `docs/guide/images/{menu,hud-lesson}.jpg`, `docs/guide/guide.lock.json`. Modify `.github/workflows/pages.yml`.

- [ ] **Step 1:** Write the two chapters in both languages, following the spec's chapter table and its topic pattern: what it is for, numbered steps, one tip.
- [ ] **Step 2:** `npm run guide:build`. Expected: 2 pictures, 2 PDFs. Run it again. Expected: nothing changes (`git status` stays the same).
- [ ] **Step 3:** Add `- run: npm run guide:check -- --warn` after `npm test` in the `validate` job. Coverage warnings are expected at this stage.
- [ ] **Step 4:** Open both PDFs. Check page breaks, bookmarks and contents links, and that searching for "Bắt đầu" and "ngoại tuyến" finds them.
- [ ] **Step 5:** Commit, open PR 1 with page images in the description.
- [ ] **Step 6: STOP. The owner approves the look before Task 6.** Apply requested changes in PR 1.

---

# PR 2: Full guide and menu item

## Notes from PR 1

Found while building and reviewing PR 1. They bind the tasks named.

**Before Task 7 (pictures)**
- Budget about **1.2 MB** of pictures per guide, not 1.6 MB: text and page structure cost about 25 KB a page. That leaves about 28 KB for each new picture, so settle crops and JPEG quality first.
- `crop` has never been used in a capture. Scroll the cropped element into view, and fail when a marker lies outside the frame.
- `sameLook` misses small accent changes (a removed dot or tilde). Tighten it before the 800 px pictures.
- `settings-*` and `menu-setup` also depend on `src/views/graphics-settings.ts` and `src/world/weather/conditions.ts`. Use the `drive` group or extend `ui`. `src/benchmark/style.css` is in no group.
- The menu picture's small text is hard to read in print. Try a tighter crop.

**Before Task 8 (text)**
- The facts have `key` and `pad` but no `wheel`, which the control card needs. Add it, and use the `keyboardOnly` value of `controlLabel`.
- Labels with → ← ✓ (`tutorialStepDone`, `keyboardGear`, `controlsHelp`) cannot be quoted. Compare text with the fonts' unicode ranges instead of relying on the system font used for a missing letter.
- Normalise chapter text to NFC, reject duplicate link ids, and throw when a label still contains a placeholder such as `{button}`.
- Chapter 8 explains that lessons 5–9 give no green tick, and that stopping for 1.5 s while reversing starts a new, judged reverse. Reword the sentence that ends with two full stops after `gearRejected`.

**Before Task 10 (required check)**
- Untracked files change a fingerprint. Ignore them or name them.
- Put the footer and print options in the PDF fingerprint, check that the changelog is newest first, and list a `null` file as a problem in `guide:build` too.
- The check must not pass silently when it is started through a linked folder. Test `check()` and the app facts' values.
- CI checks a PR merged with `main`, so a stale `main` would fail unrelated PRs. Decide how to handle that.
- Until now everything was built with installed Chrome. Try the default Chromium once.

### Task 6: Open the guide from the game

**Files:** Create `src/guide-files.ts`, `tools/guide/vite-plugin.ts`, `src/ui/guide-links.ts`, `src/ui/guide-links.test.ts`. Modify `vite.config.ts`, `src/messages.ts`, `src/ui/main-menu.ts`, `src/ui/help-popup.ts`, `src/ui/popup-frame.ts:9`, `src/style.css`. Tests: `src/ui/main-menu.test.ts`, `src/ui/help-popup.test.ts`, `src/ui/popup-frame.test.ts`, `tests/browser/phase-7.spec.ts`, `tests/production/precache.spec.ts`, `tests/production/offline.spec.ts`, `tests/production/release-server.ts`.

**Interfaces:**
- `GUIDE_FILES: Readonly<Record<'vi' | 'en', string>>` (PDF names) and `guideUrl(lang): string` (`/guide/<name>`).
- `guidePdfs(): Plugin` serves the files in development and emits them as `guide/<name>` in the build, before the offline file list is made.
- `guideLink(lang, className): HTMLAnchorElement` with `target="_blank"` and `rel="noopener"`.
- Messages: `guideVi` "Hướng dẫn sử dụng (PDF)", `guideEn` "English guide (PDF)", `guideNewTab` "mở trong thẻ mới" (screen readers only).

- [ ] **Step 1: Write failing unit tests:** the menu's `nav` contains both links with the exact `href`, `target` and text, and the English one has `lang="en"`; the four existing buttons are unchanged; Help shows both links and no action is dispatched on click; with a link as the last focusable element in a popup, Tab wraps to the first, and Shift+Tab from the first reaches the link.
- [ ] **Step 2: Write failing browser tests.** `phase-7.spec.ts`: start a free drive, pause, open Help, click the Vietnamese link; a new page event has the right URL; back in the first tab the pause panel is still there and **Tiếp tục lái thử** resumes the drive. `precache.spec.ts`: both PDFs are in the saved list. `offline.spec.ts`: after going offline, both URLs return 200 with `application/pdf` (add `.pdf` to the release server's types).
- [ ] **Step 3:** Run them. Expected: FAIL.
- [ ] **Step 4: Implement.** The links use the `menu-nav-btn` style and form the nav grid's third row. Add `a[href]` to `FOCUSABLE`. Add `pdf` to `globPatterns`.
- [ ] **Step 5:** `npx vitest run src/ui`, `npx playwright test phase-7.spec.ts`, then `npm run build` and `npm run test:production`. Expected: PASS.
- [ ] **Step 6:** By hand in Chrome and the installed app: both guides open, online and offline.
- [ ] **Step 7:** Commit `feat(guide): open the guide from the menu and Help (#3)`.

### Task 7: The remaining pictures

**Files:** Modify `tools/guide/shots.mjs`, `tests/guide/states.ts`; create `docs/guide/images/*.jpg`.

| Chapter | Picture ids | Width |
|---|---|---|
| 2 | `onboarding-goal`, `briefing-1` | 800 |
| 3 | `menu` (exists), `menu-setup` (crop `.setup-panel`) | 1280, 800 |
| 4 | `gamepad-guide`, `calibration-profile`, `calibration-manual` | 800 |
| 5 | `hud-lesson` (exists), `pause` | 1280, 800 |
| 6 | `view-chase`, `view-360` (overhead and path on), `mirrors` | 800 |
| 7 | `dashboard` (seat belt, hazard, headlights, wipers lit; cropped to the cluster) | 800 |
| 8 | `lesson-1` … `lesson-9` (crop `.illustration-stage`) | 800 |
| 9 | `recap-success`, `recap-fail`, `history` | 800 |
| 10 | `map-garage`, `map-roadside`, `map-alley`, `map-two-way`, `map-park`, `map-carpark`, `night`, `fog`, `storm`, `contact` | 800 |
| 11 | `settings-view`, `settings-graphics`, `settings-audio` | 800 |

- [ ] **Step 1:** Add the entries and the states they need. Chapters 1, 12 and 13 need no pictures.
- [ ] **Step 2:** `npm run guide:build -- --all`, twice. Expected: the second run changes no picture.
- [ ] **Step 3:** Open every picture. Each must show the state it is named after, with no loading screen, cut-off text or empty mirror. The set should total at most 1.2 MB; crop further if not.
- [ ] **Step 4:** Commit `feat(guide): pictures for every chapter (#3)`.

### Task 8: Vietnamese text

**Files:** Create the other 12 files in `docs/guide/vi/`: `02-first-drive`, `03-main-menu`, `04-controls`, `06-views`, `07-car-systems`, `08-lessons`, `09-results`, `10-free-drive`, `11-settings`, `12-offline-install`, `13-troubleshooting`, `14-control-card` (all `.md`).

Take facts from the code, not from older documents. Values and where to confirm them:

| Topic | Fact | Source |
|---|---|---|
| Gear | Stopped, brake at least 20%; P to D is right, down, down, down, left | `src/vehicle/rig.ts`, `shifter.ts` |
| Levels | Easy: lessons 1–4. Medium: 5–7. Hard: 8–9 | `src/lessons/scenarios.ts` |
| Looking | Counts since the last move (easy), for 15 s (medium), 8 s (hard). A missed look before reversing fails medium and hard | `src/lessons/strictness.ts` |
| Angle | Within 8° / 6° / 5° | `src/lessons/strictness.ts` |
| Lesson time and weather | One pair per lesson | `scenarios[n].conditions` |
| Sensors | Range 2.5 m, five zones front and rear; can miss obstacles | `src/sensors/`, `sensorGuidance` |
| Wet grip | ×0.75 light rain, ×0.6 heavy rain, ×0.55 storm; covered areas stay dry | `src/world/weather/conditions.ts` |
| Mirrors and seat | Only when stopped, in P or with the parking brake on | `src/views/` |
| Collisions | Hitting an obstacle, car or person stops free drive; tyres touching a kerb do not. Reset the car or return to the menu | `src/contact-stop.ts`, `src/render/preview.ts` |
| Storage | Progress, settings, calibration and history stay in this browser | `src/storage/` |

- [ ] **Step 1:** Write the chapters. In chapter 8, each lesson has: picture, goal, time and weather, numbered steps, common mistakes. Chapter 13 is a table of message, meaning and what to do, covering every error and notice in `src/messages.ts` from `webglUnsupported` to `invalidCalibration`, plus the storage notices.
- [ ] **Step 2:** `npm run guide:build`, then `npm run guide:check`. Expected: no Vietnamese coverage gaps.
- [ ] **Step 3:** Follow chapter 2 word for word in the app from a fresh profile. Every step must work as written. Fix the text where it does not.
- [ ] **Step 4:** Commit `docs(guide): Vietnamese user guide (#3)`.

### Task 9: English text

**Files:** Create the same 12 files in `docs/guide/en/`; complete `docs/guide/labels-en.json`.

- [ ] **Step 1:** Translate chapter by chapter, keeping headings, order and pictures. Use one English word per thing throughout (lesson, step, parking brake, gear stick, path estimate).
- [ ] **Step 2:** `npm run guide:build`, then `npm run guide:check`. Expected: `guide:check: up to date`, both PDFs under the limit, about 30–40 pages.
- [ ] **Step 3:** Commit `docs(guide): English user guide (#3)`.

### Task 10: Turn the check on

**Files:** Modify `.github/workflows/pages.yml`, `AGENTS.md`, `README.md`, `docs/tech-design.md`.

- [ ] **Step 1:** In `pages.yml`, run `npm run guide:check` on pull requests and `npm run guide:check -- --warn` on `main`.
- [ ] **Step 2:** Add to `AGENTS.md`:

```markdown
# User guide

The PR that changes what a learner sees or does also updates the user guide in `docs/guide`.
- Update the text in `docs/guide/vi` and `docs/guide/en`, and add a row to `docs/guide/changelog.json`.
- Run `npm run guide:build` (add `-- --channel chrome` to use installed Chrome) and commit the result.
- `npm run guide:check` fails a PR whose guide is stale or misses a lesson, map or control. It cannot
  judge wording, so read the affected topic yourself.
- If two PRs conflict in the PDFs, merge main and run the build again.
```

- [ ] **Step 3:** Link both PDFs near the top of the README, and list the guide files and licence in `docs/tech-design.md` section 8.
- [ ] **Step 4: Prove the check works**, on a scratch branch: rename `startStage` in `src/messages.ts`, expect a failure naming it, run the build, expect a pass. Then add a fake map id to the facts in a unit test and expect a coverage failure. Discard the branch.
- [ ] **Step 5:** Run the full pre-PR checks, open PR 2 with "Closes #3" and the `full-tests` label (`vite.config.ts` selects the full suite).
- [ ] **Step 6: The owner reads both PDFs** and approves the text before merging.

---

# PR 3: Screenshot clean-up (moved to #6)

> On 2026-12-23 the owner moved Tasks 11 and 12 to #6, which does them in its own way. **Do not carry them out here.** PR 2 closes #3. The tasks stay below as a record.

### Task 11: README pictures

**Files:** Modify `README.md`, `tools/guide/shots.mjs` only if a README topic has no guide picture.

- [ ] **Step 1:** Compare each README picture with the current app. Known outdated: `ui-batch-02/menu.png`, `ui-batch-06/hud.png`, `phase-8/app-driving.png`, `phase-7/lesson-recap.png`, `weather/roadside-night-headlights.png`. Every free-drive picture dated before 2026-12-17 shows the old driving screen.
- [ ] **Step 2:** Point the README at `docs/guide/images/*.jpg`. Keep one picture per topic and correct captions, including "five-lesson roadmap" (now nine).
- [ ] **Step 3:** `npm run guide:check`. Expected: up to date. Check that every README image path exists. Commit.

### Task 12: Asset catalogue and unused files

**Files:** Modify `docs/phase-8-asset-catalog.md` pictures; delete unused files in `docs/images`.

- [ ] **Step 1:** Compare the catalogue's car pictures with `npm run assets:review` output for the current cars (wipers arrived in #118). Replace those that differ, at the same size and under the same licence. Do not change or promote any artwork.
- [ ] **Step 2:** List the images no tracked file refers to. The design counted 28 (14.2 MB) before this PR; pictures the README stopped using join them.
- [ ] **Step 3:** Show the owner the list, then delete those files. Keep pictures used by dated plans and `docs/phase-7-ui-ux-improve.md`, and every `LICENSE` whose folder still has pictures.
- [ ] **Step 4:** Run the listing again. Expected: empty. Commit, open PR 3 with "Closes #3".
