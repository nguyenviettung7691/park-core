#!/usr/bin/env node
// Turns the repository's documents into the files of its GitHub wiki: the README becomes Home and
// docs/ keeps its folders (#6). Usage: node tools/wiki-pages.mjs <empty folder, or one with only .git>
// The wiki workflow (.github/workflows/wiki.yml) runs it on main.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HOME = 'README.md';
/** Folders under this one hold dated records; the sidebar folds them away. */
const RECORDS = 'docs/superpowers/';
/** The user guide's chapters, whose `{kind:id}` tokens are filled in from the app. */
const CHAPTER = /^docs\/guide\/(vi|en)\/[^/]+\.md$/;
/** GitHub's forbidden characters for page names, and the leading `_` of its sidebar and footer. */
const BAD_NAME = /^_|[\\/:*?"<>|]/;
/** A fenced block, or inline code that does not run past its paragraph. */
const CODE = /^([ \t>]*)(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?\n)??[ \t>]*\2[`~]*[ \t]*$|(?<!`)(`+)(?!`)(?:(?!\n[ \t]*\n)[\s\S])*?(?<!`)\3(?!`)/gm;
const LINK = /\]\(([^()\s<>]+)\)/g;
/** Link forms that would be copied without being converted. */
const UNSUPPORTED = [
  /\]\((?![^()\s<>]+\))[^)\n]*\)?/g,
  /^ {0,3}\[[^\]\n]+\]: (?!https?:)\S+/gm,
  /<(?:img|a)\s[^>]*?(?:src|href)="(?!https?:)[^"]*"/g,
];

/** Applies `change` to the text outside code. */
function outsideCode(text, change) {
  let out = '', at = 0;
  for (const match of text.matchAll(CODE)) {
    out += change(text.slice(at, match.index)) + match[0];
    at = match.index + match[0].length;
  }
  return out + change(text.slice(at));
}

/** The addresses GitHub gives a document's headings. */
function anchors(text) {
  const seen = new Map();
  const fenced = /^([ \t>]*)(`{3,}|~{3,})[^\n]*\n(?:[\s\S]*?\n)??[ \t>]*\2[`~]*[ \t]*$/gm;
  return new Set([...text.replace(fenced, '').matchAll(/^#{1,6} +(.+)$/gm)].map(([, title]) => {
    const slug = title.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<\/?(?:b|kbd)\b[^>]*>/g, '').trim().toLowerCase()
      .replace(/[^\p{L}\p{N}\p{M}_\- ]/gu, '').replace(/ /g, '-');
    const count = seen.get(slug) ?? 0;
    seen.set(slug, count + 1);
    return count ? `${slug}-${count}` : slug;
  }));
}

/**
 * @param {{ files: string[], read: (path: string) => string, repo: string }} input `files` are the
 *   repository's paths, `repo` is `owner/name`.
 * @returns `pages` maps each wiki path to its text, `copies` are files to copy unchanged, and
 *   `problems` lists what would not work in the wiki.
 */
export function buildWiki({ files, read, repo }) {
  const github = `https://github.com/${repo}`;
  const known = new Set(files);
  const documents = files.filter((path) => path === HOME || (path.startsWith('docs/') && path.endsWith('.md'))).sort();
  const copies = files.filter((path) => path.startsWith('docs/') && !path.endsWith('.md'));
  const problems = [];
  const text = (path) => read(path).replace(/\r\n/g, '\n');
  const baseName = (path) => path === HOME ? 'Home' : posix.basename(path, '.md');
  const sharing = Map.groupBy(documents, (path) => baseName(path).toLowerCase());
  /** The wiki's address has no folder, so pages that share a file name get their folder's name too. */
  const name = (path) => path !== HOME && sharing.get(baseName(path).toLowerCase()).length > 1
    ? `${baseName(path)}-${posix.basename(posix.dirname(path))}` : baseName(path);
  const page = (path) => `${github}/wiki/${encodeURIComponent(name(path))}`;
  const original = (path) => `${github}/blob/main/${encodeURI(path)}`;

  const taken = new Map([[name(HOME).toLowerCase(), HOME]]);
  for (const path of documents) {
    const key = name(path).toLowerCase();
    if (BAD_NAME.test(name(path))) problems.push(`${path}: a wiki page cannot have this name`);
    else if ((taken.get(key) ?? path) !== path) {
      problems.push(`${path}: the wiki would show it at the same address as ${taken.get(key)}`);
    } else taken.set(key, path);
  }

  /** The address `link` in document `from` has in the wiki. */
  function address(from, link) {
    if (/^[a-z][a-z\d+.-]*:/i.test(link)) return link;
    const [path, heading] = decodeURIComponent(link).split('#');
    const target = path ? posix.join(posix.dirname(from), path).replace(/\/$/, '') : from;
    const isFolder = files.some((file) => file.startsWith(`${target}/`));
    if (!known.has(target) && !isFolder) {
      problems.push(`${from}: no such file: ${link}`);
      return link;
    }
    if (heading !== undefined && target.endsWith('.md') && !anchors(text(target)).has(heading)) {
      problems.push(`${from}: no such heading: ${link}`);
    }
    if (!path) return link;
    const hash = link.includes('#') ? link.slice(link.indexOf('#')) : '';
    if (isFolder) return `${github}/tree/main/${encodeURI(target)}`;
    if (documents.includes(target)) return page(target) + hash;
    if (copies.includes(target) && /\.(png|jpe?g|gif|svg)$/i.test(target)) {
      return `https://raw.githubusercontent.com/wiki/${repo}/${encodeURI(target)}`;
    }
    return original(target) + hash;
  }

  const pages = new Map();
  for (const path of documents) {
    const body = outsideCode(text(path), (part) => {
      for (const form of UNSUPPORTED) for (const [found] of part.matchAll(form)) {
        problems.push(`${path}: write this link as [text](path): ${found}`);
      }
      return part.replace(LINK, (_, link) => `](${address(path, link)})`);
    });
    pages.set(path === HOME ? 'Home.md' : posix.join(posix.dirname(path), `${name(path)}.md`), `${body.trimEnd()}\n\n---\n\n` +
      `*This page is a copy of [${path}](${original(path)}). Edits made in the wiki are overwritten; ` +
      'change the original instead.*\n');
  }

  const folders = Map.groupBy(documents.filter((path) => path !== HOME), (path) => posix.dirname(path));
  const sections = [...folders].sort(([a], [b]) => a < b ? -1 : 1).map(([folder, paths]) => {
    const list = paths.map((path) => `- [${baseName(path)}](${page(path)})`).join('\n');
    return `${folder}/`.startsWith(RECORDS)
      ? `<details>\n<summary><b>${folder}</b></summary>\n\n${list}\n\n</details>` : `**${folder}**\n\n${list}`;
  });
  pages.set('_Sidebar.md', [`**[Home](${page(HOME)})**`, ...sections].join('\n\n') + '\n');
  return { pages, copies, problems };
}

/**
 * Reads the repository's files as the wiki shows them: in a chapter of the user guide, the names,
 * keys and pictures that its tokens stand for are filled in.
 * @param {string} root
 * @returns {Promise<(path: string) => string>}
 */
export async function documentReader(root) {
  const { loadAppFacts } = await import('./guide/app-facts.mjs');
  const { expandTokens } = await import('./guide/tokens.mjs');
  const file = (path) => readFileSync(join(root, path), 'utf8');
  const facts = await loadAppFacts(root);
  const labelsEn = JSON.parse(file('docs/guide/labels-en.json'));
  return (path) => {
    const lang = CHAPTER.exec(path)?.[1];
    if (!lang) return file(path);
    const expand = (text) => expandTokens(text, { facts, lang, labelsEn, figure });
    // As in the PDF, the picture of a map has the map's name before its caption.
    const figure = (id, caption) => {
      const map = /^map-(.+)$/.exec(id)?.[1];
      const named = map && Object.hasOwn(facts.map, map) ? `${expand(`{map:${map}}`)}. ` : '';
      return `![${caption}](../images/${id}.jpg)<br><sub>${named}${caption}</sub>`;
    };
    try {
      return expand(file(path));
    } catch (error) {
      throw new Error(`${path}: ${error.message}`, { cause: error });
    }
  };
}

async function main([target]) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const out = target && resolve(target);
  if (!out || !existsSync(out) || readdirSync(out).some((entry) => entry !== '.git')) {
    console.error('Usage: node tools/wiki-pages.mjs <empty folder, or one with only .git>');
    return 1;
  }
  const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
    .filter((path) => path && existsSync(join(root, path)));
  const { pages, copies, problems } = buildWiki({
    files, read: await documentReader(root),
    repo: process.env.GITHUB_REPOSITORY ?? 'nguyenviettung7691/park-core',
  });
  if (problems.length > 0) {
    console.error(problems.join('\n'));
    return 1;
  }
  const place = (path) => {
    mkdirSync(dirname(join(out, path)), { recursive: true });
    return join(out, path);
  };
  for (const [path, body] of pages) writeFileSync(place(path), body);
  for (const path of copies) copyFileSync(join(root, path), place(path));
  console.log(`${pages.size - 1} pages and ${copies.length} other files written.`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await main(process.argv.slice(2));
}
