import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it } from 'vitest';
import { build, pdfProblems } from '../../tools/guide/build.mjs';
import { check, run } from '../../tools/guide/check.mjs';
import { IMAGES_DIR, MAX_PDF_BYTES, PDF_FILES, readLock } from '../../tools/guide/lock.mjs';
import { GuideError, footerTemplate, pdfFacts, renderGuide } from '../../tools/guide/render.mjs';

const HOSTILE = '*Bắt* _đầu_ `x` [a](b) ~~c~~ <i> & \\* www.a.vn';

const facts = {
  ui: { startStage: 'Bắt đầu bài học', hostile: HOSTILE },
  stage: {}, map: {}, time: {}, weather: {}, fail: {},
  wheel: {}, keyboardOnly: { pad: {}, wheel: {} },
  key: { sensors: ['R'], lookLeft: ['chuột'] },
  pad: { sensors: ['R'], lookLeft: ['X'] },
};

const labelsEn = {
  'ui:startStage': { vi: 'Bắt đầu bài học', en: 'Start lesson' },
  'ui:hostile': { vi: HOSTILE, en: '*Start* _now_' },
  'cap:chuột': { vi: 'chuột', en: 'mouse' },
};

const changelog = [
  { edition: 2, date: '2027-01-05', ticket: 117, vi: 'Thêm <bản đồ>.', en: 'More <maps>.' },
  { edition: 1, date: '2026-12-23', ticket: 3, vi: 'Ấn bản đầu tiên.', en: 'First edition.' },
];

/** Changelogs with a mistake, and what both commands say about it. */
const withRow = (change) => [{ ...changelog[0], ...change }, changelog[1]];
const BROKEN_CHANGELOGS = [
  [withRow({ en: undefined }), 'changelog.json: row 1 (edition 2) has no English text'],
  [withRow({ en: ' ' }), 'changelog.json: row 1 (edition 2) has no English text'],
  [withRow({ vi: '' }), 'changelog.json: row 1 (edition 2) has no Vietnamese text'],
  [withRow({ date: undefined }), 'changelog.json: row 1 (edition 2) has no valid date (YYYY-MM-DD)'],
  [withRow({ date: '05/01/2027' }), 'changelog.json: row 1 (edition 2) has no valid date (YYYY-MM-DD)'],
  [withRow({ date: '2027-02-30' }), 'changelog.json: row 1 (edition 2) has no valid date (YYYY-MM-DD)'],
  [withRow({ date: ['2027-01-05'] }), 'changelog.json: row 1 (edition 2) has no valid date (YYYY-MM-DD)'],
  [withRow({ ticket: '#117' }), 'changelog.json: row 1 (edition 2) has no ticket number'],
  [[changelog[0], { ...changelog[1], edition: undefined }], 'changelog.json: row 2 has no edition number'],
  [[changelog[0], null], 'changelog.json: row 2 has no edition number, no valid date (YYYY-MM-DD), no ticket number, '
    + 'no Vietnamese text, no English text'],
  [[], 'changelog.json has no edition'],
  [{ edition: 1 }, 'changelog.json is not a list'],
  [null, 'changelog.json is not a list'],
];

const chapters = {
  '05-driving-screen.md': '# Màn hình khi lái\n\nMở đầu.\n\n## Cảm biến\n\nNhấn {key:sensors}.',
  '01-welcome.md': '# Chào mừng\n\n## Bạn cần gì\n\n## Bắt đầu\n\nChọn {ui:startStage}.',
};

const render = (change = {}) => renderGuide({ lang: 'vi', chapters, facts, labelsEn, changelog, ...change });
const page = (change) => new JSDOM(render(change)).window.document;
const chapter = (markdown, change) => page({ chapters: { '01-a.md': markdown }, ...change }).querySelector('.chapter');
const texts = (nodes) => [...nodes].map((node) => node.textContent.trim());

describe('renderGuide', () => {
  it('lists the chapters and their sections in the contents, in file order, as working links', () => {
    const document = page();
    const links = [...document.querySelectorAll('.contents a')];
    expect(texts(links)).toEqual([
      '1 Chào mừng', 'Bạn cần gì', 'Bắt đầu', '5 Màn hình khi lái', 'Cảm biến', 'Có gì mới',
    ]);
    const targets = links.map((link) => document.querySelector(link.getAttribute('href')));
    expect(texts(targets)).toEqual(texts(links));
    expect(new Set(targets).size).toBe(links.length);
  });

  it('shows the page each chapter starts on, when it is known', () => {
    const pages = (pageStarts) => texts(page({ pageStarts }).querySelectorAll('.contents .page'));
    expect(pages([3, 9])).toEqual(['3', '9']);
    expect(pages([3, 9, 12])).toEqual(['3', '9', '12']);
    expect(pages(undefined)).toEqual([]);
  });

  it('names the language, the edition and its date', () => {
    expect(render()).toContain('<html lang="vi">');
    expect(render({ lang: 'en' })).toContain('<html lang="en">');
    expect(page().querySelector('.cover').textContent).toContain('Ấn bản 2 · 05/01/2027');
    expect(page({ lang: 'en' }).querySelector('.cover').textContent).toContain('Edition 2 · 5 January 2027');
    expect(footerTemplate({ lang: 'vi', changelog })).toContain('Ấn bản 2 · 05/01/2027');
    expect(footerTemplate({ lang: 'en', changelog })).toContain('Edition 2 · 5 January 2027');
  });

  it.each(BROKEN_CHANGELOGS)('refuses a changelog with a mistake: %j', (broken, message) => {
    for (const lang of ['vi', 'en']) {
      expect(() => render({ lang, changelog: broken })).toThrow(GuideError);
      expect(() => render({ lang, changelog: broken })).toThrow(message);
    }
  });

  it('lists every edition with its ticket', () => {
    const rows = page({ lang: 'en' }).querySelectorAll('.closing tbody tr');
    expect(texts(rows[0].cells)).toEqual(['2', '5 January 2027', 'More <maps>.', '#117']);
    expect(texts(rows[1].cells)).toEqual(['1', '23 December 2026', 'First edition.', '#3']);
  });

  it.each(['vi', 'en'])('credits the artwork (%s)', (lang) => {
    const text = page({ lang }).querySelector('.closing').textContent;
    expect(text).toContain('CC BY-NC 4.0');
    expect(text).toContain('https://github.com/nguyenviettung7691/park-core');
    expect(text).toContain('Park-Core contributors');
    expect(text).toContain('MIT');
  });

  it('prints labels exactly, whatever Markdown they look like', () => {
    const markdown = '# T {ui:hostile}\n\n{ui:hostile} và *{ui:hostile}*\n\n| a | b |\n|---|---|\n| {ui:hostile} | c |';
    const labels = chapter(markdown).querySelectorAll('b.ui');
    expect(texts(labels)).toEqual(Array(4).fill(HOSTILE));
    expect([...labels].every((label) => label.children.length === 0)).toBe(true);
    const english = chapter('# T\n\n{ui:hostile}.', { lang: 'en' }).querySelector('p');
    expect(english.textContent).toBe(`${HOSTILE} (*Start* _now_).`);
  });

  it('shows a picture with its caption, by a path the fingerprint reads', () => {
    const figure = chapter('# T\n\n1. Một\n\n   {shot:menu | Màn *hình* "A" & B}\n\n2. Hai').querySelector('li > figure');
    expect(figure.querySelector('img').getAttribute('src')).toBe('images/menu.jpg');
    expect(figure.querySelector('img').alt).toBe('Màn *hình* "A" & B');
    expect(figure.querySelector('figcaption').textContent).toBe('Màn *hình* "A" & B');
  });

  it('makes the list after a numbered picture its legend, and leaves other lists as steps', () => {
    expect(chapter('# T\n\n{shot:hud-lesson | A}\n\n1. Bước').querySelector('figure.numbered + ol')).not.toBeNull();
    expect(chapter('# T\n\n{shot:menu | A}\n\n1. Bước').querySelector('figure.numbered')).toBeNull();
  });

  it('puts pictures that follow each other side by side, each with its own caption', () => {
    const document = chapter('# T\n\nA\n\n{shot:fog | Một}\n\n{shot:storm | Hai}\n{shot:night | Ba}\n\nB\n\n{shot:menu | Bốn}');
    const rows = document.querySelectorAll('.pictures');
    expect(rows).toHaveLength(1);
    expect([...rows[0].children].map((child) => child.tagName)).toEqual(['FIGURE', 'FIGURE', 'FIGURE']);
    expect(texts(rows[0].querySelectorAll('figcaption'))).toEqual(['Một', 'Hai', 'Ba']);
    expect(document.querySelector('.chapter > figure figcaption').textContent).toBe('Bốn');
  });

  it.each([
    ['in a step', '1. Bước\n\n   {shot:fog | A}\n\n   {shot:storm | B}', 'li > figure'],
    ['with a legend', '{shot:fog | A}\n\n{shot:hud-lesson | B}\n\n1. Bước', '.chapter > figure'],
  ])('leaves pictures %s one below the other', (_, markdown, figures) => {
    const document = chapter(`# T\n\n${markdown}`);
    expect(document.querySelector('.pictures')).toBeNull();
    expect(document.querySelectorAll(figures)).toHaveLength(2);
  });

  it('starts the caption of a map picture with the name of the map', () => {
    const change = { facts: { ...facts, map: { garage: 'Hầm <xe>' } } };
    const figure = chapter('# T\n\n{shot:map-garage | Nền phẳng.}', change).querySelector('figure');
    expect(figure.querySelector('figcaption').innerHTML).toBe('<b class="ui">Hầm &lt;xe&gt;</b>. Nền phẳng.');
    expect(figure.querySelector('img').alt).toBe('Hầm <xe>. Nền phẳng.');
  });

  it('labels a quote as a tip', () => {
    expect(texts(chapter('# T\n\n> Nhấn {key:sensors}.').querySelectorAll('.tip p'))).toEqual(['Mẹo', 'Nhấn R.']);
    expect(chapter('# T\n\n> Press it.', { lang: 'en' }).querySelector('.tip p').textContent).toBe('Tip');
  });

  it('links to other chapters, and leaves an unnumbered chapter without a number', () => {
    const document = page({
      chapters: { '01-a.md': '# A\n\nXem [thẻ](control-card.md) và [mã](https://example.com/).', 'control-card.md': '# Thẻ' },
    });
    const [inside, outside] = document.querySelectorAll('.chapter p a');
    expect(document.querySelector(inside.getAttribute('href')).textContent).toBe('Thẻ');
    expect(outside.href).toBe('https://example.com/');
  });

  it.each([
    ['# T\n\n{ui:startStge}', /^vi\/01-a\.md: line 3: \{ui:startStge\}: unknown id$/],
    ['# T\n\n`{ui:startStage}`', /^vi\/01-a\.md: line 3: \{ui:startStage\} cannot be used here/],
    ['# T\n\nXem {shot:menu | A} này', /line 3: \{shot:menu\} cannot be used here/],
    ['# T\n\n{shot:menu}', /line 3: \{shot:menu\}: a picture needs a caption/],
    ['Không tiêu đề', /one "# " title/],
    ['# A\n\n# B', /one "# " title/],
    ['# A\n\n[x](02-b.md)', /02-b\.md/],
    ['# A\n\n![x](images/x.jpg)', /\{shot:/],
  ])('refuses to print a chapter with a mistake: %j', (markdown, message) => {
    expect(() => chapter(markdown)).toThrow(GuideError);
    expect(() => chapter(markdown)).toThrow(message);
  });

  it('refuses two chapters with one link id, naming both places', () => {
    const change = { chapters: { '01-a.md': '# Một', '02-a.md': '\n# Hai' } };
    expect(() => render(change)).toThrow(GuideError);
    expect(() => render(change))
      .toThrow('vi/02-a.md: line 2: the link id "a" is already used by vi/01-a.md: line 1');
  });

  it('refuses a chapter named like a section, and like the closing pages', () => {
    expect(() => render({ chapters: { '01-a.md': '# Một\n\n## Mục', '02-a-1.md': '# Hai' } }))
      .toThrow('vi/02-a-1.md: line 1: the link id "a-1" is already used by vi/01-a.md: line 3');
    expect(() => render({ chapters: { '01-news.md': '# Một' } }))
      .toThrow('vi/01-news.md: line 1: the link id "news" is already used by the "Có gì mới" pages');
  });

  it('gives the same page for Windows line endings', () => {
    const windows = Object.fromEntries(Object.entries(chapters)
      .map(([name, text]) => [name, text.replaceAll('\n', '\r\n')]));
    expect(render({ chapters: windows })).toBe(render());
  });
});

const pdf = (body) => Buffer.from(`%PDF-1.4\n\xff\xfe${body}`, 'latin1');
const INTER = '<</Type /Font /Subtype /Type0 /BaseFont /AAAAAA+Inter-Regular /ToUnicode 4 0 R>>';

describe('pdfFacts', () => {
  it('reads the pages, outline and fonts', () => {
    expect(pdfFacts(pdf(`<</Type /Catalog /Outlines 9 0 R>><</Type /Pages /Count 2>>
      <</Type /Page\n/Parent 1 0 R>><</Type /Page>>${INTER}${INTER}
      <</Type /FontDescriptor /FontName /BAAAAA+SegoeUIEmoji>>`))).toEqual({
      pages: 2, outline: true, unicode: true, fonts: ['Inter-Regular', 'SegoeUIEmoji'],
    });
    expect(pdfFacts(pdf('<</Type /Page>>'))).toEqual({ pages: 1, outline: false, unicode: false, fonts: [] });
  });
});

describe('pdfProblems', () => {
  const good = { pages: 2, outline: true, unicode: true, fonts: ['Inter-Regular', 'PlusJakartaSans-Bold', 'JetBrainsMono-Medium', 'ArialMT'] };

  it('accepts the guide fonts and the footer font', () => {
    expect(pdfProblems(good, MAX_PDF_BYTES)).toEqual([]);
  });

  it.each([
    [{}, MAX_PDF_BYTES + 1, /limit/],
    [{ outline: false }, 1, /bookmarks/],
    [{ unicode: false }, 1, /ToUnicode/],
    [{ fonts: ['Inter-Regular', 'SegoeUISymbol'] }, 1, /SegoeUISymbol/],
  ])('refuses %j at %i bytes', (change, size, message) => {
    expect(pdfProblems({ ...good, ...change }, size)).toEqual([expect.stringMatching(message)]);
  });
});

const folders = [];
afterEach(() => {
  for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
});

const guide = {
  'src/messages.ts': 'one',
  'docs/guide/guide.css': 'css',
  'docs/guide/changelog.json': JSON.stringify(changelog),
  'docs/guide/labels-en.json': JSON.stringify(labelsEn),
  'docs/guide/vi/01-a.md': '# Một\n\n{ui:startStage}\n\n{shot:menu | Menu}',
  'docs/guide/en/01-a.md': '# One\n\n{ui:startStage}\n\n{shot:menu | Menu}',
};

/** A small guide on disk, built with a stand-in for the browser that records its work. */
function project() {
  const root = mkdtempSync(join(tmpdir(), 'guide-build-'));
  folders.push(root);
  const put = (path, content) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  for (const [path, content] of Object.entries(guide)) put(path, content);
  const shots = [{ id: 'menu', group: 'ui', state: 'menu', width: 1280 }];
  const work = [];
  const studio = {
    look: 'dark',
    takePictures: async (wanted) => {
      work.push(...wanted.map(({ id }) => id));
      return wanted.map(({ id }) => [id, Buffer.from(`${studio.look} ${work.length}`)]);
    },
    sameLook: async (a, b) => `${a}`.split(' ')[0] === `${b}`.split(' ')[0],
    print: async ({ lang }) => {
      work.push(lang);
      return { pdf: Buffer.from(`pdf ${work.length}`), pages: 1 };
    },
  };
  const run = async (options = {}) => {
    work.length = 0;
    const log = [];
    await build({ root, facts, shots, studio, log: (line) => log.push(line), ...options });
    return { work: [...work], log };
  };
  const read = (path) => readFileSync(join(root, path), 'utf8');
  return { root, put, run, read, studio, work };
}

const MENU = `${IMAGES_DIR}/menu.jpg`;
const LOCK = 'docs/guide/guide.lock.json';

describe('build', () => {
  it('makes everything once, then touches no file while nothing changes', async () => {
    const { root, run } = project();
    expect((await run()).work).toEqual(['menu', 'vi', 'en']);
    const files = [MENU, LOCK, ...Object.values(PDF_FILES)];
    const times = () => files.map((path) => statSync(join(root, path)).mtimeMs);
    const before = times();
    expect((await run()).work).toEqual([]);
    expect(times()).toEqual(before);
    expect((await run({ all: true })).work).toEqual(['menu', 'vi', 'en']);
  });

  it('prints only the language whose text changed', async () => {
    const { run, put } = project();
    await run();
    put('docs/guide/en/01-a.md', `${guide['docs/guide/en/01-a.md']}\n\nMore.`);
    expect((await run()).work).toEqual(['en']);
  });

  it('keeps the old picture when the new one looks the same, and replaces it when not', async () => {
    const { run, put, read, studio } = project();
    await run();
    const first = read(MENU);
    const lock = read(LOCK);
    put('src/messages.ts', 'two');
    expect((await run()).work).toEqual(['menu']);
    expect(read(MENU)).toBe(first);
    expect(read(LOCK)).not.toBe(lock);
    put('src/messages.ts', 'three');
    studio.look = 'light';
    expect((await run()).work).toEqual(['menu', 'vi', 'en']);
    expect(read(MENU)).toMatch(/^light/);
  });

  it('remakes a file that is missing or not the one it made', async () => {
    const { root, run, put, read } = project();
    await run();
    const picture = read(MENU);
    rmSync(join(root, MENU));
    expect((await run()).work).toEqual(['menu']);
    put(PDF_FILES.en, 'conflict');
    expect((await run()).work).toEqual(['en']);
    // It looks the same, but it is not the picture the lock names.
    put(MENU, 'dark edited by hand');
    expect((await run()).work).toEqual(['menu']);
    expect(read(MENU)).toBe(picture);
    rmSync(join(root, LOCK));
    expect((await run()).work).toEqual(['menu', 'vi', 'en']);
  });

  it('rebuilds from a lock left with conflict markers', async () => {
    const { root, run, put } = project();
    put(LOCK, '<<<<<<< HEAD\n{}');
    const { work, log } = await run();
    expect(work).toEqual(['menu', 'vi', 'en']);
    expect(log.join('\n')).toMatch(/guide\.lock\.json is not valid JSON/);
    expect(readLock(root).pdfs.vi).toBeDefined();
  });

  it.each(['takePictures', 'print'])('stops when %s fails, and leaves the lock and PDFs as they were', async (step) => {
    const { root, run, put, read, studio } = project();
    await run();
    const before = [LOCK, PDF_FILES.vi, PDF_FILES.en].map(read);
    put('src/messages.ts', 'two');
    put('docs/guide/vi/01-a.md', '# Hai');
    studio[step] = async () => { throw new GuideError('no luck'); };
    await expect(run()).rejects.toThrow('no luck');
    expect([LOCK, PDF_FILES.vi, PDF_FILES.en].map(read)).toEqual(before);
    expect(existsSync(join(root, MENU))).toBe(true);
  });

  it('stops before any work on a mistake in the text, listing all of them', async () => {
    const { run, put, work } = project();
    put('docs/guide/vi/01-a.md', '# Một\n\n{ui:startStge} {key:nope} {shot:none | A}');
    await expect(run()).rejects.toThrow(/startStge[^]*key:nope[^]*shot:none/);
    put('docs/guide/vi/01-a.md', '# Một');
    put('docs/guide/labels-en.json', '{');
    await expect(run()).rejects.toThrow(/labels-en\.json is not valid JSON/);
    expect(work).toEqual([]);
  });

  it.each(BROKEN_CHANGELOGS)('stops before any work on a mistake in the changelog: %j', async (broken, message) => {
    const { run, put, work } = project();
    put('docs/guide/changelog.json', JSON.stringify(broken));
    await expect(run()).rejects.toThrow(GuideError);
    await expect(run()).rejects.toThrow(message);
    expect(work).toEqual([]);
  });

  it('only warns about gaps in the text', async () => {
    const { log } = await project().run();
    expect(log.join('\n')).toMatch(/warning: vi: no chapter mentions \{key:sensors\}/);
  });
});

describe('check', () => {
  const pdfProblemsOf = (root) => check(root, facts).files.filter((problem) => problem.includes('.pdf'));

  it('finds a PDF older than a chapter, a label or the changelog', async () => {
    const { root, run, put } = project();
    await run();
    expect(pdfProblemsOf(root)).toEqual([]);
    put('docs/guide/en/01-a.md', '# Two');
    expect(pdfProblemsOf(root)).toEqual([`${PDF_FILES.en} is older than its sources`]);
    put('docs/guide/changelog.json', JSON.stringify(changelog.slice(1)));
    expect(pdfProblemsOf(root)).toHaveLength(2);
    put('docs/guide/changelog.json', guide['docs/guide/changelog.json']);
    put('docs/guide/en/01-a.md', guide['docs/guide/en/01-a.md']);
    put('docs/guide/labels-en.json', JSON.stringify({ ...labelsEn, 'ui:startStage': { vi: 'Bắt đầu bài học', en: 'Go' } }));
    expect(pdfProblemsOf(root)).toEqual([`${PDF_FILES.en} is older than its sources`]);
  });

  it('lists a page that cannot be rendered once, as an ordinary problem',  () => {
    const { root, put } = project();
    put('docs/guide/vi/01-a.md', '# Một\n\n{ui:startStge}');
    const { text } = check(root, facts);
    expect(text.filter((problem) => problem.includes('startStge'))).toEqual(['vi/01-a.md: line 3: {ui:startStge}: unknown id']);
    put('docs/guide/vi/01-a.md', '# Một\n\n`{ui:startStage}`');
    expect(check(root, facts).text).toContainEqual(expect.stringContaining('cannot be used here'));
    put('docs/guide/changelog.json', '{');
    expect(check(root, facts).text).toContainEqual(expect.stringContaining('changelog.json is not valid JSON'));
  });

  it.each(BROKEN_CHANGELOGS)('lists a mistake in the changelog once, beside the other problems: %j', (broken, message) => {
    const { root, put } = project();
    put('docs/guide/changelog.json', JSON.stringify(broken));
    const { text } = check(root, facts);
    expect(text.filter((problem) => problem.includes('changelog.json'))).toEqual([message]);
    expect(text).toContain('vi: no chapter mentions {key:sensors}, {key:lookLeft}; add each token to a chapter in docs/guide/vi');
  });
});

describe('run', () => {
  const loadFacts = async () => facts;

  it.each(['docs/guide/labels-en.json', LOCK])('never fails with --warn, even when %s holds null', async (path) => {
    const { root, put } = project();
    put(path, 'null');
    const listed = `${path} is not valid JSON: it does not hold a JSON object`;
    const warned = await run(root, { warn: true, loadFacts });
    expect(warned.lines).toContain(`::warning::${listed}`);
    expect(warned.code).toBe(0);
    const failed = await run(root, { warn: false, loadFacts });
    expect(failed.lines).toContain(listed);
    expect(failed.code).toBe(1);
  });

  it('keeps an error of several lines in one warning', async () => {
    const { root } = project();
    const broken = async () => { throw new Error('50% of\r\nthe facts'); };
    expect(await run(root, { warn: true, loadFacts: broken })).toEqual({
      lines: ['::warning::guide:check could not finish: Error: 50%25 of%0D%0Athe facts'], code: 0,
    });
  });
});
