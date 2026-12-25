import { INFO_PAGES, type InfoLink, type InfoTopic } from './info-content';

/* Main-menu information popup (#131). The frame is created by screens.ts. */

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K, className: string, parent: HTMLElement, text?: string,
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined) element.textContent = text;
  parent.append(element);
  return element;
}

/** A link that leaves the app: it opens a new tab, says so to screen readers and sends no referrer. */
export function externalLink(link: InfoLink, className: string): HTMLAnchorElement {
  const anchor = document.createElement('a');
  anchor.className = className;
  anchor.href = link.href;
  anchor.target = '_blank';
  anchor.rel = 'noopener noreferrer';
  anchor.append(link.text);
  el('span', 'sr-only', anchor, ', mở trong thẻ mới');
  return anchor;
}

export function renderInfoPopup(body: HTMLElement, topic: InfoTopic): void {
  const page = INFO_PAGES[topic];
  const title = el('h1', 'popup-title info-title', body, page.title);
  // Focus starts here, not on the first link, so a long text opens at the top.
  title.tabIndex = -1;
  title.dataset.initialFocus = '';
  title.id = 'info-title';
  body.tabIndex = 0;
  body.setAttribute('role', 'region');
  body.setAttribute('aria-labelledby', title.id);
  if (page.notice) el('p', 'popup-callout popup-callout--warn', body, page.notice);
  for (const section of page.sections) {
    const card = el('section', 'popup-card info-card', body);
    el('h2', 'popup-card-title', card, section.heading);
    for (const paragraph of section.paragraphs ?? []) el('p', '', card, paragraph);
    if (section.items) {
      const list = el('ul', 'info-list', card);
      for (const item of section.items) {
        const row = el('li', '', list, item.text);
        if (item.link) row.append(' ', externalLink(item.link, 'info-link'));
      }
    }
    if (section.links) {
      const links = el('p', 'info-links', card);
      for (const link of section.links) links.append(externalLink(link, 'info-link'));
    }
  }
}
