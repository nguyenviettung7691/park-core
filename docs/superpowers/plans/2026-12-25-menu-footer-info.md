# Main Menu Footer Information Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a quiet footer to the main menu whose items open popups on licences, liability, security, privacy and the app itself, plus a GitHub link.

**Architecture:** The text lives as data in `src/ui/info-content.ts`. One renderer, `src/ui/info-popup.ts`, draws any topic inside the existing popup frame. A new `info` overlay kind joins `help` and `settings` in the existing overlay flow.

**Tech Stack:** TypeScript, plain DOM, Vite, Vitest with jsdom, Playwright.

**Spec:** [docs/superpowers/specs/2026-12-25-menu-footer-info-design.md](../specs/2026-12-25-menu-footer-info-design.md)

## Global Constraints

- Copy the Vietnamese text exactly from the spec's "Popup text" section. Do not reword it.
- `menuNotice` leaves the menu footer, tops the `disclaimer` popup, and stays in Help and the tutorial.
- `sandboxLabel` stays in the menu footer.
- External links: `https:` only, `target="_blank"`, `rel="noopener noreferrer"`.
- No new dependencies. No Content-Security-Policy work. Main menu only.
- Leave PR #129's lines alone: insert CSS directly before `/* ---------- App popups (UI batch 03) ---------- */`.
- Run `npm ci` first; this worktree has no `node_modules`.

## Review Focus

1. A long popup opens at the top with its title focused, not scrolled to a link (Task 2).
2. Tab and Shift+Tab stay inside a popup whose last focusable item is a link (Task 2).
3. After Escape, focus returns to the footer item that opened the popup (Task 3).
4. A build made outside GitHub shows no broken commit link (Task 1).
5. At 1024 x 768 the footer does not overflow and a long popup scrolls inside its frame (Task 4).

---

### Task 1: Popup text and build information

**Files:**
- Create: `src/ui/info-content.ts`
- Modify: `vite.config.ts` (`define`)
- Test: `src/ui/info-content.test.ts`

**Interfaces:**
- Produces:

```ts
export type InfoTopic = 'license' | 'disclaimer' | 'security' | 'privacy' | 'about';
export interface InfoLink { readonly text: string; readonly href: string }
export interface InfoItem { readonly text: string; readonly link?: InfoLink }
export interface InfoSection {
  readonly heading: string;
  readonly paragraphs?: readonly string[];
  readonly items?: readonly InfoItem[];
  readonly links?: readonly InfoLink[];
}
export interface InfoPage {
  readonly title: string;          // also the footer label
  readonly notice?: string;        // highlighted at the top
  readonly sections: readonly InfoSection[];
}
export const REPO_URL = 'https://github.com/nguyenviettung7691/park-core';
export const INFO_TOPICS: readonly InfoTopic[];   // footer order, as in the type above
export const INFO_PAGES: Readonly<Record<InfoTopic, InfoPage>>;
export function versionSection(version: string, revision: string): InfoSection;
```

- [ ] **Step 1: Write the failing tests** (node environment)

```ts
const links = (page: InfoPage) => page.sections.flatMap((s) =>
  [...(s.links ?? []), ...(s.items ?? []).flatMap((i) => (i.link ? [i.link] : []))]);

it('orders and titles the topics', () => {
  expect(INFO_TOPICS.map((t) => INFO_PAGES[t].title)).toEqual(
    ['Giấy phép', 'Miễn trừ trách nhiệm', 'Bảo mật', 'Quyền riêng tư', 'Về ứng dụng']);
});
it('puts the trial notice at the top of the disclaimer only', () => {
  expect(INFO_TOPICS.filter((t) => INFO_PAGES[t].notice === messages.menuNotice)).toEqual(['disclaimer']);
});
it('links only to known sites over https', () => {
  const hosts = new Set(['github.com', 'creativecommons.org', 'docs.github.com']);
  for (const { href } of INFO_TOPICS.flatMap((t) => links(INFO_PAGES[t]))) {
    const url = new URL(href);
    expect(url.protocol, href).toBe('https:');
    expect(hosts.has(url.hostname), href).toBe(true);
  }
});
it('names every bundled font family and runtime library in the licences', () => {
  // Families: @font-face names in src/ui/theme.css. Libraries: "dependencies" in package.json,
  // where 'three' appears in the text as 'three.js'.
  const text = JSON.stringify(INFO_PAGES.license);
  for (const name of [...fontFamilies, ...Object.keys(pkg.dependencies)]) expect(text).toContain(name);
});
it('names the history buttons as the app does', () => {
  const text = JSON.stringify(INFO_PAGES.privacy);
  expect(text).toContain(messages.openHistory);
  expect(text).toContain(messages.historyReset);
});
it('links a published build to its commit', () => {
  const sha = '5712fa9'.padEnd(40, '0');
  const section = versionSection('0.1.0', sha);
  expect(section.paragraphs).toEqual(['Phiên bản 0.1.0, bản dựng 5712fa9']);
  expect(section.links?.[0]?.href).toBe(`${REPO_URL}/commit/${sha}`);
});
it('shows a local build without a link', () => {
  const section = versionSection('0.1.0', 'unavailable');
  expect(section.paragraphs).toEqual(['Phiên bản 0.1.0, bản dựng cục bộ']);
  expect(section.links).toBeUndefined();
});
```

- [ ] **Step 2: Run** `npx vitest run src/ui/info-content.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement.** In `vite.config.ts`, import `./package.json` and add
  `__APP_VERSION__: JSON.stringify(pkg.version)` to `define`. In `info-content.ts`, declare
  `__APP_VERSION__` and `__BUILD_REVISION__` as `string | undefined` and guard both with `typeof`, as
  `src/benchmark/page.ts` does. A revision counts as a commit only if it matches `/^[0-9a-f]{40}$/`.
  The commit link's text is `Xem bản dựng này trên GitHub`. Build the history sentence from
  `vi.openHistory` and `vi.historyReset`.
- [ ] **Step 4: Run** the same test, then `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add the text for the menu information popups (#131)`

### Task 2: The information popup

**Files:**
- Create: `src/ui/info-popup.ts`
- Modify: `src/runtime-types.ts` (`ShellOverlay`), `src/ui/screens.ts`, `src/ui/popup-frame.ts`, `src/style.css`
- Test: `src/ui/info-popup.test.ts`, `src/ui/popup-frame.test.ts`

**Interfaces:**
- Consumes: Task 1's `InfoTopic`, `InfoPage`, `InfoLink`, `INFO_PAGES`, `INFO_TOPICS`.
- Produces:
  - `ShellOverlay` gains `{ readonly kind: 'info'; readonly topic: InfoTopic }`
  - `renderInfoPopup(body: HTMLElement, topic: InfoTopic): void`
  - `externalLink(link: InfoLink, className: string): HTMLAnchorElement`, exported from `info-popup.ts`

- [ ] **Step 1: Write the failing tests.** In `info-popup.test.ts`, mount through `mountScreen` as
  `help-popup.test.ts` does, with overlay `{ kind: 'info', topic }`.

```ts
it.each(INFO_TOPICS)('shows every section of %s', (topic) => {
  const { element } = mountInfo(topic);
  const page = INFO_PAGES[topic];
  const dialog = element.querySelector('[role="dialog"]')!;
  expect(dialog.getAttribute('aria-label')).toBe(page.title);
  expect(dialog.querySelector('h1')?.textContent).toBe(page.title);
  expect([...dialog.querySelectorAll('h2')].map((h) => h.textContent))
    .toEqual(page.sections.map((s) => s.heading));
  for (const text of page.sections.flatMap((s) =>
    [...(s.paragraphs ?? []), ...(s.items ?? []).map((i) => i.text)])) {
    expect(dialog.textContent).toContain(text);
  }
});
it('highlights the trial notice in the disclaimer', () => {
  expect(mountInfo('disclaimer').element.querySelector('.popup-callout--warn')?.textContent)
    .toBe(messages.menuNotice);
});
it('opens external links safely and says they open a new tab', () => {
  for (const link of mountInfo('license').element.querySelectorAll('a')) {
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    expect(link.querySelector('.sr-only')?.textContent).toBe(', mở trong thẻ mới');
  }
});
it('opens with the title focused', () => {
  expect(document.activeElement).toBe(mountInfo('license').element.querySelector('h1'));
});
it('closes with Escape and with the close button', () => {
  const { element, action } = mountInfo('privacy');
  element.querySelector('h1')!.dispatchEvent(
    new KeyboardEvent('keydown', { bubbles: true, code: 'Escape', key: 'Escape' }));
  element.querySelector<HTMLButtonElement>('.popup-close')!.click();
  expect(action.mock.calls).toEqual([[{ type: 'close-overlay' }], [{ type: 'close-overlay' }]]);
});
```

  In `popup-frame.test.ts`, add `Tab wraps from a last link to the first focusable`: append
  `<a id="d" href="https://example.com">d</a>` to the `setup()` screen. Tab on it focuses `#a`, and
  Shift+Tab on `#a` focuses `#d`.
- [ ] **Step 2: Run** `npx vitest run src/ui/info-popup.test.ts src/ui/popup-frame.test.ts`. Expected: FAIL.
- [ ] **Step 3: Extend the focus trap.** Replace `FOCUSABLE` in `popup-frame.ts` with PR #129's exact text:

```ts
const FOCUSABLE = 'a[href]:not([hidden]), button:not(:disabled):not([hidden]), ' +
  'input:not(:disabled):not([hidden]), select:not(:disabled):not([hidden]), summary';
```

- [ ] **Step 4: Implement the popup.** Reuse `popup-title`, `popup-card`, `popup-card-title` and
  `popup-callout popup-callout--warn`. The `h1` gets `tabindex="-1"` and `data-initial-focus`. In
  `screens.ts`, add the `info` branch beside `help`, use the page title for `aria-label` and the frame's
  `context`, and put `[data-initial-focus]` first in the initial-focus chain. Style the links, lists and
  focused title in `src/style.css`, using theme colours.
- [ ] **Step 5: Run** the Step 2 command, `npx vitest run src/ui`, and `npm run typecheck`. Expected: PASS.
- [ ] **Step 6: Commit** `feat: show app information in a popup (#131)`

### Task 3: The footer and its wiring

**Files:**
- Modify: `src/ui/main-menu.ts` (section 6), `src/runtime-types.ts` (`ScreenAction`), `src/app.ts` (beside `open-help`), `src/style.css`
- Test: `src/ui/main-menu.test.ts`, `src/app.test.ts`

**Interfaces:**
- Consumes: `INFO_TOPICS`, `INFO_PAGES`, `REPO_URL`, `InfoTopic`, `externalLink`, and the `info` overlay.
- Produces: `ScreenAction` gains `{ readonly type: 'open-info'; readonly topic: InfoTopic }`. The footer
  row is `<nav class="menu-info" aria-label="Thông tin về Park-Core">`.

- [ ] **Step 1: Write the failing tests.** Replace `footer notes stay` in `main-menu.test.ts`:

```ts
it('footer keeps the free-drive note and moves the trial notice to the disclaimer', () => {
  const footer = mount().element.querySelector('footer.menu-notes')!;
  expect(footer.textContent).toContain(messages.sandboxLabel);
  expect(footer.textContent).not.toContain(messages.menuNotice);
});
it('footer opens each information popup and links to GitHub', () => {
  const { element, action } = mount();
  const nav = element.querySelector<HTMLElement>('.menu-info')!;
  for (const topic of INFO_TOPICS) {
    byText(nav, INFO_PAGES[topic].title)!.click();
    expect(action).toHaveBeenLastCalledWith({ type: 'open-info', topic });
  }
  const link = nav.querySelector('a')!;
  expect(link.href).toBe(REPO_URL);
  expect(link.textContent).toBe('GitHub, mở trong thẻ mới');
  expect(nav.querySelectorAll('svg[aria-hidden="true"]')).toHaveLength(6);
});
```

  In `app.test.ts`, using its existing app fixture from the menu, add:
  - `opens an information popup and returns focus to its footer item`: focus and click "Bảo mật", expect
    `[data-screen="info"]`, dispatch Escape, expect the menu back and "Bảo mật" focused.
  - `an open information popup delays the reload`: same steps and assertions as `an open popup delays
    the reload`, opening "Bảo mật".
- [ ] **Step 2: Run** `npx vitest run src/ui/main-menu.test.ts src/app.test.ts`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** `open-info` returns early unless `atMenu()`. Otherwise it stores
  `overlayFocusLabel` as `open-help` does, sets the overlay and redraws. `close-overlay` needs no change.
  Add six icons to `ICONS`: `scale`, `alert`, `shield`, `eye`, `info`, `github`. The row wraps, uses
  `--text-muted` at 0.8125rem with 16px icons, brightens on hover and focus, and has a thin line above
  it. Items are at least 32px high.
- [ ] **Step 4: Run** `npm test` and `npm run typecheck`. Expected: PASS.
- [ ] **Step 5: Commit** `feat: add an information footer to the main menu (#131)`

### Task 4: Browser check and pull request

**Files:**
- Modify: `tests/browser/phase-7.spec.ts` (already mapped to `src/ui/**` in `affected-map.json`)

**Interfaces:**
- Consumes: `INFO_TOPICS`, `INFO_PAGES`, and the footer from Task 3.

- [ ] **Step 1: Write the test** `footer information opens, scrolls and returns focus at 1024 x 768`,
  tagged `@smoke`. Set the viewport to 1024 x 768 and reach the menu with `enterLessonMenu`. Assert
  `.menu-info` has `scrollWidth <= clientWidth`. Then, for each topic:
  - focus its button and press Enter; the dialog has the page title as its accessible name;
  - the dialog's box is within the viewport, and `.popup-body` has `scrollTop` 0;
  - for `license`, `.popup-body` has `scrollHeight > clientHeight`;
  - press Escape; the same button is focused.
- [ ] **Step 2: Run** `npm run test:browser -- phase-7.spec.ts --grep "footer information"`. Expected: PASS.
- [ ] **Step 3: Look at it.** Capture the menu footer and all five popups at 1280 x 800. Check contrast,
  wrapping, and that the footer stays quieter than the menu buttons. Fix what looks wrong.
- [ ] **Step 4: Run** `npm run test:affected` and `npm run build`. Expected: PASS. Report any failure as
  it is; check whether it also fails on `main` before calling it unrelated.
- [ ] **Step 5: Commit** `test: check the menu information footer in the browser (#131)`
- [ ] **Step 6: Open a draft PR** with `Closes #131`, two screenshots (footer and one popup), the note that
  the disclaimer has had no legal review, and the follow-up for #129: run `npm run guide:check` and
  mention the footer in guide chapter 3.
