import { globSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, matchesGlob } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { readGuide, report } from '../../tools/guide/check.mjs';
import { fontCoverage } from '../../tools/guide/glyphs.mjs';
import {
  CAPTURE_SOURCES, MAX_PDF_BYTES, PDF_FILES, SOURCE_GROUPS, checkFiles, hashFiles, pdfInputs, readLock, shotInputs,
  writeLock,
} from '../../tools/guide/lock.mjs';
import { checkText, checkTokens } from '../../tools/guide/rules.mjs';
import { importsOf, loadedBy } from './guide-imports.mjs';

const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function put(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

function project(files = {}) {
  const root = mkdtempSync(join(tmpdir(), 'guide-check-'));
  folders.push(root);
  for (const [path, content] of Object.entries(files)) put(root, path, content);
  return root;
}

const facts = {
  ui: { startStage: 'Bắt đầu bài học', settingsGroupAudio: 'Âm thanh' },
  stage: { 1: 'Giai đoạn 1' },
  map: { alley: 'Ngõ hẹp' },
  time: { night: 'Ban đêm' },
  weather: { fog: 'Sương mù' },
  fail: { collision: 'Va chạm' },
  key: { seatbelt: ['B'], lookLeft: ['chuột'] },
  pad: { seatbelt: ['D-pad Trái'], lookLeft: ['X'] },
  wheel: { seatbelt: ['B'], lookLeft: ['X'] },
  keyboardOnly: { pad: { seatbelt: false, lookLeft: false }, wheel: { seatbelt: true, lookLeft: false } },
};

const labelsEn = {
  'ui:settingsGroupAudio': { vi: 'Âm thanh', en: 'Sound' },
  'stage:1': { vi: 'Giai đoạn 1', en: 'Stage 1' },
  'map:alley': { vi: 'Ngõ hẹp', en: 'Narrow alley' },
  'time:night': { vi: 'Ban đêm', en: 'Night' },
  'weather:fog': { vi: 'Sương mù', en: 'Fog' },
  'fail:collision': { vi: 'Va chạm', en: 'Collision' },
  'cap:chuột': { vi: 'chuột', en: 'mouse' },
};

const chapter = [
  '# Title',
  '## One',
  '{ui:settingsGroupAudio} {stage:1} {map:alley} {time:night} {weather:fog} {fail:collision}',
  '{shot:menu | Menu}',
  '## Two',
  '{key:seatbelt} {key:lookLeft}',
  '{shot:hud | HUD}',
].join('\n');

const shots = [
  { id: 'menu', group: 'ui', state: 'menu', width: 1280 },
  { id: 'hud', group: 'drive', state: 'lesson', width: 800 },
];

const text = (change = {}) => checkText({
  facts,
  chapters: { vi: { '01-a.md': chapter }, en: { '01-a.md': chapter } },
  labelsEn,
  shots,
  images: ['menu.jpg', 'hud.jpg'],
  readme: '',
  ...change,
});

const english = (markdown) => ({ chapters: { vi: { '01-a.md': chapter }, en: { '01-a.md': markdown } } });

describe('hashFiles', () => {
  it('hashes a text file the same with LF and CRLF line endings', () => {
    for (const path of ['src/a.ts', 'docs/a.md', 'public/assets/LICENSE']) {
      const lf = project({ [path]: 'one\ntwo\n' });
      const crlf = project({ [path]: 'one\r\ntwo\r\n' });
      expect(hashFiles(crlf, [path])).toBe(hashFiles(lf, [path]));
    }
  });

  it('hashes a binary file byte for byte', () => {
    const lf = project({ 'public/a.png': 'one\ntwo' });
    const crlf = project({ 'public/a.png': 'one\r\ntwo' });
    expect(hashFiles(crlf, ['public/a.png'])).not.toBe(hashFiles(lf, ['public/a.png']));
  });

  it('counts sources and renames, not tests, and ignores the order of the globs', () => {
    const root = project({ 'src/ui/a.ts': 'a', 'src/ui/a.test.ts': 'test', 'src/app.ts': 'app' });
    const hash = () => hashFiles(root, SOURCE_GROUPS.ui);
    const before = hash();
    expect(hashFiles(root, [...SOURCE_GROUPS.ui].reverse())).toBe(before);
    put(root, 'src/ui/a.test.ts', 'changed');
    expect(hash()).toBe(before);
    put(root, 'src/ui/a.ts', 'changed');
    expect(hash()).not.toBe(before);
    put(root, 'src/ui/a.ts', 'a');
    expect(hash()).toBe(before);
    rmSync(join(root, 'src/ui/a.ts'));
    put(root, 'src/ui/b.ts', 'a');
    expect(hash()).not.toBe(before);
  });
});

describe('fingerprints', () => {
  it('nests the source groups', () => {
    expect(SOURCE_GROUPS.drive).toEqual(expect.arrayContaining(SOURCE_GROUPS.ui));
    expect(SOURCE_GROUPS.fixture).toEqual([...SOURCE_GROUPS.drive, 'tests/browser/fixtures/**']);
  });

  it('covers the picture entry and the capture code', () => {
    const root = project({ 'tests/guide/states.ts': 'a' });
    const before = shotInputs(root, shots[0]);
    expect(shotInputs(root, { ...shots[0], width: 800 })).not.toBe(before);
    put(root, 'tests/guide/states.ts', 'b');
    expect(shotInputs(root, shots[0])).not.toBe(before);
  });

  it('covers the capture run\'s own settings', () => {
    const root = project({ 'playwright.guide.config.ts': 'a' });
    const before = shotInputs(root, shots[0]);
    put(root, 'playwright.guide.config.ts', 'b');
    expect(shotInputs(root, shots[0])).not.toBe(before);
  });

  it('covers the page, its style, the fonts and only the pictures it shows', () => {
    const root = project({
      'docs/guide/guide.css': 'css', 'public/fonts/a.woff2': 'font',
      'docs/guide/images/menu.jpg': 'menu', 'docs/guide/images/hud.jpg': 'hud',
    });
    const html = '<img src="images/menu.jpg">\n';
    const before = pdfInputs(root, html);
    expect(pdfInputs(root, html.replaceAll('\n', '\r\n'))).toBe(before);
    put(root, 'docs/guide/images/hud.jpg', 'new');
    expect(pdfInputs(root, html)).toBe(before);
    expect(pdfInputs(root, `${html}<p>`)).not.toBe(before);
    for (const path of [
      'docs/guide/guide.css', 'tools/guide/pack-pdf.mjs', 'tools/guide/compact-content.mjs', 'public/fonts/a.woff2',
      'docs/guide/images/menu.jpg',
    ]) {
      const previous = pdfInputs(root, html);
      put(root, path, `${path} changed`);
      expect(pdfInputs(root, html)).not.toBe(previous);
    }
  });

  it('writes the lock with sorted keys and reads it back', () => {
    const root = project();
    expect(readLock(root)).toEqual({ version: 1, shots: {}, pdfs: {} });
    const lock = { version: 1, shots: { b: { inputs: '1', image: '2' }, a: { inputs: '3', image: '4' } }, pdfs: {} };
    writeLock(root, lock);
    expect(readLock(root)).toEqual(lock);
    const written = readFileSync(join(root, 'docs/guide/guide.lock.json'), 'utf8');
    expect(JSON.stringify(JSON.parse(written))).toBe(
      '{"pdfs":{},"shots":{"a":{"image":"4","inputs":"3"},"b":{"image":"2","inputs":"1"}},"version":1}');
  });
});

describe('picture sources', () => {
  // The HUD shows the default settings, a stylesheet's order changes every screen.
  it.each([
    ['ui', 'src/storage/persistence.ts'],
    ['ui', 'src/main.ts'],
    ['ui', 'src/benchmark/style.css'],
    ['ui', 'src/views/graphics-settings.ts'],
    ['ui', 'src/world/weather/conditions.ts'],
    ['drive', 'src/contact-stop.ts'],
    ['ui', 'index.html'],
    ['ui', 'src/runtime-types.ts'],
  ])('marks a %s picture stale when %s changes', (group, path) => {
    const root = project({ [path]: 'a', 'docs/guide/images/menu.jpg': 'menu' });
    const shot = { ...shots[0], group };
    const lock = {
      version: 1,
      shots: { menu: { inputs: shotInputs(root, shot), image: hashFiles(root, ['docs/guide/images/menu.jpg']) } },
      pdfs: {},
    };
    const older = () => checkFiles({ root, lock, shots: [shot] }).problems.filter((problem) => /older/.test(problem));
    expect(older()).toEqual([]);
    put(root, path, 'changed');
    expect(older()).toEqual(['1 picture is older than its sources: menu']);
  });

  const counted = (source, globs) => globs.some((glob) => matchesGlob(source, glob));

  it('counts every module that a screen or the saved settings take a value from', () => {
    const missing = globSync('src/{ui,storage}/**/*.ts').filter((path) => !path.endsWith('.test.ts'))
      .flatMap((path) => importsOf(path).filter((source) => !counted(source, SOURCE_GROUPS.ui))
        .map((source) => `${path} imports ${source}`));
    expect(missing).toEqual([]);
  });

  it('counts every module that the capture code runs, however far down', () => {
    // A shot's own entry is in its fingerprint, so another shot's entry does not have to be.
    const seen = loadedBy(globSync('tests/guide/*.ts').map((path) => path.replaceAll('\\', '/')));
    expect([...seen.keys()]).toContain('tests/browser/lesson-driver.ts');
    const missing = [...seen].filter(([source, from]) => from !== undefined && source !== 'tools/guide/shots.mjs'
      && !counted(source, [...CAPTURE_SOURCES, ...SOURCE_GROUPS.drive]));
    expect(missing).toEqual([]);
  });

  it.each(['ui', 'drive', 'fixture'])('marks a %s picture stale when a helper of the capture code changes', (group) => {
    const root = project({ 'tests/ui-journey.ts': 'a' });
    const before = shotInputs(root, { ...shots[0], group });
    put(root, 'tests/ui-journey.ts', 'changed');
    expect(shotInputs(root, { ...shots[0], group })).not.toBe(before);
  });

  it.each([['drive', true], ['fixture', true], ['ui', false]])(
    'retakes a %s picture for another three.js: %s, and for nothing else in package.json', (group, retaken) => {
      const manifest = (three, version) => JSON.stringify({ version, dependencies: { three } });
      const root = project({ 'package.json': manifest('1.0.0', '1') });
      const before = shotInputs(root, { ...shots[0], group });
      put(root, 'package.json', manifest('1.0.0', '2'));
      expect(shotInputs(root, { ...shots[0], group })).toBe(before);
      put(root, 'package.json', manifest('2.0.0', '2'));
      expect(shotInputs(root, { ...shots[0], group }) !== before).toBe(retaken);
    });

  it('does not count a storage test', () => {
    const root = project({ 'src/storage/a.test.ts': 'a' });
    const before = shotInputs(root, shots[0]);
    put(root, 'src/storage/a.test.ts', 'changed');
    expect(shotInputs(root, shots[0])).toBe(before);
  });
});

describe('checkFiles', () => {
  const html = { vi: '<img src="images/menu.jpg">', en: '<p>en</p>' };

  /** A guide that is up to date, with its lock. */
  function built() {
    const root = project({
      'src/ui/a.ts': 'a',
      'docs/guide/images/menu.jpg': 'menu',
      [PDF_FILES.vi]: 'vi',
      [PDF_FILES.en]: 'en',
    });
    const lock = {
      version: 1,
      shots: { menu: { inputs: shotInputs(root, shots[0]), image: hashFiles(root, ['docs/guide/images/menu.jpg']) } },
      pdfs: Object.fromEntries(['vi', 'en'].map((lang) => [lang,
        { inputs: pdfInputs(root, html[lang]), file: hashFiles(root, [PDF_FILES[lang]]) }])),
    };
    const check = (change = {}) => checkFiles({ root, lock, shots: [shots[0]], html, ...change });
    return { root, lock, check };
  }

  it('finds nothing in a guide that is up to date', () => {
    expect(built().check()).toEqual({ problems: [], stale: false });
  });

  it('reports a picture older than its sources', () => {
    const { root, check } = built();
    put(root, 'src/ui/a.ts', 'changed');
    expect(check()).toEqual({ problems: ['1 picture is older than its sources: menu'], stale: true });
  });

  it('puts all the pictures with the same problem on one line', () => {
    const { root, lock, check } = built();
    const more = ['a', 'b', 'c'].map((id) => ({ ...shots[0], id }));
    for (const { id } of more.slice(0, 2)) {
      const path = `docs/guide/images/${id}.jpg`;
      put(root, path, id);
      lock.shots[id] = { inputs: 'old', image: hashFiles(root, [path]) };
    }
    expect(check({ shots: [...more, shots[0]] }).problems).toEqual([
      '1 picture is missing: c', '2 pictures are older than their sources: a, b',
    ]);
  });

  it('reports a picture and a PDF edited outside the build', () => {
    const { root, check } = built();
    put(root, 'docs/guide/images/menu.jpg', 'edited');
    put(root, PDF_FILES.en, 'edited');
    const { problems, stale } = check({ html: undefined });
    expect(problems).toEqual([
      '1 picture differs from the one in the lock: menu',
      expect.stringMatching(/user-guide-en\.pdf.*lock/),
    ]);
    expect(stale).toBe(true);
  });

  it('compares the PDF sources only when given the pages', () => {
    const { check } = built();
    const changed = { ...html, en: '<p>new</p>' };
    expect(check({ html: changed }).problems).toEqual([expect.stringMatching(/user-guide-en\.pdf.*older/)]);
    expect(check({ html: undefined }).problems).toEqual([]);
  });

  it('accepts a PDF of exactly the size limit and rejects one byte more', () => {
    const { root, lock, check } = built();
    const size = (bytes) => {
      put(root, PDF_FILES.vi, Buffer.alloc(bytes));
      lock.pdfs.vi.file = hashFiles(root, [PDF_FILES.vi]);
      return check();
    };
    expect(MAX_PDF_BYTES).toBe(2_097_152);
    expect(size(2_097_152).problems).toEqual([]);
    expect(size(2_097_153)).toEqual({
      problems: [expect.stringMatching(/huong-dan-su-dung\.pdf.*2097153.*2097152/)], stale: false,
    });
  });

  it('lists missing files and entries without crashing on an empty folder', () => {
    const root = project();
    const { problems, stale } = checkFiles({ root, lock: readLock(root), shots: [shots[0]] });
    expect(problems).toEqual([
      '1 picture is missing: menu',
      expect.stringMatching(/huong-dan-su-dung\.pdf is missing/),
      expect.stringMatching(/user-guide-en\.pdf is missing/),
    ]);
    expect(stale).toBe(true);
  });

  it('reports files the lock does not know', () => {
    const { check } = built();
    expect(check({ lock: { version: 1, shots: {}, pdfs: {} } }).problems).toHaveLength(3);
  });
});

describe('checkText', () => {
  it('finds nothing in a complete guide', () => {
    expect(text()).toEqual([]);
  });

  it('names the language and the token that a guide never mentions', () => {
    const problems = text(english(chapter.replace('{map:alley}', '')));
    expect(problems).toEqual(['en: no chapter mentions {map:alley}; add the token to a chapter in docs/guide/en']);
  });

  it('asks for every settings group and key, but no other label or pad control', () => {
    const problems = text({ chapters: { vi: {}, en: {} }, labelsEn: {}, images: [] });
    const wanted = ['stage:1', 'map:alley', 'time:night', 'weather:fog',
      'fail:collision', 'key:seatbelt', 'key:lookLeft', 'ui:settingsGroupAudio'];
    // One line per language: GitHub shows only a step's first few warnings.
    expect(problems).toEqual(['vi', 'en'].map((lang) =>
      `${lang}: no chapter mentions ${wanted.map((token) => `{${token}}`).join(', ')}; `
      + `add each token to a chapter in docs/guide/${lang}`));
  });

  it('shows the old and the new text of a renamed label', () => {
    const renamed = { ...facts, map: { alley: 'Hẻm nhỏ' } };
    expect(text({ facts: renamed })).toEqual([expect.stringMatching(/map:alley.*"Ngõ hẹp".*"Hẻm nhỏ"/)]);
  });

  it('reports a label no token uses', () => {
    const extra = { ...labelsEn, 'ui:startStage': { vi: 'Bắt đầu bài học', en: 'Start' } };
    expect(text({ labelsEn: extra })).toEqual([expect.stringMatching(/ui:startStage.*not used/)]);
  });

  it('lists unknown ids and missing English text once, with the language, file and line', () => {
    const typo = `${chapter}\n{ui:startStge} {shot:mneu}`;
    const problems = text({
      chapters: { vi: { '01-a.md': typo }, en: { '01-a.md': typo } },
      labelsEn: { ...labelsEn, 'map:alley': undefined },
    });
    expect(problems).toEqual(expect.arrayContaining([
      'vi/01-a.md: line 8: {ui:startStge}: unknown id',
      'vi/01-a.md: line 8: {shot:mneu}: unknown picture: correct the id, or add it to tools/guide/shots.mjs',
      'en/01-a.md: line 3: {map:alley}: labels-en.json has no English text for map:alley',
      'en/01-a.md: line 8: {ui:startStge}: unknown id',
      'en/01-a.md: line 8: {shot:mneu}: unknown picture: correct the id, or add it to tools/guide/shots.mjs',
    ]));
    expect(problems).toHaveLength(6);
  });

  it('reports an id that only exists on every object as unknown', () => {
    expect(text(english(`${chapter}\n{key:constructor}`))).toEqual(['en/01-a.md: line 8: {key:constructor}: unknown id']);
  });

  it('turns a malformed token into one problem, not a crash or a flood', () => {
    expect(text(english(chapter.replace('{map:alley}', '{map:alley')))).toEqual([
      expect.stringMatching(/^en\/01-a\.md: line 3: unclosed token/),
    ]);
  });

  it('knows wheel tokens, asks for none and wants the English of their caps', () => {
    expect(text(english(`${chapter}\n{wheel:seatbelt} {wheel:lookLeft}`))).toEqual([]);
    const vi = { '01-a.md': `${chapter}\n{wheel:lookLeft}` };
    const wheel = { ...facts, wheel: { ...facts.wheel, lookLeft: ['vô lăng'] } };
    const withEnglish = { ...labelsEn, 'cap:vô lăng': { vi: 'vô lăng', en: 'wheel' } };
    expect(text({ facts: wheel, chapters: { vi, en: vi }, labelsEn: withEnglish })).toEqual([]);
  });

  it('reports an extra English heading once', () => {
    expect(text(english(`${chapter}\n## Three\n### not counted`))).toEqual([
      expect.stringMatching(/01-a\.md.*vi has 2.*en has 3/),
    ]);
  });

  it('reports chapters and pictures that differ between the languages', () => {
    const extra = text({ chapters: { vi: { '01-a.md': chapter }, en: { '01-a.md': chapter, '02-b.md': '' } } });
    expect(extra).toEqual([expect.stringMatching(/02-b\.md.*missing in vi/)]);
    const swapped = chapter.replace('{shot:menu | Menu}', '{shot:x}').replace('{shot:hud | HUD}', '{shot:menu}')
      .replace('{shot:x}', '{shot:hud}');
    expect(text(english(swapped))).toEqual([expect.stringMatching(/01-a\.md.*pictures.*menu, hud.*hud, menu/)]);
  });

  it('reports a picture that neither a chapter nor the README shows', () => {
    const images = ['menu.jpg', 'hud.jpg', 'old.jpg'];
    expect(text({ images })).toEqual([expect.stringMatching(/old\.jpg.*not used/)]);
    expect(text({ images, readme: '![](docs/guide/images/old.jpg)' })).toEqual([]);
  });
});

describe('letters the guide fonts lack', () => {
  const css = readFileSync('docs/guide/guide.css', 'utf8');
  const printable = fontCoverage(css);

  it('reads the ranges of the guide\'s own @font-face rules', () => {
    for (const char of 'aĐệữ–’…↑↓\u00a0\n') expect(printable(char), char).toBe(true);
    for (const char of '→←✓≥★') expect(printable(char), char).toBe(false);
  });

  it('wants a letter in every family, and joins the subsets of one family', () => {
    const face = (family, range) => `@font-face { font-family: '${family}'; src: url(a); unicode-range: ${range}; }`;
    const has = fontCoverage(`${face('A', 'U+41')}\n${face('A', 'U+42-43')}\n${face('B', 'U+4?')}\nbody { color: red }`);
    expect([...'ABCD'].map(has)).toEqual([true, true, true, false]);
  });

  it('lists a character typed in a chapter, a heading or a caption with its line', () => {
    const typed = `${chapter.replace('## One', '## One →').replace('| HUD', '| HUD ✓')}\nA → B ← C`;
    expect(text({ ...english(typed), printable })).toEqual([
      'en/01-a.md: line 2: the guide\'s fonts lack "→" (U+2192)',
      'en/01-a.md: line 7: the guide\'s fonts lack "✓" (U+2713)',
      'en/01-a.md: line 8: the guide\'s fonts lack "→" (U+2192)',
      'en/01-a.md: line 8: the guide\'s fonts lack "←" (U+2190)',
    ]);
  });

  it('lists a character in a quoted label, its English or a keycap, naming the token', () => {
    const guide = {
      facts: { ...facts, ui: { ...facts.ui, done: '✓ XONG' }, wheel: { ...facts.wheel, lookLeft: ['←'] } },
      chapters: { vi: { '01-a.md': '{ui:done}\n{wheel:lookLeft}' }, en: { '01-a.md': '{ui:done}' } },
      labelsEn: { ...labelsEn, 'ui:done': { vi: '✓ XONG', en: 'DONE ★' } },
      shots, printable,
    };
    expect(checkTokens(guide)).toEqual([
      'vi/01-a.md: line 1: {ui:done}: the guide\'s fonts lack "✓" (U+2713)',
      'vi/01-a.md: line 2: {wheel:lookLeft}: the guide\'s fonts lack "←" (U+2190)',
      'en/01-a.md: line 1: {ui:done}: the guide\'s fonts lack "✓" (U+2713), "★" (U+2605)',
    ]);
  });
});

describe('composed letters', () => {
  it('reads chapters, labels and the changelog in one form', () => {
    const composed = 'Đường đỗ xe';
    const split = composed.normalize('NFD');
    expect(split).not.toBe(composed);
    const root = project({
      'docs/guide/vi/01-a.md': `# ${split}\n{shot:menu | ${split}}`,
      'docs/guide/labels-en.json': JSON.stringify({ [`cap:${split}`]: { vi: split, en: 'x' } }),
      'docs/guide/changelog.json': JSON.stringify([{ vi: split }]),
    });
    const guide = readGuide(root);
    expect(guide.chapters.vi['01-a.md']).toBe(`# ${composed}\n{shot:menu | ${composed}}`);
    expect(guide.labelsEn).toEqual({ [`cap:${composed}`]: { vi: composed, en: 'x' } });
    expect(guide.changelog).toEqual([{ vi: composed }]);
  });
});

describe('report', () => {
  const FIX = 'Run `npm run guide:build` and commit the result.';
  const result = (change) => report({ files: [], text: [], stale: false, warn: false, pictures: 2, ...change });

  it('says the guide is up to date', () => {
    expect(result({})).toEqual({ lines: ['guide:check: up to date (2 pictures, 2 PDFs)'], code: 0 });
  });

  it('says what to run first when a fingerprint is stale, then lists the files, then the text', () => {
    expect(result({ files: ['a', 'b'], text: ['c'], stale: true })).toEqual({ lines: [FIX, 'a', 'b', 'c'], code: 1 });
    // A size problem alone: no build would fix it.
    expect(result({ files: ['a'], text: ['c'] })).toEqual({ lines: ['a', 'c'], code: 1 });
  });

  it('only warns with --warn, as GitHub annotations in the same order', () => {
    expect(result({ files: ['a%\nb'], text: ['c'], stale: true, warn: true })).toEqual({
      lines: [`::warning::${FIX}`, '::warning::a%25%0Ab', '::warning::c'],
      code: 0,
    });
  });
});
