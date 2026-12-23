/*
 * `npm run guide:check`: does the user guide still match the app (#3)? It needs no browser.
 * With `--warn` it lists the same problems as GitHub warnings and never fails.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadAppFacts } from './app-facts.mjs';
import { fontCoverage } from './glyphs.mjs';
import { IMAGES_DIR, PDF_FILES, checkFiles, readLock } from './lock.mjs';
import { GuideError, renderGuide } from './render.mjs';
import { checkText } from './rules.mjs';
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
    labelsEn: readList('docs/guide/labels-en.json', '{}'),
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
 */
export function check(root, facts) {
  const guide = readGuide(root);
  const problems = [
    ...guide.unreadable, ...guide.lockProblems, ...checkText({ facts, ...guide, shots: SHOTS }),
  ];
  let html;
  try {
    html = renderBoth({ facts, ...guide });
  } catch (error) {
    if (!(error instanceof GuideError)) throw error;
    // The text rules list most mistakes already.
    if (!problems.includes(error.message)) problems.push(error.message);
  }
  const files = checkFiles({ root, lock: guide.lock, shots: SHOTS, html });
  return { files: files.problems, text: problems, stale: files.stale, pictures: SHOTS.length };
}

/**
 * The whole command. A crash is reported too: with `--warn` it must not fail the job either, or it
 * could block a deployment.
 * @param {string} root
 * @param {{ warn: boolean, loadFacts?: typeof loadAppFacts }} options
 */
export async function run(root, { warn, loadFacts = loadAppFacts }) {
  try {
    return report({ ...check(root, await loadFacts(root)), warn });
  } catch (error) {
    const message = `guide:check could not finish: ${error}`;
    return warn ? { lines: [annotation(message)], code: 0 } : { lines: [message], code: 1 };
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = fileURLToPath(new URL('../..', import.meta.url));
  const { lines, code } = await run(root, { warn: process.argv.includes('--warn') });
  console.log(lines.join('\n'));
  process.exitCode = code;
}
