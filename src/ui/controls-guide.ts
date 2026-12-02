/* Keycap rendering of the controls help (UI batch 03, #39). */

const KEY_PATTERN = /(?<![\p{L}\p{N}])(?:P→D|Space|Escape|[WSADQEFM](?![\p{L}\p{N}])|→|↓|←)/gu;

function appendLine(list: HTMLUListElement, line: string): void {
  const item = document.createElement('li');
  let cursor = 0;
  for (const match of line.matchAll(KEY_PATTERN)) {
    const at = match.index;
    if (at > cursor) item.append(line.slice(cursor, at));
    const key = document.createElement('kbd');
    key.className = match[0] === 'P→D' ? 'keycap keycap--accent' : 'keycap';
    key.textContent = match[0];
    item.append(key);
    cursor = at + match[0].length;
  }
  if (cursor < line.length) item.append(line.slice(cursor));
  list.append(item);
}

/** Lines split after "; " and ". "; key tokens become kbd, all other text stays text. */
export function renderControlsGuide(text: string): HTMLUListElement {
  const list = document.createElement('ul');
  list.className = 'controls-guide-list';
  for (const line of text.split(/(?<=[;.] )/)) appendLine(list, line);
  return list;
}
