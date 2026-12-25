/* Turns the user guide's Markdown into one HTML document per language, ready to print (#3). */
import { readFileSync } from 'node:fs';
import { Marked } from 'marked';
import { SHOTS } from './shots.mjs';
import { expandTokens, findTokens } from './tokens.mjs';

/** @typedef {import('./app-facts.mjs').AppFacts} AppFacts */
/** @typedef {import('./tokens.mjs').LabelsEn} LabelsEn */
/** @typedef {'vi' | 'en'} Lang */
/** @typedef {{ edition: number, date: string, ticket: number, vi: string, en: string }} Edition Newest first. */

/** A mistake in the guide's own files, for its author to fix. */
export class GuideError extends Error {}

const REPOSITORY = 'https://github.com/nguyenviettung7691/park-core';
const LICENCE = 'https://creativecommons.org/licenses/by-nc/4.0/';
const MARK = readFileSync(new URL('../../public/park-core-mark.svg', import.meta.url), 'utf8');

const TEXT = {
  vi: {
    title: 'Hướng dẫn sử dụng', subtitle: 'Mô phỏng đỗ xe 3D trên trình duyệt',
    edition: 'Ấn bản', date: 'Ngày', change: 'Thay đổi', ticket: 'Phiếu',
    contents: 'Mục lục', tip: 'Mẹo', news: 'Có gì mới', licence: 'Giấy phép và ghi công',
    guide: 'Phần chữ của tài liệu này dùng giấy phép MIT.',
    artwork: `Mô hình 3D trong các ảnh chụp màn hình dùng giấy phép <a href="${LICENCE}">Creative Commons Ghi công – Phi thương mại 4.0 Quốc tế (CC BY-NC 4.0)</a>. Bạn được chia sẻ và chỉnh sửa cho mục đích phi thương mại, với điều kiện ghi công, kèm liên kết tới giấy phép và nêu rõ những gì đã thay đổi.`,
  },
  en: {
    title: 'User guide', subtitle: 'A 3D parking simulator in your browser',
    edition: 'Edition', date: 'Date', change: 'Change', ticket: 'Ticket',
    contents: 'Contents', tip: 'Tip', news: 'What’s new', licence: 'Licence and attribution',
    guide: 'The text of this guide is under the MIT licence.',
    artwork: `The 3D artwork in the screenshots is under the <a href="${LICENCE}">Creative Commons Attribution-NonCommercial 4.0 International licence (CC BY-NC 4.0)</a>. You may share and adapt it for noncommercial purposes if you credit it, link to the licence and say what you changed.`,
  },
};

const escapeHtml = (text) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

function formatDate(date, lang) {
  if (lang === 'vi') return date.split('-').reverse().join('/');
  return new Intl.DateTimeFormat('en-GB', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(date));
}

const isNumber = (value) => Number.isInteger(value) && value > 0;
const isNumbered = (shot) => Boolean(SHOTS.find(({ id }) => id === shot)?.markers);
const isText = (value) => typeof value === 'string' && value.trim() !== '';
/** `2027-02-30` parses too, as 2 March: only a real date comes back unchanged. */
function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** Throws unless every row is complete: a new one is typed by hand with each guide update. */
function checkChangelog(changelog) {
  if (!Array.isArray(changelog)) throw new GuideError('changelog.json is not a list');
  if (changelog.length === 0) throw new GuideError('changelog.json has no edition');
  const problems = changelog.flatMap((row, index) => {
    const { edition, date, ticket, vi, en } = row ?? {};
    const missing = [
      ...(isNumber(edition) ? [] : ['no edition number']),
      ...(isDate(date) ? [] : ['no valid date (YYYY-MM-DD)']),
      ...(isNumber(ticket) ? [] : ['no ticket number']),
      ...(isText(vi) ? [] : ['no Vietnamese text']),
      ...(isText(en) ? [] : ['no English text']),
    ];
    const name = `row ${index + 1}${isNumber(edition) ? ` (edition ${edition})` : ''}`;
    return missing.length > 0 ? [`changelog.json: ${name} has ${missing.join(', ')}`] : [];
  });
  if (problems.length > 0) throw new GuideError(problems.join('\n'));
}

/** The edition and date the cover and footer show: those of the newest row. */
function editionLine(lang, changelog) {
  const { edition, date } = changelog[0];
  return `${TEXT[lang].edition} ${edition} · ${formatDate(date, lang)}`;
}

/** `05-driving-screen.md` is chapter 5; a name without a number, such as `control-card.md`, has none. */
function chapterName(file) {
  const [, number, id] = /^(?:(\d+)-)?(.+)\.md$/.exec(file);
  return { id, number: number && Number(number) };
}

/**
 * One chapter's HTML, the titles the contents list needs, and where its link ids are.
 * @returns {{ file: string, id: string, number?: number, title: string,
 *   sections: { id: string, title: string }[], anchors: { id: string, line: number }[], html: string }}
 */
function renderChapter(file, chapters, { lang, facts, labelsEn }) {
  const { id, number } = chapterName(file);
  const markdown = chapters[file].replaceAll('\r\n', '\n');
  const fail = (problem) => { throw new GuideError(`${lang}/${file}: ${problem}`); };

  const figure = (shot, caption) => {
    if (!caption) throw new Error('a picture needs a caption');
    // The list after a picture with numbered markers is its legend: see guide.css.
    const numbered = isNumbered(shot) ? ' class="numbered"' : '';
    // A caption cannot hold a token, so the picture of a map puts the map's name before it.
    const map = /^map-(.+)$/.exec(shot)?.[1];
    const named = map && Object.hasOwn(facts.map, map);
    const alt = named ? `${escapeHtml(facts.map[map])}. ${caption}` : caption;
    const text = named ? `${expand(`{map:${map}}`)}. ${caption}` : caption;
    return `<figure${numbered}><img src="images/${shot}.jpg" alt="${alt}"><figcaption>${text}</figcaption></figure>`;
  };
  const expand = (text) => expandTokens(text, { facts, lang, labelsEn, figure });
  try {
    // Every mistake is reported here, with its line; the pieces are expanded again below.
    expand(markdown);
  } catch (error) {
    fail(error.message);
  }

  /*
   * Tokens are expanded where Markdown is read as text, not before it: a label's own "*" or "_"
   * then never reaches the Markdown parser.
   */
  const printed = [];
  const token = (name, level, pattern, start) => ({
    name,
    level,
    start: (source) => source.match(start)?.index,
    tokenizer(source) {
      const match = pattern.exec(source);
      return match ? { type: name, raw: match[0], text: match[1] } : undefined;
    },
    renderer({ text }) {
      const [{ kind, id: name }] = findTokens(text);
      printed.push(`{${kind}:${name}}`);
      return expand(text);
    },
  });

  const titles = [];
  const sections = [];
  const anchors = [];
  let cursor = 0;
  /** Records a heading's link id and line; headings are rendered in the order they are written. */
  const anchor = (link, raw) => {
    const at = markdown.indexOf(raw.split('\n')[0], cursor);
    cursor = at + 1;
    anchors.push({ id: link, line: markdown.slice(0, at).split('\n').length });
  };
  const PICTURE = / {0,3}(\{[ \t]*shot:[^{}\n]*\})[ \t]*(?:\n+|$)/;
  /** Pictures that follow each other outside a step are printed side by side, unless one has a legend. */
  const pictures = {
    name: 'pictures',
    level: 'block',
    tokenizer(source) {
      const raw = this.lexer.state.top && new RegExp(`^(?:${PICTURE.source}){2,}`).exec(source)?.[0];
      if (!raw || findTokens(raw).some(({ id: shot }) => isNumbered(shot))) return undefined;
      const tokens = [...raw.matchAll(new RegExp(PICTURE, 'g'))].map(([own, text]) => ({ type: 'picture', raw: own, text }));
      return { type: 'pictures', raw, tokens };
    },
    renderer({ tokens }) {
      return `<div class="pictures">${this.parser.parse(tokens)}</div>\n`;
    },
  };
  const marked = new Marked({
    extensions: [
      token('picture', 'block', new RegExp(`^${PICTURE.source}`), /^ {0,3}\{[ \t]*shot:/m),
      pictures, // marked tries the last extension first
      token('label', 'inline', /^(\{[ \t]*(?!shot:)[A-Za-z]+:[^{}\n]*\})/, /\{[ \t]*[A-Za-z]+:/),
    ],
    renderer: {
      heading({ tokens, depth, raw }) {
        const title = this.parser.parseInline(tokens);
        if (depth === 1) {
          titles.push(title);
          anchor(id, raw);
          return `<h1 id="${id}">${number ? `<span class="number">${number}</span> ` : ''}${title}</h1>\n`;
        }
        if (depth > 2) return `<h${depth}>${title}</h${depth}>\n`;
        sections.push({ id: `${id}-${sections.length + 1}`, title });
        anchor(sections.at(-1).id, raw);
        return `<h2 id="${sections.at(-1).id}">${title}</h2>\n`;
      },
      blockquote({ tokens }) {
        return `<aside class="tip"><p class="tip-label">${TEXT[lang].tip}</p>${this.parser.parse(tokens)}</aside>\n`;
      },
      link({ href, tokens }) {
        if (!Object.hasOwn(chapters, href) && !href.startsWith('https://')) {
          fail(`the link to ${href} is neither a chapter nor an https address`);
        }
        const target = Object.hasOwn(chapters, href) ? `#${chapterName(href).id}` : escapeHtml(href);
        return `<a href="${target}">${this.parser.parseInline(tokens)}</a>`;
      },
      image: () => fail('show pictures with {shot:id | caption}'),
    },
  });
  const html = marked.parser(marked.lexer(markdown));

  if (titles.length !== 1 || !html.startsWith('<h1')) fail('a chapter starts with its one "# " title');
  const lost = findTokens(markdown).find(({ kind, id: name }, index) => printed[index] !== `{${kind}:${name}}`);
  if (lost) {
    fail(`line ${lost.line}: {${lost.kind}:${lost.id}} cannot be used here: a picture needs its own line, `
      + 'and code or HTML blocks take no names');
  }
  return { file, id, number, title: titles[0], sections, anchors, html };
}

/** Throws unless every link id leads to one place only. */
function checkLinkIds(lang, pages) {
  const places = new Map([['news', `the "${TEXT[lang].news}" pages`]]);
  const problems = [];
  for (const { file, anchors } of pages) {
    for (const { id, line } of anchors) {
      const here = `${lang}/${file}: line ${line}`;
      if (places.has(id)) problems.push(`${here}: the link id "${id}" is already used by ${places.get(id)}`);
      else places.set(id, here);
    }
  }
  if (problems.length > 0) throw new GuideError(problems.join('\n'));
}

/* The cover's drawing: a car reversing into the free space between two others, seen from above. */
const CAR = `<symbol id="car" viewBox="0 0 30 60" overflow="visible">
<path d="M1 21l-3 2v3l3-1zM29 21l3 2v3l-3-1z"/><rect width="30" height="60" rx="8"/>
<path class="glass" d="M4 19q11-6 22 0l-2 8H6zM6 45h18l1.5 6q-10.5 4-21 0z"/>
<path class="lamp" d="M3 4q2-3 6-3v2q-3 0-6 3zM27 4q-2-3-6-3v2q3 0 6 3z"/></symbol>`;
const DRAWING = `<svg viewBox="0 0 210 150" aria-hidden="true">${CAR}
<rect class="space" x="82" y="0" width="46" height="72"/>
<path class="line" d="M36 0v72M82 0v72M128 0v72M174 0v72"/>
<use class="parked" href="#car" width="30" height="60" transform="translate(74 66) rotate(180)"/>
<use class="parked" href="#car" width="30" height="60" transform="translate(166 66) rotate(180)"/>
<path class="path" d="M148 101C120 97 105 88 105 48"/><path class="arrow" d="M105 36l-5 11h10z"/>
<use class="moving" href="#car" width="30" height="60" transform="translate(196 84) rotate(76)"/></svg>`;

const cover = (lang, changelog) => `<section class="cover">
<div class="cover-text"><div class="brand">${MARK}<span>Park-Core</span></div>
<p class="cover-title">${TEXT[lang].title}</p><p class="cover-subtitle">${TEXT[lang].subtitle}</p>
<p class="cover-edition">${editionLine(lang, changelog)}</p></div>
${DRAWING}
</section>`;

function contents(lang, chapters, pageStarts) {
  const row = ({ id, number, title, sections }, index) => {
    const start = pageStarts?.[index];
    const links = sections.map((section) => `<a href="#${section.id}">${section.title}</a>`).join(' · ');
    return `<li><a class="entry" href="#${id}">`
      + `<span class="number">${number ?? ''}</span> <span class="title">${title}</span></a>`
      + `${start === undefined ? '' : `<span class="page">${start}</span>`}`
      + `${links && `<p>${links}</p>`}</li>`;
  };
  const rows = [...chapters, { id: 'news', title: TEXT[lang].news, sections: [] }].map(row);
  return `<section class="contents"><h1>${TEXT[lang].contents}</h1>\n<ol>\n${rows.join('\n')}\n</ol></section>`;
}

function closing(lang, changelog) {
  const text = TEXT[lang];
  const rows = changelog.map((row) => `<tr><td>${row.edition}</td><td>${formatDate(row.date, lang)}</td>`
    + `<td>${escapeHtml(row[lang])}</td><td><a href="${REPOSITORY}/issues/${row.ticket}">#${row.ticket}</a></td></tr>`);
  return `<section class="closing"><h1 id="news">${text.news}</h1>
<table><thead><tr><th>${text.edition}</th><th>${text.date}</th><th>${text.change}</th><th>${text.ticket}</th></tr></thead>
<tbody>${rows.join('\n')}</tbody></table>
<div class="licence"><h2>${text.licence}</h2><p>${text.guide}</p><p>${text.artwork}</p>
<p lang="en">Attribution: Park-Core contributors, Park-Core Phase 8 original artwork.<br>
Source: <a href="${REPOSITORY}">${REPOSITORY}</a></p></div></section>`;
}

/**
 * The whole guide in one language. Each `main > section` starts on a new page: the cover, the
 * contents, one per chapter, and the closing pages. Throws a `GuideError` on a mistake in the text or
 * the changelog.
 * @param {{ lang: Lang, chapters: Record<string, string>, facts: AppFacts, labelsEn: LabelsEn,
 *   changelog: Edition[], pageStarts?: number[] }} guide
 *   `chapters` are file names and their Markdown. `pageStarts` are the first pages of the chapters
 *   and then of "What's new"; without them the contents show no page numbers.
 * @returns {string}
 */
export function renderGuide({ lang, chapters, facts, labelsEn, changelog, pageStarts }) {
  checkChangelog(changelog);
  const pages = Object.keys(chapters).sort().map((file) => renderChapter(file, chapters, { lang, facts, labelsEn }));
  checkLinkIds(lang, pages);
  return `<!doctype html>
<html lang="${lang}">
<head><meta charset="utf-8"><title>Park-Core – ${TEXT[lang].title}</title><link rel="stylesheet" href="guide.css"></head>
<body><main>
${cover(lang, changelog)}
${contents(lang, pages, pageStarts)}
${pages.map(({ html }) => `<section class="chapter">${html}</section>`).join('\n')}
${closing(lang, changelog)}
</main></body>
</html>
`;
}

/** How every page is printed, the parts that are only counted too. */
export const PAGE_SETTINGS = Object.freeze({ format: 'A4', printBackground: true, preferCSSPageSize: true });

/**
 * How a finished PDF is printed. A PDF's fingerprint covers all of it.
 * @param {{ lang: Lang, changelog: Edition[] }} guide
 */
export function printSettings({ lang, changelog }) {
  return {
    ...PAGE_SETTINGS, outline: true, tagged: true, displayHeaderFooter: true, headerTemplate: '<span></span>',
    footerTemplate: footerTemplate({ lang, changelog }),
  };
}

/**
 * The footer Chromium prints on every page. It cannot use the guide's fonts. Its colour is the
 * cover's own, which hides it there.
 * @param {{ lang: Lang, changelog: Edition[] }} guide
 */
export function footerTemplate({ lang, changelog }) {
  return `<div style="font:8.5pt Arial,'Liberation Sans';color:#7c3aed;-webkit-print-color-adjust:exact;width:100%;`
    + `margin:0 20mm;display:flex;justify-content:space-between">`
    + `<span>${editionLine(lang, changelog)}</span><span class="pageNumber"></span></div>`;
}

const matches = (text, pattern) => [...text.matchAll(pattern)].map(([, value]) => value);

/**
 * What a PDF made by Chromium holds. Its dictionaries are plain text; only the streams are packed.
 * A PDF that `packPdf` has packed cannot be read this way.
 * @param {Uint8Array} bytes
 * @returns {{ pages: number, outline: boolean, unicode: boolean, fonts: string[] }}
 *   `unicode`: its text can be searched and copied.
 */
export function pdfFacts(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  return {
    pages: matches(text, /(\/Type\s*\/Page)\b/g).length,
    outline: /\/Outlines\b/.test(text),
    unicode: /\/ToUnicode\b/.test(text),
    // Picture fonts, such as emoji, have only a /FontName.
    fonts: [...new Set(matches(text, /\/(?:BaseFont|FontName)\s*\/(?:[A-Z]{6}\+)?([^\s/<>[\]()]+)/g))].sort(),
  };
}
