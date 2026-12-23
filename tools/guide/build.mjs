/*
 * `npm run guide:build`: retakes the user guide's outdated pictures, prints its outdated PDFs and
 * records their fingerprints (#3).
 * `--all` retakes and reprints everything. `--channel chrome` uses installed Chrome instead of
 * Playwright's Chromium.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import { loadAppFacts } from './app-facts.mjs';
import { readGuide, renderBoth } from './check.mjs';
import { isMain } from './is-main.mjs';
import {
  IMAGES_DIR, MAX_PDF_BYTES, NEAR_MAX_PDF_BYTES, PDF_FILES, hashFiles, missingInputs, pdfInputs, shotInputs,
  writeLock,
} from './lock.mjs';
import { packPdf } from './pack-pdf.mjs';
import { decode, encode, sameLook } from './pictures.mjs';
import { GuideError, PAGE_SETTINGS, pdfFacts, printSettings, renderGuide } from './render.mjs';
import { checkText, checkTokens } from './rules.mjs';
import { untrackedInputs, untrackedNote } from './scope.mjs';
import { SHOTS } from './shots.mjs';

/** @typedef {import('./shots.mjs').Shot} Shot */
/**
 * @typedef {object} Studio The work that needs a browser.
 * @property {(shots: Shot[]) => Promise<[id: string, jpeg: Buffer][]>} takePictures
 * @property {(a: Buffer, b: Buffer) => Promise<boolean>} sameLook
 * @property {(job: { lang: 'vi' | 'en', settings: ReturnType<typeof printSettings>,
 *   render: (pageStarts?: number[]) => string }) => Promise<{ pdf: Buffer, pages: number }>} print
 */

const GUIDE_FONT = /^(Inter|PlusJakartaSans|JetBrainsMono)(-|$)/;
/** The one exception: Chromium prints the footer without the page's fonts. */
const FOOTER_FONTS = ['ArialMT', 'LiberationSans'];

/**
 * What makes a finished PDF unfit to ship.
 * @param {ReturnType<typeof pdfFacts>} facts
 * @param {number} size In bytes.
 * @returns {string[]}
 */
export function pdfProblems({ outline, unicode, fonts }, size) {
  const others = fonts.filter((font) => !GUIDE_FONT.test(font) && !FOOTER_FONTS.includes(font));
  return [
    ...(size > MAX_PDF_BYTES ? [`it is ${size} bytes; the limit is ${MAX_PDF_BYTES}`] : []),
    ...(outline ? [] : ['it has no bookmarks (/Outlines)']),
    ...(unicode ? [] : ['its text cannot be searched (no /ToUnicode)']),
    ...(others.length > 0 ? [`it uses fonts that are not the guide's: ${others.join(', ')}`] : []),
  ];
}

/**
 * Brings the pictures, the PDFs and the lock up to date. Writes the lock last, so that a build
 * that stops is simply done again.
 * @param {{ root: string, facts: import('./app-facts.mjs').AppFacts, shots?: Shot[], studio: Studio,
 *   all?: boolean, log?: (line: string) => void }} options
 */
export async function build({ root, facts, shots = SHOTS, studio, all = false, log = console.log }) {
  const guide = readGuide(root);
  const mistakes = [...guide.unreadable, ...checkTokens({ facts, ...guide, shots })];
  if (mistakes.length > 0) throw new GuideError(mistakes.join('\n'));
  const html = renderBoth({ facts, ...guide });
  const untracked = untrackedInputs(root);
  for (const problem of [
    ...guide.lockProblems, ...missingInputs(root), ...(untracked.length > 0 ? [untrackedNote(untracked)] : []),
    ...checkText({ facts, ...guide, shots }),
  ]) log(`warning: ${problem}`);

  const { lock } = guide;
  const hash = (path) => hashFiles(root, [path]);
  /** Whether a file is the one the lock says was made from these inputs. */
  const upToDate = (path, entry, fileKey, inputs) => !all && existsSync(join(root, path))
    && entry?.inputs === inputs && entry[fileKey] === hash(path);

  const pictures = shots.map((shot) => ({ shot, path: `${IMAGES_DIR}/${shot.id}.jpg`, inputs: shotInputs(root, shot) }));
  const oldPictures = pictures.filter(({ shot, path, inputs }) => !upToDate(path, lock.shots[shot.id], 'image', inputs));
  if (oldPictures.length > 0) {
    const taken = new Map(await studio.takePictures(oldPictures.map(({ shot }) => shot)));
    mkdirSync(join(root, IMAGES_DIR), { recursive: true });
    for (const { shot, path } of oldPictures) {
      const file = join(root, path);
      const picture = taken.get(shot.id);
      // Only a picture this command made is worth keeping: any other may not even be a JPEG.
      const own = existsSync(file) && lock.shots[shot.id]?.image === hash(path);
      const same = own && await studio.sameLook(readFileSync(file), picture);
      if (!same) writeFileSync(file, picture);
      log(`${path}: ${same ? 'looks the same, kept' : 'replaced'}`);
    }
  }

  // Both are printed before either is written, so the two languages stay a pair.
  const printed = [];
  const settings = Object.fromEntries(Object.keys(PDF_FILES)
    .map((lang) => [lang, printSettings({ lang, changelog: guide.changelog })]));
  const inputsOf = (lang) => pdfInputs(root, html[lang], settings[lang]);
  for (const [lang, path] of Object.entries(PDF_FILES)) {
    if (upToDate(path, lock.pdfs[lang], 'file', inputsOf(lang))) continue;
    const { labelsEn, changelog } = guide;
    const render = (pageStarts) =>
      renderGuide({ lang, chapters: guide.chapters[lang], facts, labelsEn, changelog, pageStarts });
    printed.push([path, await studio.print({ lang, render, settings: settings[lang] })]);
  }
  for (const [path, { pdf, pages }] of printed) {
    writeFileSync(join(root, path), pdf);
    log(`${path}: ${pages} pages, ${pdf.length} bytes`);
  }
  for (const path of Object.values(PDF_FILES)) {
    const { size } = statSync(join(root, path));
    if (size < NEAR_MAX_PDF_BYTES) continue;
    log(`warning: ${path} is ${size} bytes, ${Math.floor(100 * size / MAX_PDF_BYTES)}% of the limit of `
      + `${MAX_PDF_BYTES}: crop or drop a picture before you add one (docs/guide/README.md)`);
  }

  const next = {
    version: 1,
    shots: Object.fromEntries(pictures.map(({ shot, path, inputs }) => [shot.id, { inputs, image: hash(path) }])),
    pdfs: Object.fromEntries(Object.entries(PDF_FILES)
      .map(([lang, path]) => [lang, { inputs: inputsOf(lang), file: hash(path) }])),
  };
  const changed = !isDeepStrictEqual(next, lock);
  if (changed) writeLock(root, next);
  log(changed ? 'guide:build: done' : 'guide:build: nothing has changed');
}

/**
 * The browser, started when first needed.
 * @param {{ root: string, channel?: string, launch?: (options: { channel?: string }) => Promise<any> }} options
 * @returns {Studio & { close: () => Promise<void> }}
 */
export function openStudio({ root, channel, launch = (options) => chromium.launch(options) }) {
  let browser;
  const start = async () => {
    try {
      browser ??= await launch({ channel });
    } catch (error) {
      // Playwright's message goes on with a drawing and advice that leaves out --channel.
      throw new GuideError(`the browser could not be started: ${error.message.split('\n')[0]}. `
        + 'Run `npx playwright install chromium`, or use installed Chrome: '
        + '`npm run guide:build -- --channel chrome`');
    }
    return browser;
  };
  const newPage = async () => (await start()).newPage();

  /** Raw PNGs from the capture run, tests/guide/shots.spec.ts. */
  const capture = (shots, folder) => {
    const cli = createRequire(import.meta.url).resolve('@playwright/test/cli');
    const { status, error } = spawnSync(process.execPath, [cli, 'test', '-c', 'playwright.guide.config.ts'], {
      cwd: root,
      stdio: 'inherit',
      env: {
        ...process.env,
        GUIDE_OUT: folder,
        GUIDE_SHOTS: shots.map(({ id }) => id).join(','),
        GUIDE_CHANNEL: channel ?? '',
      },
    });
    if (error) throw error;
    if (status !== 0) throw new GuideError('the pictures could not be taken: see the capture run above');
  };

  return {
    async takePictures(shots) {
      const folder = mkdtempSync(join(tmpdir(), 'park-core-guide-'));
      try {
        // Without a browser the capture run would fail once for every picture.
        await start();
        capture(shots, folder);
        const page = await newPage();
        const taken = [];
        for (const { id, width } of shots) {
          taken.push([id, await encode(page, readFileSync(join(folder, `${id}.png`)), width)]);
        }
        await page.close();
        return taken;
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },

    async sameLook(a, b) {
      const page = await newPage();
      const same = sameLook(await decode(page, a), await decode(page, b));
      await page.close();
      return same;
    },

    async print(job) {
      const page = await newPage();
      const printed = await printGuide(page, root, job);
      await page.close();
      return printed;
    },

    close: async () => browser?.close(),
  };
}

const PAGE = 'docs/guide/index.html';

/**
 * Prints one language. Chromium cannot number a contents list, so each part is first printed alone
 * to count its pages. Those prints have no footer, so they also show which part has a character
 * that none of the guide's fonts can draw.
 */
async function printGuide(page, root, { lang, settings, render }) {
  const fail = (problem) => { throw new GuideError(`${PDF_FILES[lang]}: ${problem}`); };
  let html;
  const missing = [];
  // The page and its files come from disk, under an address that no server answers.
  await page.route('**/*', async (route) => {
    const path = decodeURIComponent(new URL(route.request().url()).pathname).slice(1);
    if (path === PAGE) return route.fulfill({ contentType: 'text/html; charset=utf-8', body: html });
    if (existsSync(join(root, path))) return route.fulfill({ path: join(root, path) });
    missing.push(path);
    return route.abort();
  });
  const open = async (pageStarts) => {
    html = render(pageStarts);
    await page.goto(`http://guide.localhost/${PAGE}`);
    await page.evaluate(() => document.fonts.ready);
    if (missing.length > 0) fail(`missing files: ${missing.join(', ')}`);
  };

  await open();
  const parts = await page.locator('main > section').evaluateAll((sections) =>
    sections.map((section) => section.querySelector('h1')?.textContent ?? section.className));
  const counts = [];
  for (const [index, part] of parts.entries()) {
    await page.locator('main > section').evaluateAll((sections, shown) =>
      sections.forEach((section, place) => { section.style.display = place === shown ? '' : 'none'; }), index);
    const facts = pdfFacts(await page.pdf(PAGE_SETTINGS));
    const others = facts.fonts.filter((font) => !GUIDE_FONT.test(font));
    if (others.length > 0) {
      fail(`"${part}" has a character that the guide's fonts lack: it was drawn with ${others.join(', ')}`);
    }
    counts.push(facts.pages);
  }

  // The cover and the contents come before the first chapter.
  const starts = counts.map((_, index) => 1 + counts.slice(0, index).reduce((sum, count) => sum + count, 0));
  await open(starts.slice(2));
  const bytes = await page.pdf(settings);
  const facts = pdfFacts(bytes);
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (facts.pages !== total) {
    fail(`it has ${facts.pages} pages but its parts have ${total}, so the contents would be wrong`);
  }
  return finishPdf(bytes, facts, PDF_FILES[lang]);
}

/**
 * Packs a PDF as Chromium printed it, and refuses one that is unfit to ship.
 * @param {Buffer} bytes
 * @param {ReturnType<typeof pdfFacts>} facts Of `bytes`: they are read from the plain objects Chromium
 *   wrote. The size is that of the packed file, which ships.
 * @param {string} name Names the file in a message.
 * @returns {{ pdf: Buffer, pages: number }}
 */
export function finishPdf(bytes, facts, name) {
  const pdf = packPdf(bytes);
  const problems = pdfProblems(facts, pdf.length);
  if (problems.length > 0) throw new GuideError(`${name}: ${problems.join('; ')}`);
  return { pdf, pages: facts.pages };
}

if (isMain(import.meta.url)) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const { values } = parseArgs({ options: { all: { type: 'boolean' }, channel: { type: 'string' } } });
  const studio = openStudio({ root, channel: values.channel });
  try {
    await build({ root, facts: await loadAppFacts(root), studio, all: values.all });
  } catch (error) {
    // Anything else is a fault in the tools: its stack is worth seeing.
    if (!(error instanceof GuideError)) throw error;
    console.error(`guide:build stopped.\n${error.message}`);
    process.exitCode = 1;
  } finally {
    await studio.close();
  }
}
