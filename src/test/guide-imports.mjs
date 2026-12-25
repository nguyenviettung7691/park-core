/* Which project modules a module loads, for the guide's source-list tests (#3). */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

/** The project files whose code `path` runs, types left out. */
export function importsOf(path) {
  const imports = readFileSync(path, 'utf8')
    .matchAll(/^(?:import (?!type )(?:[^;]*? from )?|export (?:\*|\{[^}]*\}) from )'(\.[^']+)';/gm);
  return [...imports].map(([, from]) => join(dirname(path), from).replaceAll('\\', '/'))
    .map((source) => /\.\w+$/.test(source) ? source : `${source}.ts`);
}

/**
 * `paths` and every project module they load, however far down, each with the module that loads it.
 * @param {string[]} paths
 * @returns {Map<string, string | undefined>}
 */
export function loadedBy(paths) {
  const seen = new Map(paths.map((path) => [path, undefined]));
  // A map is walked in the order of entry, so this reaches what it adds too.
  for (const path of seen.keys()) {
    for (const source of importsOf(path)) if (!seen.has(source)) seen.set(source, path);
  }
  return seen;
}
