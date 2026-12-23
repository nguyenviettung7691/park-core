/*
 * `npm run guide:check`: does the user guide still match the app (#3)? It needs no browser.
 * With `--warn` it lists the same problems as GitHub warnings and never fails. With `--base <commit>` it
 * warns or fails by what the branch changes since that commit: see scope.mjs.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { loadAppFacts } from './app-facts.mjs';
import { fontCoverage } from './glyphs.mjs';
import { isMain } from './is-main.mjs';
import { IMAGES_DIR, PDF_FILES, checkFiles, missingInputs, readLock, requireObject } from './lock.mjs';
import { GuideError, printSettings, renderGuide } from './render.mjs';
import { checkText } from './rules.mjs';
import { prMode, untrackedInputs, untrackedNote } from './scope.mjs';
import { SHOTS } from './shots.mjs';

const FIX = 'Run `npm run guide:build` and commit the result.';

/** A GitHub annotation is one line. */
const annotation = (message) =>
  `::warning::${message.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A')}`;

/**
 * What to print and the exit code. The files come first, with their fix: GitHub shows only the first
 * few warnings, and gaps in the text must not hide an outdated picture.
 * @param {{ files: string[], text: string[], stale: boolean, warn: boolean, pictures: number }} result
 */
export function report({ files, text, stale, warn, pictures }) {
  const lines = [...files, ...(stale ? [FIX] : []), ...text];
  if (lines.length === 0) {
    const pdfs = Object.keys(PDF_FILES).length;
    return { lines: [`guide:check: up to date (${pictures} pictures, ${pdfs} PDFs)`], code: 0 };
  }
  return warn ? { lines: lines.map(annotation), code: 0 } : { lines, code: 1 };
}

const filesIn = (folder) => existsSync(folder)
  ? readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => entry.name)
  : [];

/** Composed letters only, so that a Vietnamese letter typed in two parts prints and compares the same. */
const readText = (path, missing) => existsSync(path) ? readFileSync(path, 'utf8').normalize('NFC') : missing;

/**
 * The guide's own files. `unreadable` and `lockProblems` say which were not valid JSON; those read
 * as empty. `printable` says whether the guide's fonts have a character.
 * @param {string} root
 */
export function readGuide(root) {
  const unreadable = [];
  const readJson = (file, read, empty, problems = unreadable) => {
    try {
      return read();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      problems.push(`${file} is not valid JSON: ${error.message}`);
      return empty;
    }
  };
  const readList = (file, empty) =>
    readJson(file, () => JSON.parse(readText(join(root, file), empty)), JSON.parse(empty));
  const chapters = Object.fromEntries(['vi', 'en'].map((lang) => {
    const folder = join(root, 'docs/guide', lang);
    const names = filesIn(folder).filter((name) => name.endsWith('.md'));
    return [lang, Object.fromEntries(names.map((name) => [name, readText(join(folder, name))]))];
  }));
  const lockProblems = [];
  return {
    chapters,
    labelsEn: readJson('docs/guide/labels-en.json', () => {
      const labels = JSON.parse(readText(join(root, 'docs/guide/labels-en.json'), '{}'));
      requireObject(labels);
      return labels;
    }, {}),
    changelog: readList('docs/guide/changelog.json', '[]'),
    lock: readJson('docs/guide/guide.lock.json', () => readLock(root), { version: 1, shots: {}, pdfs: {} }, lockProblems),
    images: filesIn(join(root, IMAGES_DIR)),
    readme: readText(join(root, 'README.md'), ''),
    printable: fontCoverage(readText(join(root, 'docs/guide/guide.css'), '')),
    unreadable,
    lockProblems,
  };
}

/**
 * The page a PDF is printed from, without page numbers: what its fingerprint covers.
 * @param {{ facts: import('./app-facts.mjs').AppFacts } & ReturnType<typeof readGuide>} guide
 */
export function renderBoth({ facts, chapters, labelsEn, changelog }) {
  const render = (lang) => renderGuide({ lang, chapters: chapters[lang], facts, labelsEn, changelog });
  return { vi: render('vi'), en: render('en') };
}

/**
 * The problems with the built files, and those in the guide's text.
 * @param {string} root
 * @param {import('./app-facts.mjs').AppFacts} facts
 * @param {{ shots?: import('./shots.mjs').Shot[] }} [options]
 */
export function check(root, facts, { shots = SHOTS } = {}) {
  const guide = readGuide(root);
  const problems = [
    ...guide.unreadable, ...guide.lockProblems, ...checkText({ facts, ...guide, shots }),
  ];
  let html;
  try {
    html = renderBoth({ facts, ...guide });
  } catch (error) {
    if (!(error instanceof GuideError)) throw error;
    // The text rules list most mistakes already.
    if (!problems.includes(error.message)) problems.push(error.message);
  }
  // The footer is made from the changelog, which has been checked once the pages render.
  const print = html && {
    vi: printSettings({ lang: 'vi', changelog: guide.changelog }),
    en: printSettings({ lang: 'en', changelog: guide.changelog }),
  };
  const files = checkFiles({ root, lock: guide.lock, shots, html, print });
  // A file that only this PC has is the likely reason a fingerprint differs.
  const untracked = files.stale ? untrackedInputs(root) : [];
  return {
    files: [...missingInputs(root), ...files.problems, ...(untracked.length > 0 ? [untrackedNote(untracked)] : [])],
    text: problems,
    stale: files.stale,
    pictures: shots.length,
  };
}

/**
 * The whole command. A crash is reported too: with `--warn` it must not fail the job either, or it
 * could block a deployment.
 * With `base`, the commit to compare HEAD with (see `prMode`), the changes since it decide whether the
 * check can fail, and the first line says which way.
 * @param {string} root
 * @param {{ warn?: boolean, base?: string, loadFacts?: typeof loadAppFacts }} options
 */
export async function run(root, { warn = false, base, loadFacts = loadAppFacts }) {
  const mode = base === undefined || warn ? undefined : prMode(root, base);
  const warnOnly = mode ? mode.warn : warn;
  const said = mode ? [`guide:check: ${mode.why}`] : [];
  try {
    const { lines, code } = report({ ...check(root, await loadFacts(root)), warn: warnOnly });
    return { lines: [...said, ...lines], code };
  } catch (error) {
    const message = `guide:check could not finish: ${error}`;
    return warnOnly
      ? { lines: [...said, annotation(message)], code: 0 }
      : { lines: [...said, message], code: 1 };
  }
}

if (isMain(import.meta.url)) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const { values } = parseArgs({ options: { warn: { type: 'boolean' }, base: { type: 'string' } } });
  const { lines, code } = await run(root, values);
  console.log(lines.join('\n'));
  process.exitCode = code;
}
