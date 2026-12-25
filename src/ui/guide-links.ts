import { guideUrl, type GuideLang } from '../guide-files';
import { vi } from '../messages';

/* The links to the PDF user guide (#3), used by the main menu and the Help popup. */

function span(className: string, text: string): HTMLSpanElement {
  const element = document.createElement('span');
  element.className = className;
  element.textContent = text;
  return element;
}

/** "Leaves this page": an arrow pointing up and to the right. */
function newTabIcon(): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('class', 'guide-link-arrow');
  svg.innerHTML = '<path d="M7 17 17 7M8 7h9v9"/>';
  return svg;
}

/** A plain link, so opening a guide changes nothing in the app: a paused drive stays paused. */
export function guideLink(lang: GuideLang, className: string): HTMLAnchorElement {
  const link = document.createElement('a');
  link.href = guideUrl(lang);
  link.target = '_blank';
  link.rel = 'noopener';
  link.className = `guide-link ${className}`;
  if (lang === 'en') link.lang = 'en';
  const spoken = span('sr-only', `, ${vi.guideNewTab}`);
  spoken.lang = 'vi';
  link.append(span('guide-link-label', lang === 'vi' ? vi.guideVi : vi.guideEn), spoken, newTabIcon());
  return link;
}
