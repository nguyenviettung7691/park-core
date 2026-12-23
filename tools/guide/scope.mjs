/*
 * What git says about the files the user guide depends on (#3): whether a pull request changes any,
 * and whether some exist only on this PC. What the guide depends on is listed in lock.mjs.
 */
import { execFileSync } from 'node:child_process';
import { matchesGlob } from 'node:path';
import { IMAGES_DIR, INPUT_GLOBS, SOURCE_GLOBS, TEST_FILE, listFiles } from './lock.mjs';

/** The guide's own files and tools, beside the sources of its pictures and PDFs. */
const GUIDE_OWN = ['docs/guide/**', 'tools/guide/**'];

/** Files of which only some lines matter: those that hold this text. */
const LINES = {
  // A picture that only the README shows is still in use.
  'README.md': IMAGES_DIR,
  // Turns the Markdown into the printed pages.
  'package.json': '"marked"',
};

/**
 * Whether a change to this file can change the guide or the result of its check.
 * @param {string} path Relative to the root, with forward slashes.
 */
export function affectsGuide(path) {
  return !TEST_FILE.test(path) && [...INPUT_GLOBS, ...GUIDE_OWN].some((glob) => matchesGlob(path, glob));
}

/** What a git command printed. Throws when there is no git, no repository or no such commit. */
const git = (root, args) =>
  execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 });

const names = (output) => output.split('\0').filter(Boolean);

/** The files that differ between `base` and HEAD. A moved file is named at both places. */
function changedFiles(root, base) {
  return names(git(root, ['diff', '--name-only', '--no-renames', '-z', '--end-of-options', base, 'HEAD', '--']));
}

function changesLine(root, base, path, needle) {
  const diff = git(root, ['diff', '-U0', '--no-renames', '--end-of-options', base, 'HEAD', '--', path]);
  return diff.split('\n').some((line) => /^[+-](?![+-])/.test(line) && line.includes(needle));
}

/**
 * How a pull request is checked: strictly when it changes anything the guide depends on, so that
 * an unrelated one is not stopped by a guide that two others left stale. Strict too when git cannot
 * tell.
 * @param {string} root
 * @param {string} base The commit the pull request is merged into.
 * @returns {{ warn: boolean, why: string }}
 */
export function prMode(root, base) {
  let relevant;
  try {
    relevant = changedFiles(root, base).filter((path) =>
      affectsGuide(path) || (Object.hasOwn(LINES, path) && changesLine(root, base, path, LINES[path])));
  } catch {
    return { warn: false, why: 'strict, because git cannot list the changes' };
  }
  if (relevant.length === 0) {
    return { warn: true, why: 'warnings only, because this pull request changes nothing the guide depends on' };
  }
  const more = relevant.length > 1 ? ` and ${relevant.length - 1} more` : '';
  return { warn: false, why: `strict, because this pull request changes ${relevant[0]}${more}` };
}

/**
 * The files that count in the fingerprints but that git does not track, so that another checkout
 * lacks them. Names none where git cannot say.
 * @param {string} root
 * @returns {string[]}
 */
export function untrackedInputs(root) {
  let tracked;
  try {
    tracked = new Set(names(git(root, ['ls-files', '-z'])));
  } catch {
    return [];
  }
  return listFiles(root, SOURCE_GLOBS).filter((path) => !tracked.has(path));
}

/** The note about them, for a message. */
export const untrackedNote = (paths) =>
  `git does not track these files, but they count in the fingerprints: commit or delete them: ${paths.join(', ')}`;
