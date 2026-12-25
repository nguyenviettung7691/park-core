# Stop browser tests from taking the cursor (#136)

Approved by the owner on 2026-12-25.

## Why

The owner works on the same PC while several Claude Code sessions run browser tests. The tests take
the mouse cursor, so the owner cannot work.

## Cause, measured on the owner's PC

A drive takes pointer lock (`src/render/preview.ts`). Any browser with a real window, even a hidden
one, then acts on the Windows cursor.

| Browser, all headless | Real cursor during pointer lock |
|---|---|
| Installed Chrome 159 (`channel: 'chrome'`) | Moved 10 times, confined to the hidden window |
| Playwright's full Chromium 1248 (`--headless=new`) | Moved, confined |
| Playwright's headless shell 1248 and 1260 | Untouched, also on the GPU (`--use-angle=d3d11`) |

The configs already default to the headless shell, but the version they need was not installed.
Sessions got round that with scratch configs that spread ours and add `channel: 'chrome'`. The guide's
docs suggest `--channel chrome` as well. CI is not affected: its headed tests run on Xvfb.

## Goals

- No browser test or picture build moves or confines the cursor on a developer's PC.
- A run that would do so stops at once and says what to do instead.
- Local runs still draw on the GPU, as they did in installed Chrome.

Not goals: changing CI, changing how the app takes pointer lock, or covering browsers that a person
opens on purpose.

## Approaches

1. **Headless shell plus a guard (chosen).** Tests keep real pointer lock, and the mistake cannot come
   back unnoticed.
2. Fake pointer lock in tests. Works in any browser, but the tests stop covering the real thing.
3. A VM or container. Isolates everything, but it is a lot of upkeep for the same result.

## Design

- `tools/quiet-browser.ts` holds the guard. It is the `globalSetup` of all three Playwright configs, by
  absolute path, so a scratch config that spreads one of them keeps it.
- Outside CI it refuses a project that is headed or names a `channel` other than
  `chromium-headless-shell`. The message names the reason, the install command and the override.
- `PARK_CORE_REAL_CURSOR=1` overrides it, for a person who wants to watch a test.
- CI means `GITHUB_ACTIONS`, not `CI`: people set `CI=1` by hand for quieter output.
- On Windows outside CI the configs pass `--use-angle=d3d11`, so the shell draws on the GPU.
- `guide:build` loses `--channel`. `icons:generate` keeps it: it never drives.
- `AGENTS.md` covers what the guard cannot see: one-off scripts, the desktop app's browser pane, Claude
  in Chrome, the Playwright plugin and computer use.

Proof: a real driving spec runs while a script records the Windows cursor and its confinement.
