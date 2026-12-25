/* `check()` and `guide:build` as a whole, on a small guide built without a browser (#3). */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build, openStudio } from '../../tools/guide/build.mjs';
import { check } from '../../tools/guide/check.mjs';
import { INPUT_GLOBS, MAX_PDF_BYTES, PDF_FILES, pdfInputs, readLock } from '../../tools/guide/lock.mjs';
import { GuideError, printSettings, renderGuide } from '../../tools/guide/render.mjs';

const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

function put(root, path, content) {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
}

const facts = {
  ui: { startStage: 'Bắt đầu bài học' },
  stage: {}, map: { alley: 'Ngõ hẹp' }, time: {}, weather: {}, fail: {},
  key: {}, pad: {}, wheel: {}, keyboardOnly: { pad: {}, wheel: {} },
};
const labelsEn = {
  'ui:startStage': { vi: 'Bắt đầu bài học', en: 'Start lesson' },
  'map:alley': { vi: 'Ngõ hẹp', en: 'Narrow alley' },
};
const changelog = [{ edition: 1, date: '2026-12-23', ticket: 3, vi: 'Một.', en: 'One.' }];
const shots = [{ id: 'menu', group: 'ui', state: 'menu', width: 800 }];
const chapter = '# Title\n\n{ui:startStage} {map:alley}\n\n{shot:menu | Menu}\n';
/** A file for every source the fingerprints list. */
const SOURCES = INPUT_GLOBS.map((glob) => glob.replace('**', 'x.ts'));

const studio = {
  takePictures: async (taken) => taken.map(({ id }) => [id, Buffer.from(`jpeg ${id}`)]),
  sameLook: async () => false,
  print: async ({ lang }) => ({ pdf: Buffer.from(`pdf ${lang}`), pages: 1 }),
};

/** A small guide that has just been built. */
async function built(change = {}) {
  const root = mkdtempSync(join(tmpdir(), 'guide-run-'));
  folders.push(root);
  for (const path of SOURCES) put(root, path, path);
  put(root, 'docs/guide/guide.css', readFileSync('docs/guide/guide.css'));
  put(root, 'docs/guide/vi/01-a.md', chapter);
  put(root, 'docs/guide/en/01-a.md', chapter);
  put(root, 'docs/guide/labels-en.json', JSON.stringify(labelsEn));
  put(root, 'docs/guide/changelog.json', JSON.stringify(change.changelog ?? changelog));
  put(root, 'README.md', '# Readme\n');
  const log = [];
  const rebuild = () => build({
    root, facts, shots, studio: { ...studio, ...change.studio }, log: (line) => log.push(line),
  });
  await rebuild();
  const problems = (found = facts) => {
    const { files, text } = check(root, found, { shots });
    return [...files, ...text];
  };
  return { root, log, rebuild, problems };
}

describe('check', () => {
  it('finds nothing in a guide that was just built', async () => {
    const { problems } = await built();
    expect(problems()).toEqual([]);
  });

  it('reports a map that the app has and no chapter mentions', async () => {
    const { problems } = await built();
    const more = { ...facts, map: { ...facts.map, 'fake-map': 'Bản đồ giả' } };
    expect(problems(more)).toEqual([
      'vi: no chapter mentions {map:fake-map}; add the token to a chapter in docs/guide/vi',
      'en: no chapter mentions {map:fake-map}; add the token to a chapter in docs/guide/en',
    ]);
  });

  it('names a label that the app has changed, and the PDFs that show it', async () => {
    const { problems } = await built();
    const renamed = { ...facts, ui: { startStage: 'Vào bài học' } };
    expect(problems(renamed)).toEqual([
      expect.stringMatching(/huong-dan-su-dung\.pdf is older/),
      expect.stringMatching(/user-guide-en\.pdf is older/),
      expect.stringMatching(/ui:startStage is stale.*Vào bài học/),
    ]);
  });

  it('reads the chapters and the README from the folder', async () => {
    const { root, problems } = await built();
    put(root, 'docs/guide/images/old.jpg', 'old');
    expect(problems()).toEqual([expect.stringMatching(/old\.jpg is not used/)]);
    put(root, 'README.md', '![](docs/guide/images/old.jpg)');
    expect(problems()).toEqual([]);
    put(root, 'docs/guide/en/02-b.md', '# B\n');
    expect(problems()).toContain('02-b.md: the chapter is missing in vi');
  });

  it.each(['labels-en.json', 'guide.lock.json'])('lists a %s that is not JSON, or holds null', async (name) => {
    const { root, problems } = await built();
    for (const content of ['{', 'null', '[]']) {
      put(root, `docs/guide/${name}`, content);
      expect(problems(), content).toContainEqual(expect.stringContaining(`docs/guide/${name} is not valid JSON`));
    }
  });

  it('lists a source that is named in the fingerprints and is not there, in the build too', async () => {
    const { root, problems, rebuild, log } = await built();
    rmSync(join(root, 'src/contact-stop.ts'));
    const missing = expect.stringMatching(/^src\/contact-stop\.ts is listed as a source.*not there/);
    expect(problems()).toContainEqual(missing);
    await rebuild();
    expect(log).toContainEqual(expect.stringMatching(/^warning: src\/contact-stop\.ts is listed/));
  });

  it('lists a source folder that no longer holds a file, in the build too', async () => {
    const { root, problems, rebuild, log } = await built();
    rmSync(join(root, 'src/render'), { recursive: true });
    const missing = expect.stringMatching(/^src\/render\/\*\* is listed as a source.*not there/);
    expect(problems()).toContainEqual(missing);
    await rebuild();
    expect(log).toContainEqual(expect.stringMatching(/^warning: src\/render\/\*\* is listed/));
  });

  it('lists a changelog that is not newest first', async () => {
    const rows = [changelog[0], { ...changelog[0], edition: 2 }];
    const { problems, log } = await built({ changelog: rows });
    expect(problems()).toEqual([expect.stringMatching(/changelog\.json.*newest first/)]);
    expect(log).toContainEqual(expect.stringMatching(/^warning: changelog\.json.*newest first/));
  });
});

describe('guide:build', () => {
  it('records the footer and print options in the fingerprint of each PDF', async () => {
    const { root } = await built();
    for (const lang of ['vi', 'en']) {
      const html = renderGuide({ lang, chapters: { '01-a.md': chapter }, facts, labelsEn, changelog });
      const { inputs } = readLock(root).pdfs[lang];
      expect(inputs).toBe(pdfInputs(root, html, printSettings({ lang, changelog })));
      expect(inputs).not.toBe(pdfInputs(root, html));
    }
    expect(readFileSync(join(root, PDF_FILES.vi), 'utf8')).toBe('pdf vi');
  });

  it('prints again when the footer or a print option changes', async () => {
    const { root } = await built();
    const settings = printSettings({ lang: 'vi', changelog });
    const hash = (change) => pdfInputs(root, '<p>', { ...settings, ...change });
    expect(hash({})).toBe(hash({}));
    expect(hash({ footerTemplate: '<span></span>' })).not.toBe(hash({}));
    expect(hash({ tagged: false })).not.toBe(hash({}));
  });
});

describe('guide:build near the size limit', () => {
  const sized = (bytes) => ({
    print: async ({ lang }) => ({ pdf: Buffer.alloc(lang === 'vi' ? bytes : 10), pages: 1 }),
  });

  it('warns from 95% of the limit, naming the file, its size and what to do', async () => {
    const bytes = Math.ceil(MAX_PDF_BYTES * 0.95);
    const { log, rebuild } = await built({ studio: sized(bytes) });
    const warning = `warning: ${PDF_FILES.vi} is ${bytes} bytes, 95% of the limit of ${MAX_PDF_BYTES}: `
      + 'crop or drop a picture before you add one (docs/guide/README.md)';
    expect(log.filter((line) => /limit/.test(line))).toEqual([warning]);
    // A build that prints nothing says it again.
    log.length = 0;
    await rebuild();
    expect(log).toEqual([warning, 'guide:build: nothing has changed']);
  });

  it('says nothing below that', async () => {
    const { log } = await built({ studio: sized(Math.ceil(MAX_PDF_BYTES * 0.95) - 1) });
    expect(log.filter((line) => /limit/.test(line))).toEqual([]);
  });
});

describe('guide:build without its browser', () => {
  const launch = async () => {
    throw new Error('browserType.launch: Executable doesn\'t exist at /nowhere\n╔═══ a box ═══╗');
  };
  const message = 'the browser could not be started: browserType.launch: Executable doesn\'t exist at /nowhere. '
    + 'Run `npx playwright install chromium`, or use installed Chrome: `npm run guide:build -- --channel chrome`';

  // An empty root: a capture run started there would fail with its own message.
  it.each([
    ['taking pictures', (studio) => studio.takePictures(shots)],
    ['comparing pictures', (studio) => studio.sameLook(Buffer.from('a'), Buffer.from('b'))],
    ['printing', (studio) => studio.print({ lang: 'vi' })],
  ])('says what to do when %s', async (_, work) => {
    const root = mkdtempSync(join(tmpdir(), 'guide-studio-'));
    folders.push(root);
    const studio = openStudio({ root, launch });
    const error = await work(studio).then(() => undefined, (thrown) => thrown);
    expect(error).toBeInstanceOf(GuideError);
    expect(error.message).toBe(message);
    await studio.close();
  });
});
