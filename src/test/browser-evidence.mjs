/*
 * What the browser specs open, read from their source, for the test of tests/browser/affected-map.json (#225):
 * the modules of the fixture pages they load, the project modules they use themselves, and the names on the screen
 * they look for, such as ids, classes, data attributes and messages.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { parseSync } from 'vite';

/** @typedef {{ loads: string[], imports: Map<string, string>, pieces: Map<string, string>, code: string }} Module */

const list = (glob) => globSync(glob).map((path) => path.replaceAll('\\', '/')).sort();
const read = (path) => readFileSync(path, 'utf8');
const word = (name) => new RegExp(`(?<![\\w-])${name.replace(/[^\w-]/g, '\\$&')}(?![\\w-])`);
const MESSAGES = 'src/messages.ts';

/** Files that no browser test opens as such: unit tests and what only they use. */
export const isAppSource = (path) => /^src\/.*\.(ts|css)$/.test(path) && !/\.test\.|test-utils|ramp-test-world|^src\/test\//.test(path);
export const appSources = list('src/**/*.{ts,css}').filter(isAppSource);
export const browserSpecs = list('tests/browser/*.spec.ts');

function resolveImport(from, path) {
  const base = path.startsWith('/') ? path.slice(1) : posix.join(posix.dirname(from), path);
  return [base, `${base}.ts`].find((candidate) => /\.\w+$/.test(candidate) && existsSync(candidate));
}

const modules = new Map();
/** @returns {Module} The project files a file loads, types left out, its named statements, and its code without comments. */
function moduleOf(path) {
  const known = modules.get(path);
  if (known) return known;
  const text = read(path);
  const found = { loads: [], imports: new Map(), pieces: new Map(), code: text.replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, '') };
  modules.set(path, found);
  const load = (from, name) => {
    const source = /^[./]/.test(from) ? resolveImport(path, from) : undefined;
    if (!source) return;
    found.loads.push(source);
    if (name) found.imports.set(name, source);
  };
  if (path.endsWith('.css')) for (const [, from] of text.matchAll(/@import '([^']+)'/g)) load(from);
  if (path.endsWith('.html')) for (const [, from] of text.matchAll(/<script[^>]* src="([^"]+)"/g)) load(from);
  if (!path.endsWith('.ts')) return found;
  for (const [, from] of text.matchAll(/\bimport\('(\.[^']+)'\)/g)) load(from);
  for (const node of parseSync(path, text).program.body) {
    const from = node.source?.value;
    if (from) {
      if (node.importKind === 'type' || node.exportKind === 'type') continue;
      if (!node.specifiers?.length) load(from);
      for (const name of node.specifiers ?? []) if (name.importKind !== 'type') load(from, name.local.name ?? name.local.value);
      continue;
    }
    const made = node.declaration ?? node;
    for (const { id } of made.declarations ?? [made]) if (id?.name) found.pieces.set(id.name, text.slice(node.start, node.end));
  }
  return found;
}

/** The files and everything they load, however far down, but nothing that only `except` loads. */
export function withAllTheyLoad(paths, except) {
  const seen = new Set(paths);
  for (const path of seen) if (path !== except) for (const source of moduleOf(path).loads) seen.add(source);
  return seen;
}

/** Helpers that take a test to what it checks: what they press on the way is not what the test looks at. */
const wayIn = 'tests/ui-journey.ts';
const onTheWay = ['openMenuWithPad', 'calibrateThroughUi'];

/** The code a spec runs: its own, and the helper functions it uses from `tests/`; and the app's modules it uses itself. */
function readSpec(spec) {
  let code = moduleOf(spec).code;
  const uses = new Set(moduleOf(spec).loads.filter(isAppSource));
  const taken = new Set();
  const take = (file, text) => {
    const { imports, pieces } = moduleOf(file);
    const helpers = [...imports, ...[...pieces.keys()].map((name) => [name, file])];
    for (const [name, source] of helpers) {
      if (source === spec || source === wayIn || onTheWay.includes(name) || taken.has(`${source}#${name}`) || !word(name).test(text)) continue;
      taken.add(`${source}#${name}`);
      if (isAppSource(source)) uses.add(source);
      const piece = moduleOf(source).pieces.get(name);
      if (!source.startsWith('tests/') || !piece) continue;
      code += `\n${piece}`;
      take(source, piece);
    }
  };
  take(spec, code);
  const pages = [...code.matchAll(/\/(tests\/browser\/fixtures\/[\w-]+\.html)/g)].map(([, page]) => page);
  return { code, uses, pages: [...new Set(pages)], opensApp: /\.goto\((['"`])\/(?:[?#]|\1)/.test(code) };
}

/** The messages by their text, for the specs that write a text out. */
const messageKeys = new Map(moduleOf(MESSAGES).code.match(/^ {2}\w+: '[^']*',$/gm)
  .map((line) => /^ {2}(\w+): '([^']*)',$/.exec(line)).map(([, key, text]) => [text, key]));

/** The names on the screen that a piece of test code looks for: `id`, `data-name`, `data-name=value`, `vi.key`. */
export function namesIn(code) {
  const names = new Set([...code.matchAll(/\bvi\.(\w+)/g)].map(([, key]) => `vi.${key}`));
  for (const [, id] of code.matchAll(/getElementById\('([\w-]+)'/g)) names.add(id);
  for (const [, , text] of code.matchAll(/(['"`])((?:\\.|(?!\1)[^\\])*)\1/g)) {
    if (messageKeys.has(text)) names.add(`vi.${messageKeys.get(text)}`);
    if (!/[#.[][a-z]/i.test(text)) continue;
    for (const [, name] of text.replace(/\$\{[^{}]*\}/g, '').matchAll(/(?<![\w/])[#.]([a-z][\w-]{2,})/gi)) names.add(name);
    for (const [, name, value] of text.matchAll(/\[(data-[\w-]+)(?:=["']?([\w-]+)["']?)?\]/g)) names.add(value ? `${name}=${value}` : name);
  }
  return names;
}

const inCode = (path, name) => {
  const { code } = moduleOf(path);
  if (name.startsWith('vi.')) return word(name.slice(3)).test(code);
  if (!name.startsWith('data-')) return new RegExp(`['"\` ]${name}(?![\\w-])`).test(code);
  const [attribute, value] = name.split('=');
  const property = attribute.slice(5).replace(/-(\w)/g, (_, letter) => letter.toUpperCase());
  return (code.includes(attribute) || word(`dataset.${property}`).test(code)) && (!value || word(value).test(code));
};
const inStyles = (path, name) => {
  const { code } = moduleOf(path);
  const [attribute, value] = name.split('=');
  if (name.startsWith('data-')) return new RegExp(`\\[${attribute}${value ? `=['"]${value}['"]` : ''}\\]`).test(code);
  return new RegExp(`[#.]${name}(?![\\w-])`).test(code);
};

const makers = new Map();
/** The files that put a name on the screen. More than two modules with it are not its makers but its users. */
export function makersOf(name) {
  if (!makers.has(name)) {
    const code = appSources.filter((path) => path.endsWith('.ts') && path !== MESSAGES && inCode(path, name));
    makers.set(name, [...(code.length <= 2 ? code : []), ...appSources.filter((path) => path.endsWith('.css') && inStyles(path, name))]);
  }
  return makers.get(name);
}

/** The names that the smoke tests look for. They run at every change, so nothing else has to look for them. */
function smokeNames() {
  const tests = browserSpecs.flatMap((spec) => read(spec).replaceAll('\r\n', '\n').split(/\n(?=\S)/)
    .filter((part) => part.includes("tag: '@smoke'")));
  return namesIn([...tests, moduleOf(wayIn).code].join('\n'));
}

/**
 * What each spec opens, by file name.
 * @returns {Map<string, { opensApp: boolean, loads: Set<string>, withDrive: Set<string>, uses: Set<string>, helpers: Set<string>, looksFor: Set<string> }>}
 *   Whether it opens the app itself; the app's files that its fixture pages load, those they load only as part of a
 *   whole drive, and those it uses itself; the helpers and pages in `tests/` it needs; and the names it looks for.
 */
export function whatSpecsOpen() {
  const always = smokeNames();
  return new Map(browserSpecs.map((spec) => {
    const { code, uses, pages, opensApp } = readSpec(spec);
    const loaded = [...withAllTheyLoad(pages)];
    const withoutDrive = withAllTheyLoad(pages, 'src/render/preview.ts');
    const ownPages = loaded.filter((path) => path.startsWith('tests/'));
    return [posix.basename(spec), {
      opensApp, uses,
      loads: new Set(loaded.filter(isAppSource)),
      withDrive: new Set(loaded.filter((path) => !withoutDrive.has(path))),
      helpers: new Set([...withAllTheyLoad([spec]), ...ownPages].filter((path) => path.startsWith('tests/') && path !== spec)),
      looksFor: new Set([...namesIn(code)].filter((name) => !always.has(name) && !ownPages.some((path) => inCode(path, name)))),
    }];
  }));
}
