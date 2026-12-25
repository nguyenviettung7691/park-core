/* Finds and expands the `{kind:id}` tokens in the user guide's Markdown (#3). */

/** @typedef {import('./app-facts.mjs').AppFacts} AppFacts */
/** @typedef {{ kind: string, id: string, caption?: string, line: number }} Token */
/** @typedef {Record<string, { vi: string, en: string } | undefined>} LabelsEn */

const LABEL_KINDS = ['ui', 'stage', 'map', 'time', 'weather', 'fail'];
export const CAP_KINDS = ['key', 'pad', 'wheel'];
const KINDS = [...LABEL_KINDS, ...CAP_KINDS, 'shot'];

/*
 * A brace followed by a letter or ":" opens a token and must be a whole, valid one, so that a
 * typing mistake is never printed to a learner. Every other brace is ordinary text.
 */
const OPENING = /\{(?=[ \t]*[\p{L}:])([^{}\r\n]*)(\}?)/gu;
const BODY = /^([A-Za-z]+):([\w-]+)\s*(?:\|(.*))?$/;
/** A `{button}` the app fills in itself while it runs. */
const PLACEHOLDER = /\{(?:kb:)?[A-Za-z]\w*\}/;
/** The end of a token whose "{" was left out. */
const HEADLESS = new RegExp(`\\b(?:${KINDS.join('|')}):[\\w-]+(?:\\s*\\|[^{}\\r\\n]*)?\\}`);

const NOT_ASCII = /[^\x00-\x7F]/;
const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => ENTITIES[char]);

function lineAt(text, index) {
  return text.slice(0, index).split('\n').length;
}

/** Every token with its place in the text. */
function scan(markdown) {
  const found = [...markdown.matchAll(OPENING)].map((match) => {
    const [whole, body, close] = match;
    const line = lineAt(markdown, match.index);
    const fail = (problem) => { throw new Error(`line ${line}: ${problem}: ${whole.trim()}`); };
    if (!close) fail('unclosed token');
    const parts = BODY.exec(body);
    if (!parts) fail('malformed token');
    const [, kind, id, caption] = parts;
    if (!KINDS.includes(kind)) fail('unknown token kind');
    if (caption !== undefined && kind !== 'shot') fail('only shot takes a caption');
    const token = { kind, id, ...(caption === undefined ? {} : { caption: caption.trim() }), line };
    return { token, start: match.index, end: match.index + whole.length };
  });
  // Blank the real tokens (each is on one line, so line numbers hold) and look at what is left.
  const rest = markdown.replace(OPENING, ' ');
  const headless = HEADLESS.exec(rest);
  if (headless) throw new Error(`line ${lineAt(rest, headless.index)}: missing "{" before ${headless[0]}`);
  return found;
}

/**
 * The tokens of a chapter, in order. Throws on anything that looks like a token but is not one.
 * Ids are not checked here: see `expandTokens`.
 * @param {string} markdown
 * @returns {Token[]}
 */
export function findTokens(markdown) {
  return scan(markdown).map(({ token }) => token);
}

/**
 * The Markdown with every token replaced by HTML. Throws, naming the line, on a bad token, an
 * unknown id or a missing English entry.
 * @param {string} markdown
 * @param {{ facts: AppFacts, lang: 'vi' | 'en', labelsEn: LabelsEn,
 *   figure: (id: string, caption: string) => string }} options
 *   `figure` returns the HTML of a picture; the caption it gets is already HTML-escaped.
 * @returns {string}
 */
export function expandTokens(markdown, { facts, lang, labelsEn, figure }) {
  const english = (key) => {
    const entry = labelsEn[key];
    if (!entry?.en) throw new Error(`labels-en.json has no English text for ${key}`);
    return escapeHtml(entry.en);
  };

  const label = (key, text) => {
    const placeholder = PLACEHOLDER.exec(text);
    if (placeholder) throw new Error(`the app fills in ${placeholder[0]} only while it runs, so it cannot be quoted`);
    return lang === 'vi'
      ? `<b class="ui">${escapeHtml(text)}</b>`
      : `<b class="ui" lang="vi">${escapeHtml(text)}</b> (${english(key)})`;
  };

  const cap = (text) => lang === 'vi' || !NOT_ASCII.test(text)
    ? `<kbd>${escapeHtml(text)}</kbd>`
    : `<kbd lang="vi">${escapeHtml(text)}</kbd> (${english(`cap:${text}`)})`;

  const keys = (kind, id) => {
    const caps = facts[kind][id];
    const html = caps.map(cap).join(' + ');
    // A pad or wheel action with no control of its own has the keyboard's caps: say that it is a key.
    const keyboardOnly = kind !== 'key' && facts.keyboardOnly[kind][id];
    return keyboardOnly ? `${html} ${lang === 'vi' ? '(bàn phím)' : '(keyboard)'}` : html;
  };

  const expand = ({ kind, id, caption }) => {
    if (kind === 'shot') return figure(id, escapeHtml(caption ?? ''));
    if (!Object.hasOwn(facts[kind], id)) throw new Error('unknown id');
    return CAP_KINDS.includes(kind) ? keys(kind, id) : label(`${kind}:${id}`, facts[kind][id]);
  };

  let html = '';
  let cursor = 0;
  for (const { token, start, end } of scan(markdown)) {
    try {
      html += markdown.slice(cursor, start) + expand(token);
    } catch (error) {
      throw new Error(`line ${token.line}: {${token.kind}:${token.id}}: ${error.message}`, { cause: error });
    }
    cursor = end;
  }
  return html + markdown.slice(cursor);
}
