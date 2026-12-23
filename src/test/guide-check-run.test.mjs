/* `check()` and `guide:build` as a whole, on a small guide built without a browser (#3). */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { build } from '../../tools/guide/build.mjs';
import { check } from '../../tools/guide/check.mjs';
import { INPUT_GLOBS, PDF_FILES, pdfInputs, readLock } from '../../tools/guide/lock.mjs';
import { printSettings, renderGuide } from '../../tools/guide/render.mjs';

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
const LITERAL_SOURCES = INPUT_GLOBS.filter((glob) => !glob.includes('*'));

const studio = {
  takePictures: async (taken) => taken.map(({ id }) => [id, Buffer.from(`jpeg ${id}`)]),
  sameLook: async () => false,
  print: async ({ lang }) => ({ pdf: Buffer.from(`pdf ${lang}`), pages: 1 }),
};

/** A small guide that has just been built. */
async function built(change = {}) {
  const root = mkdtempSync(join(tmpdir(), 'guide-run-'));
  folders.push(root);
  for (const path of LITERAL_SOURCES) put(root, path, path);
  put(root, 'docs/guide/guide.css', readFileSync('docs/guide/guide.css'));
  put(root, 'docs/guide/vi/01-a.md', chapter);
  put(root, 'docs/guide/en/01-a.md', chapter);
  put(root, 'docs/guide/labels-en.json', JSON.stringify(labelsEn));
  put(root, 'docs/guide/changelog.json', JSON.stringify(change.changelog ?? changelog));
  put(root, 'README.md', '# Readme\n');
  const log = [];
  const rebuild = () => build({ root, facts, shots, studio, log: (line) => log.push(line) });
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
      'vi: nothing mentions {map:fake-map}', 'en: nothing mentions {map:fake-map}',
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
