/* Which characters the user guide's own fonts can print, as its stylesheet declares them (#3). */

const FACE = /@font-face\s*\{([^}]*)\}/g;

/** `U+41`, `U+4??` or `U+0000-00FF`, as first and last code point. */
function range(text) {
  const [first, last = first] = text.trim().replace(/^U\+/i, '').split('-');
  return [parseInt(first.replaceAll('?', '0'), 16), parseInt(last.replaceAll('?', 'F'), 16)];
}

/**
 * Whether every font family of the stylesheet covers a character: body text, headings and keycaps
 * each use one. A character outside this would be drawn with a font of the system. A range is a
 * promise, not a letter in the file, so the printing still checks the fonts it used.
 * @param {string} css
 * @returns {(char: string) => boolean} Always true for a stylesheet with no `@font-face`.
 */
export function fontCoverage(css) {
  const families = new Map();
  for (const [, face] of css.matchAll(FACE)) {
    const family = /font-family:\s*['"]?([^'";]+)/.exec(face)?.[1];
    const ranges = /unicode-range:\s*([^;]+)/.exec(face)?.[1] ?? 'U+0-10FFFF';
    families.set(family, [...families.get(family) ?? [], ...ranges.split(',').map(range)]);
  }
  return (char) => {
    const code = char.codePointAt(0);
    return [...families.values()].every((ranges) => ranges.some(([first, last]) => code >= first && code <= last));
  };
}
