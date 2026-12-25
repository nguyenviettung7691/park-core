/* The user guide's text rules: coverage, language parity, stale translations, unused pictures (#3). */
import { IMAGES_DIR } from './lock.mjs';
import { CAP_KINDS, expandTokens, findTokens } from './tokens.mjs';

/** @typedef {import('./app-facts.mjs').AppFacts} AppFacts */
/** @typedef {import('./tokens.mjs').LabelsEn} LabelsEn */
/** @typedef {Record<string, string>} Chapters File name to Markdown. */

const LANGS = ['vi', 'en'];
const COVERED = ['stage', 'map', 'time', 'weather', 'fail', 'key'];

/** The characters of `text` outside the guide's fonts, named for a message. */
const unprintable = (text, printable) => [...new Set(text)].filter((char) => !printable(char))
  .map((char) => `"${char}" (U+${char.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')})`);

const lacking = (characters) => `the guide's fonts lack ${characters}`;

const same = (a, b) => a.length === b.length && a.every((item, index) => item === b[index]);

/**
 * The cover and the footer show the first row, so it has to be the newest. An incomplete row is the
 * renderer's to report.
 */
function changelogOrder(changelog) {
  if (!Array.isArray(changelog)) return [];
  const complete = (row) => Number.isInteger(row?.edition) && /^\d{4}-\d{2}-\d{2}$/.test(row.date);
  return changelog.slice(1).flatMap((row, index) => {
    const above = changelog[index];
    const wrong = complete(row) && complete(above) && (row.edition >= above.edition || row.date > above.date);
    return wrong ? [`changelog.json: row ${index + 2} is newer than the row above it: newest first`] : [];
  });
}

/** The tokens of one chapter, and what is wrong with them. `broken`: it could not be read. */
function readChapter(markdown, { facts, lang, labelsEn, shotIds, printable }) {
  // What is typed in the chapter itself, captions included.
  const typed = markdown.split(/\r?\n/).flatMap((text, index) =>
    unprintable(text, printable).map((character) => `line ${index + 1}: ${lacking(character)}`));
  let tokens;
  try {
    tokens = findTokens(markdown);
  } catch (error) {
    return { tokens: [], problems: [...typed, error.message], broken: true };
  }
  const problems = new Map();
  for (const { kind, id, line } of tokens) {
    let problem;
    if (kind === 'shot') {
      if (!shotIds.has(id)) problem = 'unknown picture: correct the id, or add it to tools/guide/shots.mjs';
    } else {
      try {
        // The HTML around a name is plain ASCII: any other letter in it comes from the app or labels-en.json.
        const html = expandTokens(`{${kind}:${id}}`, { facts, lang, labelsEn, figure: () => '' });
        const characters = unprintable(html, printable);
        if (characters.length > 0) problem = lacking(characters.join(', '));
      } catch (error) {
        problem = error.cause.message;
      }
    }
    const key = `${kind}:${id}`;
    if (problem && !problems.has(key)) problems.set(key, `line ${line}: {${key}}: ${problem}`);
  }
  return { tokens, problems: [...typed, ...problems.values()], broken: false };
}

/**
 * The mistakes that would make a page wrong: a bad token, an unknown name or picture, a missing
 * translation, a letter the fonts lack. `checkText` lists them too.
 * @param {{ facts: AppFacts, chapters: { vi: Chapters, en: Chapters }, labelsEn: LabelsEn,
 *   shots: { id: string }[], printable?: (char: string) => boolean }} guide
 *   `printable` says whether the guide's fonts have a character: see glyphs.mjs.
 * @returns {string[]}
 */
export function checkTokens({ facts, chapters, labelsEn, shots, printable = () => true }) {
  const shotIds = new Set(shots.map((shot) => shot.id));
  return LANGS.flatMap((lang) => Object.keys(chapters[lang]).sort().flatMap((name) =>
    readChapter(chapters[lang][name], { facts, lang, labelsEn, shotIds, printable }).problems
      .map((problem) => `${lang}/${name}: ${problem}`)));
}

/** The `labels-en.json` entries a token needs: its label, and any keycap that needs English. */
function labelKeys({ kind, id }, facts) {
  if (CAP_KINDS.includes(kind)) {
    return Object.hasOwn(facts[kind], id) ? facts[kind][id].map((cap) => `cap:${cap}`) : [];
  }
  return [`${kind}:${id}`];
}

function appText(key, facts) {
  const colon = key.indexOf(':');
  const kind = key.slice(0, colon);
  const id = key.slice(colon + 1);
  return kind === 'cap' ? id : facts[kind]?.[id];
}

/**
 * @param {{ facts: AppFacts, chapters: { vi: Chapters, en: Chapters }, labelsEn: LabelsEn,
 *   shots: { id: string }[], images: string[], readme: string, changelog?: unknown,
 *   printable?: (char: string) => boolean }} guide
 *   `images` are the file names in docs/guide/images.
 * @returns {string[]} One message per problem.
 */
export function checkText(
  { facts, chapters, labelsEn, shots, images, readme, changelog, printable = () => true },
) {
  const problems = changelogOrder(changelog);
  const shotIds = new Set(shots.map((shot) => shot.id));
  const usedLabels = new Set();
  const usedImages = new Set();
  const read = { vi: {}, en: {} };
  let anyBroken = false;

  for (const lang of LANGS) {
    const mentioned = new Set();
    let broken = false;
    for (const name of Object.keys(chapters[lang]).sort()) {
      const chapter = readChapter(chapters[lang][name], { facts, lang, labelsEn, shotIds, printable });
      read[lang][name] = chapter;
      broken ||= chapter.broken;
      problems.push(...chapter.problems.map((problem) => `${lang}/${name}: ${problem}`));
      for (const token of chapter.tokens) {
        mentioned.add(`${token.kind}:${token.id}`);
        if (token.kind === 'shot') usedImages.add(`${token.id}.jpg`);
        else for (const key of labelKeys(token, facts)) usedLabels.add(key);
      }
    }
    anyBroken ||= broken;
    // With an unreadable chapter, what is mentioned or used is not known.
    if (broken) continue;
    const wanted = [
      ...COVERED.flatMap((kind) => Object.keys(facts[kind]).map((id) => `${kind}:${id}`)),
      ...Object.keys(facts.ui).filter((id) => id.startsWith('settingsGroup')).map((id) => `ui:${id}`),
    ];
    // One line per language: GitHub shows only the first few warnings of a step.
    const gaps = wanted.filter((token) => !mentioned.has(token)).map((token) => `{${token}}`);
    if (gaps.length > 0) {
      const add = gaps.length === 1 ? 'add the token' : 'add each token';
      problems.push(`${lang}: no chapter mentions ${gaps.join(', ')}; ${add} to a chapter in docs/guide/${lang}`);
    }
  }

  for (const name of [...new Set(LANGS.flatMap((lang) => Object.keys(chapters[lang])))].sort()) {
    const missing = LANGS.find((lang) => !Object.hasOwn(chapters[lang], name));
    if (missing) {
      problems.push(`${name}: the chapter is missing in ${missing}`);
      continue;
    }
    const [vi, en] = LANGS.map((lang) => (chapters[lang][name].match(/^##(?!#)/gm) ?? []).length);
    if (vi !== en) problems.push(`${name}: different "##" headings: vi has ${vi}, en has ${en}`);
    if (read.vi[name].broken || read.en[name].broken) continue;
    const [viShots, enShots] = LANGS.map((lang) =>
      read[lang][name].tokens.filter((token) => token.kind === 'shot').map((token) => token.id));
    if (!same(viShots, enShots)) {
      problems.push(`${name}: different pictures: vi has [${viShots.join(', ')}], en has [${enShots.join(', ')}]`);
    }
  }

  if (anyBroken) return problems;
  for (const [key, entry] of Object.entries(labelsEn)) {
    const text = appText(key, facts);
    if (!usedLabels.has(key)) problems.push(`labels-en.json: ${key} is not used by any chapter`);
    else if (text !== undefined && entry?.vi !== text) {
      problems.push(`labels-en.json: ${key} is stale: it says "${entry?.vi}", the app says "${text}"`);
    }
  }
  for (const image of images) {
    if (!usedImages.has(image) && !readme.includes(`${IMAGES_DIR}/${image}`)) {
      problems.push(`${IMAGES_DIR}/${image} is not used by any chapter or the README`);
    }
  }
  return problems;
}
