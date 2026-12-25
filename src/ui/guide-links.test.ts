// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_FILES, guideUrl } from '../guide-files';
import { vi } from '../messages';
import { guideLink } from './guide-links';

describe('guideLink', () => {
  it('names the two PDFs and their addresses', () => {
    expect(GUIDE_FILES).toEqual({ vi: 'park-core-huong-dan-su-dung.pdf', en: 'park-core-user-guide-en.pdf' });
    expect(guideUrl('vi')).toBe('/guide/park-core-huong-dan-su-dung.pdf');
    expect(guideUrl('en')).toBe('/guide/park-core-user-guide-en.pdf');
  });

  it.each([['vi', vi.guideVi], ['en', vi.guideEn]] as const)('opens the %s guide in a new tab', (lang, label) => {
    const link = guideLink(lang, 'some-class');
    expect(link.tagName).toBe('A');
    expect(link.getAttribute('href')).toBe(guideUrl(lang));
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener');
    expect([...link.classList]).toEqual(['guide-link', 'some-class']);
    expect(link.querySelector('.guide-link-label')?.textContent).toBe(label);
    // Screen readers hear where it opens; sighted people see the arrow instead.
    const spoken = link.querySelector('.sr-only')!;
    expect(spoken.textContent).toBe(`, ${vi.guideNewTab}`);
    expect(spoken.getAttribute('lang')).toBe('vi');
    expect(link.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(link.getAttribute('lang')).toBe(lang === 'en' ? 'en' : null);
  });

  it('gets the border of the buttons beside it in Help when pointed at', () => {
    const css = readFileSync('src/style.css', 'utf8');
    const border = (selector: RegExp) => new RegExp(`${selector.source}[^{}]*\\{\\s*border-color: ([^;]+);`).exec(css)?.[1];
    expect(border(/\bbutton:hover,/)).toBe('var(--color-accent)');
    expect(border(/\.popup-actions a\.guide-link:hover/)).toBe('var(--color-accent)');
  });

  it('uses the agreed texts', () => {
    expect([vi.guideVi, vi.guideEn, vi.guideNewTab])
      .toEqual(['Hướng dẫn sử dụng (PDF)', 'English guide (PDF)', 'mở trong thẻ mới']);
  });
});
