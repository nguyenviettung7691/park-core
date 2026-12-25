# Stop Test Cursor Movement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Browser tests and picture builds never move or confine the developer's cursor.

**Architecture:** One module, `tools/quiet-browser.ts`, is the `globalSetup` of the three Playwright configs and stops a run whose browser would take the cursor. The same module gives the launch arguments that keep the headless shell on the GPU.

**Tech Stack:** Playwright 1.66.1, TypeScript, Vitest.

**Spec:** [2026-12-25-stop-test-cursor-movement-design.md](../specs/2026-12-25-stop-test-cursor-movement-design.md)

## Global Constraints

- CI means `GITHUB_ACTIONS`, never `CI`. Its headed Xvfb runs must keep working unchanged.
- The override is `PARK_CORE_REAL_CURSOR=1`.
- The install command is `npx playwright install chromium --only-shell`.
- No new dependency.

## Review Focus

- A scratch config outside the repo that spreads ours and adds `channel: 'chrome'`: it must be refused (Task 1, step 5).
- `CI=1` set by hand on a PC: the guard still applies (Task 1, step 1).
- `channel` or `headless` set through `launchOptions`: refused too (Task 1, step 1).
- `--headed` on the command line: refused before any window opens (Task 1, step 5).
- Linux and macOS: no Direct3D argument (Task 1, step 1).

---

### Task 1: The guard

**Files:**
- Create: `tools/quiet-browser.ts`
- Modify: `playwright.config.ts`, `playwright.production.config.ts`, `playwright.guide.config.ts`
- Test: `src/test/quiet-browser.test.ts`

**Interfaces:**
- Produces: `cursorProblems(projects, env): string[]`, `gpuArgs(env, platform): string[]`, `quietSetup: string` (the module's absolute path), and the default export, the global setup.

- [ ] **Step 1: Write the failing tests** for `cursorProblems` (default allowed; `chromium-headless-shell` allowed; `channel: 'chrome'`, `channel: 'chromium'`, `headless: false` and both through `launchOptions` refused; `CI=1` still refused; `GITHUB_ACTIONS` and the override allowed), for `gpuArgs` (Direct3D on Windows only, none on GitHub), and for each config naming `quietSetup`.
- [ ] **Step 2: Run** `npx vitest run src/test/quiet-browser.test.ts`. Expected: FAIL, module missing.
- [ ] **Step 3: Write the module and wire the three configs** (`globalSetup: quietSetup`, `launchOptions: { args: gpuArgs() }`).
- [ ] **Step 4: Run** the tests and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Check for real:** `--headed` and a scratch config with `channel: 'chrome'` both stop with the message; a plain `@smoke` test passes.
- [ ] **Step 6: Commit.**

### Task 2: The guide build and the docs

**Files:**
- Modify: `tools/guide/build.mjs`, `playwright.guide.config.ts` (drop `GUIDE_CHANNEL`), `AGENTS.md`, `README.md`, `docs/guide/README.md`
- Test: `src/test/guide-check-run.test.mjs`

- [ ] **Step 1: Change the expected message** to end with ``Run `npx playwright install chromium --only-shell` `` and run it. Expected: FAIL.
- [ ] **Step 2: Remove `channel`** from `openStudio`, the capture environment and the command line. Run the test. Expected: PASS.
- [ ] **Step 3: Update the docs,** with a "Keep the cursor free" rule in `AGENTS.md`.
- [ ] **Step 4: Run** `npm run guide:check`. Expected: PASS, no picture outdated.
- [ ] **Step 5: Commit.**

### Task 3: The stand-in lock

Added after Task 2: the headless shell confines the cursor on a screenshot or resize during a drive.

**Files:**
- Create: `tools/stand-in-lock.ts` (`installStandInLock(): void`, `standInLock(): Plugin`)
- Modify: `tools/quiet-browser.ts` (`standInEnv(env): Record<string, string>`), `vite.config.ts`, `playwright.config.ts`, `playwright.guide.config.ts`, `tests/production/benchmark.spec.ts`
- Test: `src/test/stand-in-lock.test.mjs`, `src/test/quiet-browser.test.ts`

- [ ] **Step 1: Write the failing tests:** first script of the page and never in a build; the event before the promise; one event per release; no element that left the page; on locally, off on GitHub and with the override.
- [ ] **Step 2: Implement and run them.** Expected: PASS.

### Task 4: Proof

- [ ] **Step 1:** Run the browser suite, the production tests and the guide build while recording the cursor's confinement. Expected: none.
- [ ] **Step 2:** Run the full unit suite, typecheck, build and the browser suite. The change touches `playwright.config.ts`, so `test:affected` selects everything: label the PR `full-tests`.
