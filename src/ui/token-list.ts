/* Token-to-keycap list rendering shared by the keyboard and gamepad guides. */

function appendLine(
  list: HTMLUListElement, line: string, pattern: RegExp, accent: string | undefined,
): void {
  const item = document.createElement('li');
  let cursor = 0;
  for (const match of line.matchAll(pattern)) {
    const at = match.index;
    if (at > cursor) item.append(line.slice(cursor, at));
    const key = document.createElement('kbd');
    key.className = match[0] === accent ? 'keycap keycap--accent' : 'keycap';
    key.textContent = match[0];
    item.append(key);
    cursor = at + match[0].length;
  }
  if (cursor < line.length) item.append(line.slice(cursor));
  list.append(item);
}

/** Lines split after "; " and ". "; tokens matching `pattern` (global) become kbd, other text stays text. */
export function renderTokenList(text: string, pattern: RegExp, accent?: string): HTMLUListElement {
  const list = document.createElement('ul');
  list.className = 'controls-guide-list';
  for (const line of text.split(/(?<=[;.] )/)) appendLine(list, line, pattern, accent);
  return list;
}
