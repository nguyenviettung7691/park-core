/* Whether a guide tool is the script that Node was started with (#3). */
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Node loads the script from its real place, but keeps the path that was typed, links and all. */
const real = (path) => {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
};

/**
 * @param {string} moduleUrl The module's `import.meta.url`.
 * @param {string} [script] The path Node was given.
 */
export function isMain(moduleUrl, script = process.argv[1]) {
  return script !== undefined && real(script) === real(fileURLToPath(moduleUrl));
}
