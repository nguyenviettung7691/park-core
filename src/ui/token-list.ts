import type { DeviceContext } from '../input/bindings';
import { renderControls, TOKEN } from './control-text';

/* Template-to-keycap list rendering shared by the keyboard and gamepad guides. */

function appendLine(
  list: HTMLUListElement, line: string, pattern: RegExp, accent: string | undefined,
  ctx: DeviceContext | undefined,
): void {
  const item = document.createElement('li');
  let cursor = 0;
  for (const match of line.matchAll(pattern)) {
    const at = match.index;
    if (at > cursor) item.append(line.slice(cursor, at));
    if (match[0].startsWith('{')) {
      item.append(renderControls(match[0], ctx));
    } else {
      const key = document.createElement('kbd');
      key.className = match[0] === accent ? 'keycap keycap--accent' : 'keycap';
      key.textContent = match[0];
      item.append(key);
    }
    cursor = at + match[0].length;
  }
  if (cursor < line.length) item.append(line.slice(cursor));
  list.append(item);
}

/**
 * Lines split after "; " and ". ". `{action}` tokens resolve for the device; text matching the
 * global `literal` pattern (device-structural keys such as W or P→D) becomes kbd; the rest stays text.
 */
export function renderTokenList(
  text: string, literal: RegExp, accent?: string, ctx?: DeviceContext,
): HTMLUListElement {
  const pattern = new RegExp(`${TOKEN.source}|${literal.source}`, 'gu');
  const list = document.createElement('ul');
  list.className = 'controls-guide-list';
  for (const line of text.split(/(?<=[;.] )/)) appendLine(list, line, pattern, accent, ctx);
  return list;
}
