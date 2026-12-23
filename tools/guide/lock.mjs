/*
 * Fingerprints of the user guide's sources, pictures and PDFs, kept in
 * docs/guide/guide.lock.json (#3). They are the same on every platform.
 */
import { createHash } from 'node:crypto';
import { existsSync, globSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { GUIDE_FILES } from '../../src/guide-files.ts';

/** @typedef {import('./shots.mjs').Shot} Shot */
/**
 * @typedef {object} Lock All hashes are SHA-256. `image` and `file` are `hashFiles(root, [path])`.
 * @property {1} version
 * @property {Record<string, { inputs: string, image: string }>} shots
 * @property {Partial<Record<'vi' | 'en', { inputs: string, file: string }>>} pdfs
 */

export const IMAGES_DIR = 'docs/guide/images';
export const PDF_FILES = {
  vi: `docs/guide/${GUIDE_FILES.vi}`,
  en: `docs/guide/${GUIDE_FILES.en}`,
};
export const MAX_PDF_BYTES = 2_097_152;
const LOCK_FILE = 'docs/guide/guide.lock.json';

/*
 * `src/storage` holds the default settings, which the driving screen shows. `src/main.ts` sets the
 * order of the stylesheets, which can change every screen, the menu included. The single files below
 * them hold the choices, ranges and words that a screen or the default settings take from elsewhere.
 */
const UI_SOURCES = [
  'src/ui/**', 'src/lessons/**', 'src/input/**', 'src/storage/**', 'src/messages.ts', 'src/app.ts', 'src/main.ts',
  'src/style.css', 'src/benchmark/style.css', 'public/fonts/**', 'public/park-core-mark.svg',
  'src/audio/mix.ts', 'src/contact-stop.ts', 'src/guide-files.ts', 'src/haptics/rumble-model.ts',
  'src/sensors/warnings.ts', 'src/vehicle/asset-contract.ts', 'src/vehicle/profiles.ts', 'src/vehicle/shifter.ts',
  'src/views/graphics-settings.ts', 'src/views/mirror-adjust.ts', 'src/views/seat-position.ts',
  'src/world/environments.ts', 'src/world/weather/conditions.ts', 'src/world/world-elements.ts',
];
const DRIVE_SOURCES = [
  ...UI_SOURCES, 'src/render/**', 'src/world/**', 'src/vehicle/**', 'src/views/**', 'src/sensors/**',
  'public/assets/**',
];

/** @type {Record<'ui' | 'drive' | 'fixture', string[]>} */
export const SOURCE_GROUPS = {
  ui: UI_SOURCES,
  drive: DRIVE_SOURCES,
  fixture: [...DRIVE_SOURCES, 'tests/browser/fixtures/**'],
};

/** The capture code and the helpers it runs, which every picture depends on. */
export const CAPTURE_SOURCES = [
  'tests/guide/**', 'tests/browser/capture-page.ts', 'tests/browser/lesson-driver.ts', 'tests/ui-journey.ts',
  'src/test/wheel-stop-pose.ts',
];

/* Git may check these out with CRLF. Everything else is hashed byte for byte. */
const TEXT_FILE = /(\.(ts|js|mjs|json|css|html|svg|md|txt|yml|gltf)|\/(LICENSE|CNAME))$/;
const TEST_FILE = /\.test\.[^/]*$/;

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const lf = (text) => text.replaceAll('\r\n', '\n');

/**
 * One hash over the matching files: their paths and contents. Test files never count.
 * @param {string} root The repository root.
 * @param {string[]} globs Relative to the root, with forward slashes.
 * @returns {string}
 */
export function hashFiles(root, globs) {
  const paths = new Set(globSync(globs, { cwd: root, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(root, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
    .filter((path) => !TEST_FILE.test(path)));
  return sha256([...paths].sort().map((path) => {
    let content = readFileSync(join(root, path));
    // latin1 maps every byte to one character, so only the line endings change.
    if (TEXT_FILE.test(path)) content = Buffer.from(lf(content.toString('latin1')), 'latin1');
    return `${path}\0${sha256(content)}\n`;
  }).join(''));
}

const sourceHash = (root, group) => hashFiles(root, [...SOURCE_GROUPS[group], ...CAPTURE_SOURCES]);
const shotHash = (shot, sources) => sha256(`${JSON.stringify(shot)}\n${sources}`);

/**
 * The fingerprint a picture was taken at: its sources, the capture code and its own entry.
 * @param {string} root
 * @param {Shot} shot
 */
export function shotInputs(root, shot) {
  return shotHash(shot, sourceHash(root, shot.group));
}

/**
 * The fingerprint a PDF was printed at.
 * @param {string} root
 * @param {string} html The page without page numbers, showing pictures as `images/<id>.jpg`.
 */
export function pdfInputs(root, html) {
  const images = [...html.matchAll(/images\/([\w-]+\.jpg)/g)].map(([, name]) => `${IMAGES_DIR}/${name}`);
  // The packer changes the file's bytes, not the page: nothing else in the fingerprint would show it.
  const files = hashFiles(root, ['docs/guide/guide.css', 'tools/guide/pack-pdf.mjs', 'public/fonts/**', ...images]);
  return sha256(`${sha256(lf(html))}\n${files}`);
}

/**
 * The lock, or an empty one when there is none. Throws when the file is not valid JSON.
 * @param {string} root
 * @returns {Lock}
 */
export function readLock(root) {
  const path = join(root, LOCK_FILE);
  const lock = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
  return { version: 1, shots: lock.shots ?? {}, pdfs: lock.pdfs ?? {} };
}

const sortKeys = (value) => value !== null && typeof value === 'object'
  ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortKeys(value[key])]))
  : value;

/**
 * @param {string} root
 * @param {Lock} lock
 */
export function writeLock(root, lock) {
  mkdirSync(dirname(join(root, LOCK_FILE)), { recursive: true });
  writeFileSync(join(root, LOCK_FILE), `${JSON.stringify(sortKeys(lock), null, 2)}\n`);
}

/**
 * Whether the committed pictures and PDFs are the ones the current sources give.
 * @param {{ root: string, lock: Lock, shots: Shot[], html?: { vi: string, en: string } }} options
 *   Without `html` the PDFs' sources are not compared.
 * @returns {{ problems: string[], stale: boolean }} `stale`: a build would fix at least one.
 */
export function checkFiles({ root, lock, shots, html }) {
  const problems = [];
  let stale = false;
  const outdated = (problem) => {
    problems.push(problem);
    stale = true;
  };

  /** Compares one built file with its lock entry. False when the file is not there. */
  const compare = (path, entry, fileKey, inputs) => {
    if (!existsSync(join(root, path))) {
      outdated(`${path} is missing`);
      return false;
    }
    if (!entry) outdated(`${path} is not in ${LOCK_FILE}`);
    else {
      if (entry[fileKey] !== hashFiles(root, [path])) outdated(`${path} differs from the one in the lock`);
      if (inputs !== undefined && entry.inputs !== inputs) outdated(`${path} is older than its sources`);
    }
    return true;
  };

  const sources = {};
  for (const shot of shots) {
    sources[shot.group] ??= sourceHash(root, shot.group);
    compare(`${IMAGES_DIR}/${shot.id}.jpg`, lock.shots[shot.id], 'image', shotHash(shot, sources[shot.group]));
  }
  for (const [lang, path] of Object.entries(PDF_FILES)) {
    const inputs = html === undefined ? undefined : pdfInputs(root, html[lang]);
    if (!compare(path, lock.pdfs[lang], 'file', inputs)) continue;
    const { size } = statSync(join(root, path));
    if (size > MAX_PDF_BYTES) problems.push(`${path} is ${size} bytes; the limit is ${MAX_PDF_BYTES}`);
  }
  return { problems, stale };
}
