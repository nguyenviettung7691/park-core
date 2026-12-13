#!/usr/bin/env node
// npm run test:affected: runs the unit tests and browser specs a branch's changes can affect,
// plus the @smoke tests. Deny by default: a path the map does not know runs the full suite (#65).
import { posix } from 'node:path';

const SPEC_PATH = /^tests\/browser\/([^/]+\.spec\.ts)$/;

/** Repo-relative POSIX paths: trimmed, `\` → `/`, empties dropped, duplicates removed. */
export function normalizePaths(raw) {
  const paths = raw.map((path) => path.replace(/\r/g, '').trim().replace(/\\/g, '/')).filter(Boolean);
  return [...new Set(paths)];
}

const matchesAny = (path, globs) => globs.some((glob) => posix.matchesGlob(path, glob));

/**
 * @param {{ changed: string[], existing: (path: string) => boolean,
 *   map: { ignore: string[], entries: { paths: string[], specs: string[] }[] } }} input
 */
export function selectTests({ changed, existing, map }) {
  const reasons = new Map();
  const fullReasons = [];
  let unit = 'none';
  const add = (spec, path) => reasons.set(spec, [...(reasons.get(spec) ?? []), path]);

  for (const path of changed) {
    if (matchesAny(path, map.ignore)) continue;
    unit = unit === 'full' || !path.startsWith('src/') ? 'full' : 'changed';
    const spec = SPEC_PATH.exec(path)?.[1];
    if (spec) {
      if (existing(path)) add(spec, path);
      continue;
    }
    const entries = map.entries.filter((entry) => matchesAny(path, entry.paths));
    if (entries.length === 0) {
      fullReasons.push(path);
      continue;
    }
    for (const entry of entries) for (const mapped of entry.specs) add(mapped, path);
  }

  if (fullReasons.length > 0) return { unit, browser: { mode: 'full', reasons: fullReasons } };
  if (reasons.size === 0) return { unit, browser: { mode: 'smoke' } };
  return {
    unit,
    browser: { mode: 'selected', specs: [...reasons.keys()].sort(), reasons: Object.fromEntries(reasons) },
  };
}
